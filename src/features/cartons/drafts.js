import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { createCartonIndex } from '../../domain/carton-verification.js';
import { maxCompletionEvents } from '../../platform/inspection-completion-record.js';
import { decodeOutboundDraft, outboundActionDraftVersion, managedLooseDraftVersion, scopedOutboundDraftVersion, outboundDraftKey, outboundDraftVersion } from './draft-record.js';
import {outboundScopedReferenceProof} from '../../platform/outbound-working-reference.js';
import { discardOutboundCheckpoint, outboundDraftSummaryKey, readOutboundCheckpoint, withOutboundDraftLock,
  writeOutboundCheckpoint, verifyOutboundDraftCoordination, sealOutboundCopy, restoreOutboundCopy } from './draft-evidence.js';

export const createOutboundDraftRepository = () => createIndexedRecoveryStore(undefined, 'beam-outbound-drafts');

// Store only the selected carton. The workbook, profile and unrelated rows never enter this store.
export const captureCarton=(group,box)=>[...group.boxes.get(box).values()].map(row=>({
  group:group.id,box,external:group.external,store:[...group.stores][0]||'',country:[...group.countries][0]||'',
  sku:row.sku,barcode:row.barcode,name:row.name,brand:row.brand,qty:row.expected,verification:row.verification,
  caseInput:row.caseInput,catalogPack:row.catalogPack,das:group.das,
}));
export function draftCarton(entry){
  if(!entry?.rows?.length||entry.rows.length>maxCompletionEvents||
    entry.rows.some(row=>row.box!==entry.box||row.group!==entry.order||!Number.isSafeInteger(row.qty)||row.qty<1))return null;
  try{return createCartonIndex(entry.rows,{inferBarcode:false}).groups.get(entry.order)||null;}catch{return null;}
}
export function matchingDraftCarton(index,order,box,baseline){
  const matches=index?.boxes.get(box);
  if(matches?.size!==1||!matches.has(order))return null;
  const matched=index.groups.get(order);
  if(baseline?.external&&matched.external&&baseline.external!==matched.external)return null;
  return matched;
}

export function createOutboundDrafts(workspace, {store=createOutboundDraftRepository(), admit=async()=>{},
  disposition=async()=>({completed:new Set(),retired:new Set()}), onCleaned=async()=>{}, onError=()=>{},
  recoveryBinding=()=>undefined}={}){
  const known=new Map(), owned=new Map(), pending=new Map(), dirty=new Set(), blocked=new Set(), identityConflicts=new Set();
  let chain=Promise.resolve(),timer,loading,opened=false,retiredRevisions=new Set();
  const materialize=e=>{
    if(!e)return null;
    if(e.entry!==undefined)return e.entry;
    const state=e.snapshot();
    if(!state)throw Error('Missing draft checkpoint');
    const {actionCapture, ...effective}=state;
    if(effective.events.length>maxCompletionEvents)throw Error('Too many draft scans');
    e.actionCapture=actionCapture;
    const {group,box,key,jobId,revision,savedAt,run,controls}=e;
    return e.entry={
      schemaVersion:effective.scopedReference?scopedOutboundDraftVersion:effective.managedLoose?managedLooseDraftVersion:actionCapture?outboundActionDraftVersion:outboundDraftVersion,workspaceId:workspace,...effective,order:group.id,box,key,jobId,revision,savedAt,
      ...(actionCapture?{actionManifest:actionCapture.manifest}:{}),
      ...controls,
      ...(run?{run}:{}),rows:effective.scopedReference?known.get(key)?.rows??captureCarton(group,box):captureCarton(group,box),
    };
  };
  const flush=()=>{
    clearTimeout(timer);timer=null;
    const keys=[...dirty],batch=[];
    dirty.clear();
    for(const key of keys){
      const change=pending.get(key);
      try{batch.push([key,change,materialize(change)]);}
      catch{dirty.add(key);onError('unavailable');}
    }
    chain=chain.then(async()=>{
      for(const [key,change,entry] of batch){
        if(blocked.has(key)||!pending.has(key)||pending.get(key)!==change)continue;
        const prior=owned.get(key)??null;
        try{
          const ok=await withOutboundDraftLock(key,async()=>{
            const binding=entry?.recoveryBinding??known.get(key)?.recoveryBinding;
            if(binding&&binding!==recoveryBinding())throw Error('Outbound recovery authorization changed');
            if(entry && change.actionCapture)await admit();
            if(!entry)return !prior||await discardOutboundCheckpoint(store,key,prior);
            if(prior && change.actionCapture){
              // A Finish can commit before separate cleanup completes.
              const {completed}=await disposition([{key,revision:prior}]);
              if(completed.has(prior))return false;
            }
            return writeOutboundCheckpoint(store,entry,prior,change.actionCapture);
          });
          if(!ok){blocked.add(key);onError('conflict');continue;}
          if(entry){known.set(key,entry);owned.set(key,entry.revision);}
          else {known.delete(key);owned.delete(key);}
          if(pending.get(key)===change){
            pending.delete(key);
            dirty.delete(key);
          }
        }catch{
          if(pending.get(key)===change)dirty.add(key);
          onError('unavailable');
        }
      }
    });
    return chain;
  };
  const conflictKey=(group,box)=>JSON.stringify([group.id,box,group.external||'']);
  const agrees=(first,second)=>!first||!second||first===second;
  function queue(group,box,snapshot,run,controls){
    const key=outboundDraftKey(workspace,group.id,box);
    const state=typeof snapshot==='function';
    const old=known.get(key);
    const external=pending.get(key)?.group.external||old?.rows[0]?.external;
    const identity=conflictKey(group,box);
    const bound=pending.get(key)?.controls?.recoveryBinding??old?.recoveryBinding;
    if(!agrees(external,group.external)||(bound&&(controls?.localRecovery||controls?.recoveryBinding&&controls.recoveryBinding!==bound))){
      if(state){
        if(!identityConflicts.has(identity))onError('conflict');
        identityConflicts.add(identity);
      }else identityConflicts.delete(identity);
      return;
    }
    identityConflicts.delete(identity);
    if(run&&old?.run?.referenceId===run.referenceId&&old.run.runId!==run.runId&&!pending.has(key)){
      owned.set(key,old.revision);
      blocked.delete(key);
      known.delete(key);
    }
    if(blocked.has(key)){if(!state){blocked.delete(key);owned.delete(key);pending.delete(key);dirty.delete(key);}return;}
    if(!owned.has(key)){
      if(!state)return;
      if(known.has(key)){blocked.add(key);onError('conflict');return;}
      owned.set(key,null);
    }
    const jobId=pending.get(key)?.jobId??known.get(key)?.jobId??crypto.randomUUID();
    pending.set(key,state?{
      snapshot,key,group,box,jobId,revision:crypto.randomUUID(),savedAt:Date.now(),
      run:run??pending.get(key)?.run??known.get(key)?.run,
      controls:{...(old?{localRecovery:old.localRecovery,scanUnit:old.scanUnit}:{}),...pending.get(key)?.controls,
        ...controls,...(bound?{recoveryBinding:bound}:{})},
    }:null);
    dirty.add(key);
    if(!timer)timer=setTimeout(()=>void flush(),350);
    const queued=pending.get(key);
    return async()=>{
      await flush();
      if(known.get(key)?.revision===queued?.revision)return true;
      if(pending.get(key)===queued){pending.delete(key);dirty.delete(key);}
      return false;
    };
  }
  function list(){
    const all=new Map(known);
    for(const [key,change] of pending){try{all.set(key,materialize(change));}catch{}}
    return [...all.values()].filter(entry=>entry&&!retiredRevisions.has(entry.revision)).sort((a,b)=>b.savedAt-a.savedAt);
  }
  async function directory({after,limit=10}={}){
    await flush();
    const lower=JSON.stringify(['outbound-draft',workspace]).slice(0,-1)+',';
    const upper=lower+'\uffff';
    const start=typeof after==='string'&&after.startsWith(lower)&&after<upper?after:lower;
    const cap=Math.min(50,Math.max(1,Math.trunc(limit)||1));
    const page=await store.transact('readonly',(records,finish)=>{
      const cursor=records.openKeyCursor(IDBKeyRange.bound(start,upper,true));
      const rows=[];
      cursor.onsuccess=()=>{
        const item=cursor.result;
        if(!item||rows.length===cap){finish({rows,next:item?rows.at(-1).key:null});return;}
        const key=item.primaryKey;
        try{
          const [, , order, box]=JSON.parse(key);
          if(typeof order==='string'&&typeof box==='string'&&key===outboundDraftKey(workspace,order,box)){
            const summary=records.get(outboundDraftSummaryKey(key));
            summary.onsuccess=()=>{
              const {revision,savedAt,progress,run,localRecovery,recoveryBinding}=summary.result??{};
              rows.push({key,order,box,revision,savedAt,progress,run,localRecovery,recoveryBinding});
              item.continue();
            };
            return;
          }
        }catch{}
        item.continue();
      };
    });
    const {completed,retired}=await disposition(page.rows.filter(row=>typeof row.revision==='string'));
    return {entries:page.rows.filter(row=>!completed.has(row.revision)&&!retired.has(row.revision)),next:page.next};
  }
  async function readSelected(row){
    if(pending.has(row.key))return null;
    const entry=decodeOutboundDraft(await store.read(row.key),workspace,row.key);
    if(!entry||(row.revision!==undefined&&row.revision!==entry.revision)||!draftCarton(entry)||entry.scopedReference&&!await outboundScopedReferenceProof(entry.scopedReference,entry.rows))return null;
    const {completed,retired}=await disposition([entry]);
    if(completed.has(entry.revision)||retired.has(entry.revision))return null;
    return entry.actionManifest===undefined?entry:readOutboundCheckpoint(store,entry);
  }

  function copyCurrent(entry, generation, current, effect) {
    return withOutboundDraftLock(entry.key,async()=>{
      if(!current()||pending.has(entry.key))return false;
      const exact={...entry,run:{...entry.run,generation}};
      const check=()=>disposition([exact],{requireCurrent:true});
      const {completed,retired}=await check();
      if(completed.has(entry.revision)||retired.has(entry.revision)||!current())return false;
      if(!await effect())return false;
      const after=await check();
      return current()&&!after.completed.has(entry.revision)&&!after.retired.has(entry.revision);
    });
  }
  function load({refresh=false}={}){
    if(loading)return loading;
    // Pin the first successful view of other tabs' work, even if empty.
    // Starting a new run explicitly permits refreshing that view.
    if(opened&&!refresh)return Promise.resolve(true);
    opened=false;
    loading=flush().then(verifyOutboundDraftCoordination).then(admit).then(()=>store.transact('readonly',(records,finish)=>{
      const lower=JSON.stringify(['outbound-draft',workspace]).slice(0,-1)+',';
      const cursor=records.openCursor(IDBKeyRange.bound(lower,lower+'\uffff'));
      const rows=[];
      cursor.onsuccess=()=>{
        const item=cursor.result;
        if(!item){finish(rows);return;}
        const entry=decodeOutboundDraft(item.value,workspace,item.primaryKey);
        if(entry&&draftCarton(entry))rows.push(entry);
        item.continue();
      };
    })).then(async rows=>{
      const {completed,retired}=await disposition(rows);
      known.clear();
      retiredRevisions=retired;
      for(const entry of rows){
        if(!completed.has(entry.revision)){
          known.set(entry.key,entry);
          continue;
        }
        // The revision check prevents another tab's newer checkpoint from
        // being deleted while this load reconciles an earlier Finish.
        if(owned.get(entry.key)===entry.revision&&!pending.has(entry.key))owned.delete(entry.key);
        await deleteCheckpoint(entry).catch(()=>onError('unavailable'));
      }
      opened=true;
      return true;
    }).catch(()=>{
      onError('read-unavailable');
      return false;
    }).finally(()=>{loading=null;});
    chain=loading;
    return loading;
  }
  async function resolve(order,box){
    const entry=get(order,box);
    if(!entry)return null;
    if(!pending.has(entry.key)){
      const stored=await store.read(entry.key);
      if(stored && stored.revision!==entry.revision)throw Error('Outbound checkpoint revision changed');
      if(!stored){
        if(known.get(entry.key)?.revision===entry.revision)known.delete(entry.key);
        return null;
      }
    }
    const {completed,retired}=await disposition([entry]);
    if(retired.has(entry.revision)){retiredRevisions.add(entry.revision);return null;}
    if(completed.has(entry.revision)){discardCheckpoint(entry);return null;}
    if(get(order,box)?.revision!==entry.revision)return null;
    const pendingEntry=pending.get(entry.key);
    if(pendingEntry?.revision===entry.revision)return {...entry,actionCapture:pendingEntry.actionCapture};
    if(entry.actionManifest===undefined)return entry;
    const restored=await readOutboundCheckpoint(store,entry);
    if(!restored||get(order,box)?.revision!==entry.revision)throw Error('Outbound checkpoint changed');
    return restored;
  }
  function finishCheckpoints(group,box){
    const key=outboundDraftKey(workspace,group.id,box);
    const stored=known.get(key),change=pending.get(key);
    const revisions=new Set();
    if(stored&&stored.revision===owned.get(key)&&agrees(stored.rows[0]?.external,group.external)){
      revisions.add(stored.revision);
    }
    if(change&&agrees(change.group.external,group.external))revisions.add(change.revision);
    return [...revisions].map(revision=>({key,revision}));
  }
  function lockFinish(group,box,id,task,archiveBinding,scopedReference){
    const key=outboundDraftKey(workspace,group.id,box);
    return withOutboundDraftLock(key,async()=>{
      const current=await store.read(key), expected=owned.get(key);
      // A stale copy of the same work cannot sign off a superseded count.
      // Separate attempts retain the existing independent Finish policy.
      if(scopedReference?(current?.schemaVersion!==scopedOutboundDraftVersion||current.jobId!==id||current.revision!==expected||
         JSON.stringify(current.scopedReference)!==JSON.stringify(scopedReference)):
         current?.schemaVersion===scopedOutboundDraftVersion)return 'draft-stale';
      const superseded=current?.jobId===id && current.revision!==expected;
      const discarded=!current && expected && known.get(key)?.jobId===id;
      if(superseded||discarded)return 'draft-stale';
      const binding=current?.jobId===id?current.recoveryBinding:undefined;
      if(binding&&(binding!==archiveBinding||binding!==recoveryBinding()))return 'draft-authorization';
      return task();
    });
  }
  function finishCommitted(group,box,checkpoints){
    identityConflicts.delete(conflictKey(group,box));
    for(const checkpoint of checkpoints){
      const {key,revision}=checkpoint;
      if(pending.get(key)?.revision===revision){
        pending.delete(key);
        dirty.delete(key);
        blocked.delete(key);
      }
      discardCheckpoint(checkpoint);
    }
  }
  async function deleteCheckpoint(checkpoint){
    return withOutboundDraftLock(checkpoint.key,async()=>{
      await discardOutboundCheckpoint(store,checkpoint.key,checkpoint.revision);
      const removed=(await store.read(checkpoint.key))?.revision!==checkpoint.revision;
      if(removed)await onCleaned(checkpoint);
      return removed;
    });
  }
  function discardCheckpoint(checkpoint){
    if(!checkpoint)return;
    const {key,revision}=checkpoint;
    chain=chain.then(async()=>{
      try{
        const discarded=await deleteCheckpoint(checkpoint);
        if(known.get(key)?.revision===revision)known.delete(key);
        if(owned.get(key)===revision){
          if(discarded&&pending.has(key))owned.set(key,null);
          else if(!pending.has(key))owned.delete(key);
        }
      }catch{onError('unavailable');}
    });
  }
  // A reconciliation is written directly under the same checkpoint CAS;
  // unlike ordinary autosave, a refused reconciliation is never queued
  // for a later accidental release.
  async function commitManagedRecheck(group,box,expected,state,generation,current=()=>true){
    const key=outboundDraftKey(workspace,group.id,box);
    await flush();
    if(!current()||pending.has(key)||blocked.has(key)||owned.get(key)!==expected)return null;
    return withOutboundDraftLock(key,async()=>{
      const prior=decodeOutboundDraft(await store.read(key),workspace,key);
      if(!current()||!prior?.managedLoose||prior.revision!==expected||prior.jobId!==known.get(key)?.jobId||
         prior.recoveryBinding&&prior.recoveryBinding!==recoveryBinding())return null;
      if(prior.run&&!generation)return null;
      const exact={...prior,...(prior.run?{run:{...prior.run,generation}}:{})};
      const {completed,retired}=await disposition([exact],{requireCurrent:true});
      if(completed.has(expected)||retired.has(expected)||!current())return null;
      const {actionCapture,...effective}=state;
      if(!actionCapture || !effective.managedLoose)return null;
      if(prior.scopedReference&&(!effective.scopedReference||JSON.stringify(prior.scopedReference)!==JSON.stringify(effective.scopedReference)))return null;
      if(effective.scopedReference&&(!prior.scopedReference&&(prior.schemaVersion!==managedLooseDraftVersion||!generation||!prior.run||!prior.localRecovery)||
         !await outboundScopedReferenceProof(effective.scopedReference,prior.rows)))return null;
      const entry={...prior,...effective,...(effective.scopedReference?{schemaVersion:scopedOutboundDraftVersion}:{}),revision:crypto.randomUUID(),savedAt:Date.now(),actionManifest:actionCapture.manifest};
      if(!decodeOutboundDraft(entry,workspace,key))return null;
      if(!await writeOutboundCheckpoint(store,entry,expected,actionCapture))return null;
      const proof=await readOutboundCheckpoint(store,entry);
      if(!proof||proof.historyRecovered||proof.revision!==entry.revision)return null;
      known.set(key,entry);owned.set(key,entry.revision);
      const final={...entry,...(entry.run?{run:{...entry.run,generation}}:{})};
      const after=await disposition([final],{requireCurrent:true});
      return current()&&!after.completed.has(entry.revision)&&!after.retired.has(entry.revision)?proof:null;
    });
  }
  function get(order,box){
    const key=outboundDraftKey(workspace,order,box);
    try{return pending.has(key)?materialize(pending.get(key)):known.get(key);}catch{return known.get(key);}
  }
  function workId(group,box){
    const key=outboundDraftKey(workspace,group.id,box);
    const change=pending.get(key);
    // Another tab's CAS winner is not this tab's identity. Its checkpoint
    // stays intact even if this independent attempt is allowed to Finish.
    if(change&&agrees(change.group.external,group.external))return change.jobId;
    const saved=known.get(key);
    return saved&&saved.revision===owned.get(key)&&agrees(saved.rows[0]?.external,group.external)?saved.jobId:null;
  }
  return {load,list,directory,readSelected,flush,queue,get,resolve,workId,commitManagedRecheck,lockFinish,finishCheckpoints,finishCommitted,discardCheckpoint,
    sealCopy:(entry,generation,digest,current)=>copyCurrent(entry,generation,current,()=>sealOutboundCopy(store,entry,digest,current)),
    restoreCopy:(entry,actions,generation,digest,current)=>copyCurrent(entry,generation,current,()=>restoreOutboundCopy(store,entry,actions,digest,current)),
    claim:entry=>{known.set(entry.key,entry);owned.set(entry.key,entry.revision);blocked.delete(entry.key);},
    unsaved:()=>pending.size>0||blocked.size>0||identityConflicts.size>0,
  };
}
