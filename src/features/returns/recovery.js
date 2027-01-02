import {mappedRecoveryLabels,attachRecoveredHeaderLabels} from '../../domain/source-projection.js';
import { attachReturnArchive } from '../../inspection-archive/returns.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { utf8ByteLength } from "./work-size.js";

const checkpointFields=['scans','pending','archivedScans','archivedPending','confirmations','confirmationCommitments'];

const hasScanEvidence=sheet=>checkpointFields.some(key=>Array.isArray(sheet?.[key])&&sheet[key].length)||
 (Array.isArray(sheet?.audit)&&sheet.audit.some(entry=>entry?.events?.length));

export function hasRecoveryRecords(work){
 return [work,...(Array.isArray(work?.workSheets)?work.workSheets:[])].some(sheet=>
  !!(sheet?.workName||sheet?.workWaybill)||hasScanEvidence(sheet));
}

export function offerRecoveryDraft(draft){
 if(draft?.hasRecords===true)return true;
 if(typeof draft?.text!=='string'||draft.text.length>50e6)return true;
 try{
  const envelope=JSON.parse(draft.text),work=envelope?.work;
  if(envelope?.format!=='logistics-work-delta'||envelope.version!==1||!work||typeof work!=='object'||Array.isArray(work))return true;
  for(const sheet of [work,...(Array.isArray(work.workSheets)?work.workSheets:[])]){
   if(!sheet||typeof sheet!=='object'||[...checkpointFields,'audit','workSheets'].some(k=>Object.hasOwn(sheet,k)&&!Array.isArray(sheet[k])))return true;
  }
  return hasRecoveryRecords(work);
 }catch{return true;}
}

function unfinishedReturnSummary(work) {
 if(!work || !Array.isArray(work.scans) || work.workSheets && !Array.isArray(work.workSheets)) return null;
 let quantity=0, pending=0, first='';
 for(const sheet of [work,...(work.workSheets??[])]){
  const closed=new Set([...(sheet.confirmations??[]),...(sheet.confirmationCommitments??[])]
   .map(row=>JSON.stringify([row.batch,row.receipt])));
  for(const row of sheet.scans??[]){
   if(closed.has(JSON.stringify([row.batch,row.receipt])))continue;
   quantity+=row.qty??1;
   first ||= row.receipt??'';
  }
  pending+=sheet.pending?.length??0;
 }
 return quantity||pending?{receipt:work.receipt||first,quantity,pending}:null;
}

/* Fingerprint-scoped Returns checkpoints, with storage and view effects supplied by the app. */
export function createBrowserRecovery(api){
 const getScope=context=>api.scopedFor?api.scopedFor(context):api.scoped;
 const enabled=()=>api.enabled?.()!==false;
 const shouldOffer=(draft,scoped)=>{
  if(scoped&&!scoped.accepts(draft?.key))return false;
  return (api.shouldOffer||(()=>true))(draft);
 };
 let current=null,timer=null,inflight=null,rerun=false,version=0,savedVersion=-1,display={kind:'hidden'},stopped=false,acting=false;
 const same=(a,b)=>a?.reference===b?.reference&&a?.names===b?.names&&a?.owner===b?.owner;
 const still=(context)=>enabled()&&same(context,api.context());
 let displayOwner;
 const tell=(kind,draft=null)=>{displayOwner=api.context()?.owner;display={kind,draft};api.paint(display);};
 const validity=d=>d&&typeof d.revision==='string'&&typeof d.savedAt==='string'&&Number.isFinite(Date.parse(d.savedAt))&&typeof d.text==='string'&&d.text.length<=50e6;
 async function load(context){
  if(current&&same(current.context,context))return current;
  const scoped=getScope(context),offer=draft=>shouldOffer(draft,scoped);
  const previous=current;
  let key=scoped?.key,draft=key?await api.store.read(key):null;
  if(!draft&&(!scoped||scoped.acceptsLegacy&&scoped.hasReference())){
   const reference=await api.reference();
   if(!still(context))return null;
   const legacy='v1:'+reference.root+':'+reference.customerRoot;
   const old=await api.store.read(legacy);
   if(old||!key){key=legacy;draft=old;}
  }
  if(!still(context))return null;
  const owned=!!scoped&&previous?.key===key&&!previous?.draft&&previous?.revision===draft?.revision;
  const offered=draft&&!owned&&offer(draft)?draft:null;
  current={context,key,revision:draft?.revision??null,draft:offered};
  savedVersion=-1;
  if(offered)tell(validity(offered)?'offer':'invalid',offered);
  else if(!owned&&await api.store.hasDraft(offer)&&still(context)){
   if(scoped&&!scoped.hasReference()){
    const {entry}=await api.store.inspectDrafts(offer);
    if(still(context))tell('needs-raw',entry);
   }else tell('other');
  }
  else if(still(context))tell('hidden');
  return current;
 }
 async function save(active,allowReplace=false,edit){
  if(active.draft?.correction||active.draft&&!allowReplace)return;
  if(!api.hasWork()||!edit&&savedVersion===version)return;
  const started=version;
  const scoped=getScope(active.context);
  const prepared=await (active.key===scoped?.key?scoped.prepare(edit?.scans):api.prepare(edit?.scans));
  if(!still(active.context)||current!==active)return;
  prepared.assertCurrent();
  if(edit&&!edit.current())return false;
  const entry={key:active.key,revision:api.id(),savedAt:api.now(),text:prepared.text,hasRecords:true,
   ...(Object.hasOwn(prepared,'summary')?{summary:prepared.summary}:{})};
  const committed=await api.store.write(entry,active.revision);
  if(!still(active.context)||current!==active)return;
  if(!committed){
   current=null;await load(active.context);
   if(!current?.draft)tell('conflict');
   return;
  }
  active.revision=entry.revision;active.draft=null;savedVersion=started;
  if(version===started)tell('saved');
  return true;
 }
 async function run(){
  if(!enabled()){current=null;tell('hidden');return;}
  const context=api.context();
  try{
   if(!context){
    current=null;
    const scoped=getScope(context);
    const {exists,entry}=await api.store.inspectDrafts(draft=>shouldOffer(draft,scoped));
    if(still(context))tell(exists?'needs-raw':'hidden',entry);
    return;
   }
   const active=await load(context);if(!active||!still(context))return;
   if(active.draft)api.paint(display);
   await save(active);
  }catch(error){if(still(context))tell('unavailable');}
 }
 function flush(){
  clearTimeout(timer);timer=null;if(stopped)return Promise.resolve();
  if(acting){rerun=true;return Promise.resolve();}
  if(inflight){rerun=true;return inflight;}
  inflight=run().finally(()=>{inflight=null;if(rerun){rerun=false;void flush();}});return inflight;
 }
 // One short window per burst, not a trailing debounce: continuous scans
 // still reach durable checkpoints without writing on every keypress.
 function schedule(delay=450){
  version++;
  if(display.kind==='saved')tell('saving');
  if(timer===null)timer=setTimeout(()=>void flush(),delay);
 }
 async function recover(selected, permitted=()=>true){
  if(!enabled())return false;
  const scoped=getScope(api.context());
  const shown=display.draft;
  if(scoped&&!acting&&shown&&(inflight||current&&!still(current.context))){
   if(inflight)await inflight;
   if(current&&!still(current.context))await flush();
   if(display.draft?.revision!==shown.revision)return false;
  }
  const active=current,draft=active?.draft,started=version;
  if(inflight||acting||!permitted()||!validity(draft)||!still(active.context))return false;
  if(selected&&(active.key!==selected.key||draft.revision!==selected.revision))return false;
  acting=true;
  try{
   const plan=await (active.key===scoped?.key?scoped.prepareRestore:api.prepareRestore)(JSON.parse(draft.text));
   if(current!==active||version!==started||!still(active.context))return false;
   // A second tab may update a draft, but the user is only offered the exact
   // checkpoint that was reviewed; an old revision must not supersede it.
   const live=await api.store.read(active.key);
   if(current!==active||version!==started||!still(active.context))return false;
   if(live?.revision!==draft.revision){current=null;await load(active.context);return false;}
   if(!await api.confirmRestore()||stopped||current!==active||version!==started||!still(active.context))return false;
   const accepted=await api.store.read(active.key);
   if(stopped||current!==active||version!==started||!still(active.context)||!permitted())return false;
   if(accepted?.revision!==draft.revision){current=null;await load(active.context);return false;}
   (active.key===scoped?.key?scoped.finishRestore:api.finishRestore)(plan);
   // Scoped restore can replace the data object with its saved ASN subset.
   // The restored checkpoint is already current; do not autosave it as a
   // different reference just because the in-memory context identity changed.
   if(scoped)active.context=api.context();
   active.draft=null;savedVersion=version;tell('restored');
   if(accepted.correction)api.resumeCorrection?.(accepted);
   else if(!selected)api.afterRestore?.();
   return true;
  }catch(error){if(still(active.context))tell('restore-error',draft);return false;}
  finally{acting=false;if(rerun){rerun=false;void flush();}}
 }
 async function recoverSelection(selected,permitted){
  const start=api.context(),scoped=getScope(start);
  if(!enabled()||!scoped?.accepts(selected.key)||!permitted()||acting)return false;
  if(inflight)await inflight;
  const context=api.context();
  if(!permitted()||!still(start)||!context)return false;
  if(selected.key!==scoped.key){
   if(!scoped.hasReference())return false;
   const reference=await api.reference();
   if(!permitted()||!still(context)||selected.key!=='v1:'+reference.root+':'+reference.customerRoot)return false;
  }
  const draft=await api.store.read(selected.key);
  if(!permitted()||!still(context)||acting||inflight||!validity(draft)||draft.revision!==selected.revision)return false;
  // Recover the selected checkpoint even if another compatible checkpoint
  // would have taken precedence in the automatic notice.
 const previous=current, before=display, previousOwner=displayOwner, chosen={context,key:selected.key,revision:draft.revision,draft};
  current=chosen;
  tell('offer',draft);
  const opened=await recover(selected,permitted);
  if(!opened&&current===chosen){
   current=previous;display=before;displayOwner=previousOwner;
   if(still(context))api.paint(display);
  }
  return opened;
 }
 async function listRecovery({after,limit}){
  const context=api.context(),scoped=getScope(context);
  if(!enabled()||!scoped)return {rows:[],next:null};
  const page=await api.store.transact('readonly',(records,finish)=>{
   const start=scoped.acceptsLegacy?'v1:':scoped.key;
   const request=records.openCursor(IDBKeyRange.bound(after??start,scoped.key,!!after));
   const rows=[];
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor){finish({rows,next:null});return;}
    const draft=cursor.value;
    if(shouldOffer(draft,scoped)){
     if(rows.length===limit){finish({rows,next:rows.at(-1).key});return;}
     let summary=draft.summary, damaged=!validity(draft);
     if(summary===undefined&&!damaged){
      try{
       const body=JSON.parse(draft.text);
       const work=draft.key===scoped.key?body.envelope?.work:body.work;
       summary=unfinishedReturnSummary(work);
       damaged=!work;
      }catch{damaged=true;}
     }
     if(summary||draft.correction||damaged){
      rows.push({key:draft.key,revision:draft.revision,savedAt:draft.savedAt,summary,correction:!!draft.correction,
       reconnect:draft.key!==scoped.key&&!scoped.hasReference(),damaged});
     }
    }
    cursor.continue();
   };
  });
  if(!still(context))return {rows:[],next:null};
  const legacy=page.rows.filter(row=>row.key!==scoped.key&&!row.damaged);
  if(legacy.length&&scoped.hasReference()){
   const reference=await api.reference();
   if(!still(context))return {rows:[],next:null};
   const exact='v1:'+reference.root+':'+reference.customerRoot;
   for(const row of legacy)row.reconnect=row.key!==exact;
  }
  return page;
 }
 async function replace(){
  const active=current,started=version;
  if(inflight||acting||active?.draft?.correction||!active?.draft||!still(active.context)||!api.hasWork())return false;
  acting=true;
  try{
   if(!await api.confirmReplace()||stopped||current!==active||version!==started||!still(active.context))return false;
   await save(active,true);return !active.draft;
  }
  catch(error){if(still(active.context))tell('restore-error',validity(active.draft)?active.draft:null);return false;}
  finally{acting=false;if(rerun){rerun=false;void flush();}}
 }
 async function discard(){
  if(!enabled())return false;
  if(displayOwner!==api.context()?.owner)return false;
  const scoped=getScope(api.context());
  const active=current,offered=display.draft;
  const key=active?.draft===offered?active?.key:['needs-raw','discard-error'].includes(display.kind)&&(!api.context()||scoped&&!scoped.hasReference())?offered?.key:null;
  if(inflight||acting||offered?.correction||!key||!offered||typeof offered.revision!=='string')return false;
  const context=api.context();
  acting=true;
  try{
   if(!await api.confirmDiscard()||stopped||!still(context))return false;
   const removed=await api.store.discard(key,offered.revision);
   if(!removed){current=null;await run();if(display.kind==='hidden')tell('conflict');return false;}
   if(active&&current===active){active.draft=null;active.revision=null;}
   tell('discarded');
   if(api.context()&&api.hasWork())rerun=true;
   else if(!api.context()&&await api.store.hasDraft(draft=>shouldOffer(draft,scoped)))rerun=true;
   return true;
  }catch{
   tell('discard-error',offered);
   return false;
  }finally{acting=false;if(rerun){rerun=false;void flush();}}
 }
 async function restoreCorrection(entry){
  const scoped=getScope(api.context());
  if(!enabled()||!scoped||!validity(entry)||entry.key!==scoped.key)throw Error('Unsupported correction checkpoint');
  const context=api.context();
  const plan=scoped.prepareRestore(JSON.parse(entry.text));
  const persisted=await api.store.read(entry.key);
  if(!still(context)||persisted?.revision!==entry.revision)throw Error('Correction checkpoint changed');
  scoped.finishRestore(plan);
  current={context:api.context(),key:entry.key,revision:entry.revision,draft:null};
  savedVersion=version;
  tell('restored');
 }
 function adoptCorrection(entry, previousRevision){
  const scoped=getScope(api.context());
  if(!scoped||entry?.key!==scoped.key||current?.revision!==previousRevision||current.draft||!still(current.context))return;
  current.revision=entry.revision;
 }
 // Stage only the edited scan array in the checkpoint. A rejected write
 // leaves ordinary autosave and the live work entirely untouched.
 async function saveEntries(scans,isCurrent){
  await flush();
  if(inflight||acting||stopped||!current||current.draft||!still(current.context)||!isCurrent())return false;
  const active=current;
  inflight=save(active,false,{scans,current:isCurrent}).catch(()=>false).finally(()=>{
   inflight=null;
   if(rerun){rerun=false;void flush();}
  });
  return await inflight;
 }
 async function commitCompletion(key,commit){
  await flush();
  if(inflight)await inflight;
  const active=current;
  if(inflight||acting||stopped||active?.key!==key||active.draft||!still(active.context)||savedVersion!==version)return false;
  acting=true;
  try{
   const previous=await api.store.read(key);
   if(!previous||previous.revision!==active.revision||!still(active.context))return false;
   const saved=await commit(previous);
   if(!saved)return false;
   active.revision=saved.revision;
   return true;
  }finally{
   acting=false;
   if(rerun){rerun=false;void flush();}
  }
 }
 function ownsCheckpoint(entry){
  return !!current&&!current.draft&&still(current.context)&&current.key===entry.key&&current.revision===entry.revision;
 }
 return {schedule,flush,saveEntries,commitCompletion,ownsCheckpoint,async flushSaved(){
  const requested=version, context=api.context();
  if(!enabled()||!context)return false;
  await flush();
  if(savedVersion<requested&&inflight)await inflight;
  return enabled()&&still(context)&&savedVersion>=requested;
 },recover,recoverSelection,listRecovery,replace,discard,restoreCorrection,adoptCorrection,
  refresh:()=>enabled()&&displayOwner===api.context()?.owner?api.paint(display):tell('hidden'),
  stop(){stopped=true;clearTimeout(timer);}};
}

const scopesOf=work=>{
 const ids=new Set();
 for(const w of [work,...(work.workSheets||[])]){
  if(!hasScanEvidence(w))continue;
  for(const id of [w.receipt,...(w.orderTabs||[]),...(w.scans||[]).map(e=>e.receipt),...(w.pending||[]).map(e=>e.holdOrigin),...(w.confirmations||[]).map(e=>e.receipt)])if(id)ids.add(id);
 }
 return ids;
};
const allowedRow=['receipt','sku','barcode','name','brand','qty','external','returnChannel','expectedInventoryStatus','intakeItemType','unresolvedId'];
const maxRows=20000;
const readScope=(rows,ids)=>{
 const byReceipt=new Map();
 for(const row of rows)if(ids.has(row.receipt)){
  if(!byReceipt.has(row.receipt))byReceipt.set(row.receipt,[]);
  byReceipt.get(row.receipt).push(row);
 }
 return byReceipt;
};
function identityValues(rows,field){return new Set(rows.map(r=>r[field]).filter(Boolean));}
function agrees(old,fresh,field){
 const a=identityValues(old,field),b=identityValues(fresh,field);
 return a.size<=1&&b.size<=1&&(!a.size||!b.size||[...a][0]===[...b][0]);
}
function sameAsn(old,fresh){
 if(!agrees(old,fresh,'external')||!agrees(old,fresh,'returnChannel'))return false;
 const a=identityValues(old,'external'),b=identityValues(fresh,'external');
 if(a.size===1&&b.size===1)return true;
 const products=new Set(old.flatMap(row=>row.sku?['s:'+row.sku]:row.barcode?['b:'+row.barcode]:[]));
 return fresh.some(row=>products.has(row.sku?'s:'+row.sku:'b:'+row.barcode));
}
function changedBarcodeOwner(old,fresh){
 const before=new Map(),after=new Map();
 const add=(map,row)=>{
  if(!row.sku)return;
  for(const code of new Set([row.barcode,row.sku].filter(Boolean))){
   if(!map.has(code))map.set(code,new Set());
   map.get(code).add(row.sku);
  }
 };
 for(const row of old)add(before,row);
 for(const row of fresh)add(after,row);
 return [...before].some(([code,owners])=>{const current=after.get(code);return current&&(current.size!==owners.size||[...owners].some(sku=>!current.has(sku)));});
}
function minimizedRows(raw,work,byReceipt){
 const targets=scopesOf(work),out=[];
 const selected=byReceipt?(function*(){for(const id of targets)yield* byReceipt.get(id)||[];})():raw;
 for(const row of selected)if(targets.has(row.receipt)){
  if(out.length>=maxRows)throw Error('Too many return rows in local recovery');
  const scoped=Object.fromEntries(allowedRow.filter(field=>Object.hasOwn(row,field)).map(field=>[field,row[field]]));
  if(row.returnChannel==='b2b'){
   for(const field of ['seller','company'])if(typeof row[field]==='string')scoped[field]=row[field];
  }
  out.push(scoped);
 }
 return out;
}
const permitted=new Set([...allowedRow,'seller','company']);
function validateScopedRows(raw,work){
 const targets=scopesOf(work);
 if(!Array.isArray(raw)||raw.length>maxRows||raw.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
  !targets.has(row.receipt)||typeof row.barcode!=='string'||!Number.isSafeInteger(row.qty)||row.qty<0||
  Object.entries(row).some(([k,v])=>!permitted.has(k)||k!=='qty'&&(typeof v!=='string'||v.length>4096))||
  (row.returnChannel!=='b2b'&&(row.seller||row.company))))throw Error('Invalid return recovery scope');
}

// Missing ASN rows are a temporary per-work baseline. Current rows always win
// after identity checks; unrelated RAW, customer names and source metadata are never stored.
function withScopedRows(data,rows,work,byReceipt){
 const ids=scopesOf(work),old=readScope(rows,ids),fresh=byReceipt||readScope(data.raw,ids),backup=[];
 for(const [id,prior] of old){
  const latest=fresh.get(id);
  if(!latest){backup.push(...prior);continue;}
  if(!sameAsn(prior,latest)||changedBarcodeOwner(prior,latest))throw Error('Ambiguous return order or product identity');
 }
 for(const id of ids)if(!old.has(id))throw Error('No verified return order baseline');
 return backup.length?{...data,raw:[...data.raw,...backup]}:data;
}

export const localReturnsRecoveryKey = 'v2:returns';

// A checked browser recovery can supply a frozen ASN baseline, not a verified
// replacement for the full RAW. Keep that distinction outside saved work and
// the app-wide fingerprint used by exports and provider admission.
const frozenReferences = new WeakMap();
export const frozenReturnReference = data => frozenReferences.get(data) ?? null;

export function matchesFrozenReturnScope(data, snapshot, scope) {
 const reference=frozenReturnReference(data);
 if(!reference||snapshot?.format!=='beam-return-recovery'||snapshot.version!==2||
    snapshot.workspaceId!==scope.workspace||snapshot.source!=='asn-baseline'||
    snapshot.envelope?.reference?.root!==reference.root||scope.reference!==reference.root||
    !Array.isArray(snapshot.rows))return false;
 const local=reference.byReceipt.get(scope.receipt);
 const stored=snapshot.rows.filter(row=>row.receipt===scope.receipt);
 if(!local?.length||JSON.stringify(local)!==JSON.stringify(stored))return false;
 const rendered=readScope(data.raw,new Set([scope.receipt])).get(scope.receipt);
 return JSON.stringify(rendered)===JSON.stringify(local);
}

export function createReturnsRecoveryScope({
 workspaceId=defaultInspectionWorkspace,state,preparePayload,validateEnvelope,validateSession,index,finish,
}){
 const acceptsLegacy=workspaceId===defaultInspectionWorkspace;
 const key=acceptsLegacy?localReturnsRecoveryKey:JSON.stringify(['returns-recovery',workspaceId]);
 return {
  key,
  acceptsLegacy,
  accepts:storedKey=>storedKey===key||acceptsLegacy&&typeof storedKey==='string'&&storedKey.startsWith('v1:'),
  hasReference:()=>!!state().data.raw.length,
  async prepare(scans){
   let summary;
   const prepared=await preparePayload(envelope=>{
    summary=unfinishedReturnSummary(envelope.work);
    const source=state();
    const rows=minimizedRows(source.data.raw,envelope.work,index?.(source.data));
    const frozen=frozenReturnReference(source.data);
    const keepsOriginal=frozen&&[envelope.work,...(envelope.work.workSheets||[])].some(sheet=>
     sheet.confirmations?.some(record=>record.signature.startsWith('v2:sha256-chunks:["'+frozen.root+'",')));
    const checkpoint=keepsOriginal?{...envelope,reference:frozen.reference}:envelope;
    const targets=scopesOf(envelope.work),tableHeaders=mappedRecoveryLabels(source.data.raw.filter(row=>targets.has(row.receipt)));
    const text=JSON.stringify({format:'beam-return-recovery',version:2,workspaceId,source:'asn-baseline',envelope:checkpoint,rows,...(tableHeaders?{tableHeaders}:{})});
    if(text.length>50e6||utf8ByteLength(text)>50e6)throw Error('Return recovery exceeds local limit');
    return text;
   },{compact:true,includePortableArchive:true,scans});
   return {...prepared,summary};
  },
  prepareRestore(snapshot){
   const legacy=acceptsLegacy&&snapshot?.version===1;
   const currentVersion=snapshot?.version===2&&snapshot.workspaceId===workspaceId&&snapshot.source==='asn-baseline';
   if(snapshot?.format!=='beam-return-recovery'||(!legacy&&!currentVersion))throw Error('Unsupported local recovery');
   const {envelope,rows}=snapshot;
   validateEnvelope(envelope);
   validateScopedRows(rows,envelope.work);
   if(currentVersion&&snapshot.tableHeaders!==undefined)attachRecoveredHeaderLabels(rows,snapshot.tableHeaders);
   const current=state();
   const data=withScopedRows(current.data,rows,envelope.work,index?.(current.data));
   const candidate={...envelope.work,data,customerNames:current.customerNames,sources:current.sources||{}};
   for(const sheet of [candidate,...(candidate.workSheets??[])])
    for(const confirmation of sheet.confirmations??[])if(confirmation.archive)attachReturnArchive(confirmation,confirmation.archive);
   validateSession(candidate,{preserveIndex:true});
   const old=frozenReturnReference(current.data);
   const noLiveSource=!current.data.raw.length&&!current.data.sku?.length&&!current.data.loc?.length;
   if(currentVersion&&(noLiveSource||old)){
    const captured=minimizedRows(data.raw,envelope.work,index?.(data));
    // Repeated restoration keeps the provenance only when the exact saved
    // product/quantity projection is still in use (never a refreshed RAW).
    if(JSON.stringify(captured)===JSON.stringify(rows)){
     frozenReferences.set(data,{root:envelope.reference.root,reference:{...envelope.reference},
      byReceipt:readScope(rows,scopesOf(envelope.work))});
    }
   }
   return {current,candidate};
  },
  finishRestore({current,candidate}){
   if(state()!==current)throw Error('Current work changed');
   finish(candidate);
  },
 };
}

export function protectReturnRefresh(state,next,english=false,index){
 if(!hasRecoveryRecords(state))return next;
 try{return withScopedRows(next,minimizedRows(state.data.raw,state,index?.(state.data)),state,index?.(next));}
 catch{
  const error=Error(english?'The return order or item identity could not be verified. Existing work is unchanged.':'반품 오더 또는 상품 식별 정보를 확인할 수 없어 기존 작업을 유지했어요.');
  error.code='RETURN-REFERENCE-CONFLICT';
  throw error;
 }
}
