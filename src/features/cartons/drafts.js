import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { createCartonIndex } from '../../domain/carton-verification.js';
import { maxCompletionEvents } from '../../platform/inspection-completion-record.js';
import { decodeOutboundDraft, outboundDraftKey, outboundDraftVersion } from './draft-record.js';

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
  try{return createCartonIndex(entry.rows).groups.get(entry.order)||null;}catch{return null;}
}
export function matchingDraftCarton(index,order,box,baseline){
  const matches=index?.boxes.get(box);
  if(matches?.size!==1||!matches.has(order))return null;
  const matched=index.groups.get(order);
  if(baseline?.external&&matched.external&&baseline.external!==matched.external)return null;
  return matched;
}

export function createOutboundDrafts(workspace, {store=createOutboundDraftRepository(), disposition=async()=>({completed:new Set(),retired:new Set()}), onCleaned=async()=>{}, onError=()=>{}}={}){
  const known=new Map(), owned=new Map(), pending=new Map(), dirty=new Set(), blocked=new Set(), identityConflicts=new Set();
  let chain=Promise.resolve(),timer,loading,opened=false,retiredRevisions=new Set();
  const materialize=e=>{
    if(!e)return null;
    if(e.entry!==undefined)return e.entry;
    const state=e.snapshot();
    if(!state)throw Error('Missing draft checkpoint');
    if(state.events.length>maxCompletionEvents)throw Error('Too many draft scans');
    const {group,box,key,jobId,revision,savedAt,run}=e;
    return e.entry={
      schemaVersion:outboundDraftVersion,workspaceId:workspace,...state,order:group.id,box,key,jobId,revision,savedAt,
      ...(run?{run}:{}),rows:captureCarton(group,box),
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
          const ok=entry?await store.write(entry,prior):!prior||await store.discard(key,prior);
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
  function queue(group,box,snapshot,run){
    const key=outboundDraftKey(workspace,group.id,box);
    const state=typeof snapshot==='function';
    const old=known.get(key);
    const external=pending.get(key)?.group.external||old?.rows[0]?.external;
    const identity=conflictKey(group,box);
    if(!agrees(external,group.external)){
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
    }:null);
    dirty.add(key);
    if(!timer)timer=setTimeout(()=>void flush(),350);
  }
  function list(){
    const all=new Map(known);
    for(const [key,change] of pending){try{all.set(key,materialize(change));}catch{}}
    return [...all.values()].filter(entry=>entry&&!retiredRevisions.has(entry.revision)).sort((a,b)=>b.savedAt-a.savedAt);
  }
  function load({refresh=false}={}){
    if(loading)return loading;
    // Pin the first successful view of other tabs' work, even if empty.
    // Starting a new run explicitly permits refreshing that view.
    if(opened&&!refresh)return Promise.resolve(true);
    opened=false;
    loading=flush().then(()=>store.transact('readonly',(records,finish)=>{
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
    if(!pending.has(entry.key)&&(await store.read(entry.key))?.revision!==entry.revision){
      if(known.get(entry.key)?.revision===entry.revision)known.delete(entry.key);
      return null;
    }
    const {completed,retired}=await disposition([entry]);
    if(retired.has(entry.revision)){retiredRevisions.add(entry.revision);return null;}
    if(completed.has(entry.revision)){discardCheckpoint(entry);return null;}
    return get(order,box)?.revision===entry.revision?entry:null;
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
    await store.discard(checkpoint.key,checkpoint.revision);
    const removed=(await store.read(checkpoint.key))?.revision!==checkpoint.revision;
    if(removed)await onCleaned(checkpoint);
    return removed;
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
  function get(order,box){
    const key=outboundDraftKey(workspace,order,box);
    try{return pending.has(key)?materialize(pending.get(key)):known.get(key);}catch{return known.get(key);}
  }
  return {load,list,flush,queue,get,resolve,finishCheckpoints,finishCommitted,discardCheckpoint,
    claim:entry=>{owned.set(entry.key,entry.revision);blocked.delete(entry.key);},
    unsaved:()=>pending.size>0||blocked.size>0||identityConflicts.size>0,
  };
}
