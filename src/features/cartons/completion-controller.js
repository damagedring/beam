import { createCompletedDetailCache } from './completed-detail-cache.js';
import { completionRetentionMs, completionSummary, maxCompletionEvents, savedInventoryMethod } from '../../platform/inspection-completion-record.js';
import { captureInventoryInspection, captureOutboundInspection } from '../../platform/inspection-history.js';
import { projectCartonCompletion } from './model.js';
import { InventoryRecoveryAccessError } from './inventory-checkpoints.js';

export function createCartonCompletionController({
 completions, referenceIdentity, workspaceId, work, drafts, inventoryDrafts, matchesSelection, usesCorrection=()=>false,
 onSummaries, onRun, onRead, onChange, warn, l, delivery,
}){
 const cache=createCompletedDetailCache({work,readHistorical:scope=>completions.readHistorical(scope)});
 let statusCheck=null, statusSave=null, loadedStatus=null, savesInFlight=0;
 let savedBySource=new WeakMap(),runsBySource=new WeakMap(),clearGeneration=0;
 const currentSelection=()=>[statusCheck,loadedStatus?.selection].find(s=>s&&matchesSelection(s))||null;
 const savedFor=(source,g)=>(savedBySource.get(source)?.get(g?.id)||[]).filter(summary=>Date.parse(summary.completedAt)>Date.now()-completionRetentionMs);
 const isSaved=(kind,g,carton)=>savedFor(work.reference(kind),g).some(summary=>summary.box===carton);
 function applySummaries(source, groupId, summaries, updateView=true){
  if(!savedBySource.has(source))savedBySource.set(source,new Map());
  savedBySource.get(source).set(groupId,summaries);
  if(updateView)onSummaries();
 }
 function rememberRun(source,summaries){
  const groups=new Map();
  for(const summary of summaries){
   if(!groups.has(summary.groupId))groups.set(summary.groupId,[]);
   groups.get(summary.groupId).push(summary);
  }
  for(const [groupId,entries] of savedBySource.get(source)||[])groups.set(groupId,entries);
  savedBySource.set(source,groups);
  onSummaries();
 }
 function associate(kind, file, source){
  if(kind==='inventory')cache.forget(kind);
  const generation=clearGeneration;
  const current=()=>source===work.reference(kind)&&generation===clearGeneration;
  referenceIdentity.associate(source,file,kind);
  // Load the lightweight persisted marks without replaying any carton events.
  void referenceIdentity.reference(source).then(reference=>{
   if(!current())return null;
   return completions.resume({workspaceId,workflow:kind,...reference});
  }).then(async run=>{
   if(!run||!current())return;
   const summaries=await completions.summaries(run),active=runsBySource.get(source);
   if(current()&&(!active||active.generation===run.generation)){
    runsBySource.set(source,run);
    rememberRun(source,summaries);
    onRun(kind,source,run);
   }
  }).catch(()=>{});
 } async function readSelection(s){
  const reference=await referenceIdentity.reference(s.source);
  if(!matchesSelection(s))return null;
  const run=s.recovery?.scope??await completions.resume({workspaceId,workflow:s.mode,...reference});
  if(!matchesSelection(s))return null;
  const previous=runsBySource.get(s.source);
  if(previous&&previous.generation!==run.generation&&work.hasJobs(s.mode))return {scope:null,record:null,summaries:[],issue:'stale'};
  runsBySource.set(s.source,run);
  const scope={...run,groupId:s.group.id,box:s.box};
  const keys=await completions.legacyKeys(scope);
  const legacy=await referenceIdentity.legacyScopes(scope,s.group,keys);
  if(!matchesSelection(s))return null;
  const result=await completions.inspect(scope,legacy,(carton,events,previous)=>projectCartonCompletion(s.mode,s.group,carton,events,previous));
  return {scope,...result};
 }
 async function checkCompletion(s){
  try{
   const result=await readSelection(s);
   if(!result||statusCheck!==s||!matchesSelection(s))return;
   const {scope,record,summaries,issue}=result;
   loadedStatus={selection:s,scope,issue,record};
   const method=s.mode==='inventory'?savedInventoryMethod(summaries):null;
   if(usesCorrection()){applySummaries(s.source,s.group.id,summaries);return;}
   if (s.mode === 'inventory' && scope && !issue && !record && (!method || method === (s.box === null ? 'whole' : 'box')) &&
       !work.locked(s.mode,s.group,s.box) && work.canScan(s.mode,s.group,s.box) && !work.latest(s.mode,s.group,s.box)&&!work.inventoryManaged?.(s.group,s.box)) {
    const draft = await inventoryDrafts.read(scope, s.recovery?.revision);
    const otherMethod = await completions.inventoryCheckpointMethodConflict(scope);
    if (statusCheck !== s || !matchesSelection(s)) return;
    if (s.recovery && !draft && !work.latest(s.mode,s.group,s.box)) loadedStatus.issue = 'draft-invalid';
    else if (otherMethod) loadedStatus.issue = 'draft-method-conflict';
    else if (draft && !work.restoreInventoryCheckpoint(s.group, s.box, draft.events,draft.managedInventory,draft.reference)) loadedStatus.issue = 'draft-invalid';
   }
   if(record?.predecessor&&work.locked(s.mode,s.group,s.box)&&work.completionDetailBytes?.(s.mode,s.group,s.box)&&
      !work.matchesCompletion(s.mode,s.group,s.box,record.events))loadedStatus.issue='completion-conflict';
   const evicted=cache.find(s);
   if(evicted){
    const sameScope=scope&&scope.runId===evicted.scope.runId&&scope.referenceId===evicted.scope.referenceId;
    if(issue||(sameScope&&record?.revision!==evicted.revision)||(!sameScope&&record)){
     loadedStatus.issue='detail-unavailable';
    }else{
     const restored=await cache.restore(evicted,()=>statusCheck===s&&matchesSelection(s));
     if(statusCheck!==s||!matchesSelection(s))return;
     if(!restored)loadedStatus.issue='detail-unavailable';
     else cache.trim(s);
    }
    applySummaries(s.source,s.group.id,summaries);
    return;
   }

   if(!issue&&record&&method!=='conflict'&&!work.locked(s.mode,s.group,s.box)&&work.canScan(s.mode,s.group,s.box)){
    const local=work.completionSnapshot(s.mode,s.group,s.box);
    if(!local.length){
     if(!work.restoreCompletion(s.mode,s.group,s.box,record.events,record.managedInventory,record.managedReference,record.scopedReference))loadedStatus.issue='invalid';
    }else if(work.matchesCompletion(s.mode,s.group,s.box,record.events)){
     if(s.mode==='outbound'){
      const localActions=work.outboundActionCapture(s.group,s.box)?.manifest;
      if(record.evidence && (!localActions || record.evidence.workId!==drafts.workId(s.group,s.box) ||
          record.evidence.version!==localActions.version || record.evidence.lastId!==localActions.lastId || record.evidence.count!==localActions.count ||
          record.evidence.partial!==localActions.partial)){
       loadedStatus.issue='completion-conflict';return;
      }
      if(JSON.stringify(record.scopedReference)!==JSON.stringify(work.effectiveOutboundReference?.(s.group,s.box))){loadedStatus.issue='completion-conflict';return;}
      const checkpoints=drafts.finishCheckpoints(s.group,s.box);
      const linked=await completions.associateFinishedDrafts(scope,record.revision,checkpoints);
      if(statusCheck!==s||!matchesSelection(s))return;
      if(!linked){loadedStatus.issue='stale';return;}
      drafts.finishCommitted(s.group,s.box,checkpoints);
     }
     work.finish(s.mode,s.group,s.box,record?.managedInventory);
    }else{
     loadedStatus.issue='completion-conflict';
    }
   }
   if(!loadedStatus.issue&&record&&work.completionDetailBytes?.(s.mode,s.group,s.box)&&
      work.matchesCompletion(s.mode,s.group,s.box,record.events))cache.remember(s,scope,record,completionRetentionMs,s);
   applySummaries(s.source,s.group.id,loadedStatus.issue==='invalid'?summaries.filter(row=>row.box!==s.box):summaries);
  }catch(error){
   if(statusCheck===s&&matchesSelection(s))loadedStatus={selection:s,scope:null,issue:
    error instanceof InventoryRecoveryAccessError?'draft-unauthorized':cache.find(s)?'detail-unavailable':'unavailable'};
  }finally{
   if(statusCheck===s){
    statusCheck=null;
    if(matchesSelection(s))onRead();
   }
  }
 }
 function invalidate(){
  statusCheck=null;
  statusSave=null;
  loadedStatus=null;
  cache.trim();
 }
 function verify(selection){
  statusCheck=selection;
  return checkCompletion(selection);
 }
 async function finish(s,hasDifference,rows){
  if(work.looseHeld?.(s.mode,s.group,s.box))return false;
  const events=work.completionSnapshot(s.mode,s.group,s.box,true);
  const progress=work.scopeProgress(s.mode,s.group,s.box);
  const completion={id:'completion:'+events.at(-1)?.id,revision:crypto.randomUUID(),completedAt:new Date().toISOString(),outcome:hasDifference?'difference':'matched',events};
  const {routes,onLocalOnly}=delivery?.capture(s.source?.organizationAdmission,s.mode)??{routes:[]};
  const requiresAdmission=routes.some(route=>route.provider==='organization-drive'||route.provider==='archive-inbox');
  const archiveRoute=routes.find(route=>route.provider==='archive-inbox');
  if(archiveRoute)completion.archiveDelivery={destination:archiveRoute.destination,generation:archiveRoute.generation};
  if(s.mode==='outbound'){
   const scopedReference=work.effectiveOutboundReference?.(s.group,s.box);
   if(scopedReference){if(requiresAdmission||s.source?.organizationAdmission)return false;completion.scopedReference=scopedReference;}
   Object.assign(completion,captureOutboundInspection({group:scopedReference?work.effectiveOutboundGroup(s.group,s.box):s.group,box:s.box,rows,scopedReference}));
   if(scopedReference&&!completion.archive)return false;
  }
  else {
   if(work.inventoryManaged?.(s.group,s.box)){
    completion.managedInventory=work.inventoryCompletionState(s.group,s.box);
    if(!completion.managedInventory)return false;
    if(completion.managedInventory.version===2){
     completion.managedReference=work.effectiveInventoryReference(s.group,s.box);
     if(!completion.managedReference||requiresAdmission)return false;
    }
   }
   Object.assign(completion,captureInventoryInspection({group:s.group,box:s.box,rows,managedInventory:completion.managedInventory}));
  }
  savesInFlight++;statusSave=s;onChange();
  try{
   let scope=loadedStatus&&matchesSelection(loadedStatus.selection)?loadedStatus.scope:null;
   if(!scope){
    const result=await readSelection(s);
    if(!result||!matchesSelection(s))return;
    if(!result.scope||result.issue)throw Error('Cannot resolve the active inspection run');
    scope=result.scope;
   }
   if(!events.length||events.length>maxCompletionEvents)throw Error('Unsupported completion size');
   let capture;
   if(s.mode==='outbound'){
    await drafts.flush();
    if(s.clearGeneration!==clearGeneration||!matchesSelection(s))return;
    if(!work.matchesCompletion(s.mode,s.group,s.box,events))return;
    const workId=drafts.workId(s.group,s.box), actions=work.outboundCompletionActionCapture?work.outboundCompletionActionCapture(s.group,s.box):work.outboundActionCapture(s.group,s.box);
    if(!workId||!actions){
     warn(l('이 박스의 저장 상태를 확인할 수 없어요. 다른 창의 작업을 확인한 뒤 다시 여세요. 현재 스캔은 그대로예요.',
      'Could not verify this carton’s saved work. Check the other tab and reopen the carton. Your scans are unchanged.'));
     return;
    }
    capture={evidence:{...actions.manifest,workId},actions:actions.tail(0)};
    completion.drafts=drafts.finishCheckpoints(s.group,s.box);
   } else {
    const draft=await inventoryDrafts.prepareFinish(scope);
    if(s.clearGeneration!==clearGeneration||!matchesSelection(s)||!work.matchesCompletion(s.mode,s.group,s.box,events))return;
    if(draft.conflict){
     warn(l('다른 창 또는 다른 실사 방식의 기록과 충돌했어요. 현재 스캔은 이 탭에 그대로 있어요.',
      'Another tab or counting method has conflicting work. Your scans are still in this tab.'));
     return;
    }
    completion.inventoryRevision=draft.revision;
   }
   let entries,deliveryUnavailable=false;
   try{entries=routes.length?delivery.prepare(routes,scope,completion,capture):undefined;}
   catch(error){if(requiresAdmission)throw error;deliveryUnavailable=true;}
   let committed;
   const commit=queued=>{
    const persist=()=>work.looseHeld?.(s.mode,s.group,s.box)||s.clearGeneration!==clearGeneration||!matchesSelection(s)
     ?'selection-changed':completions.commit(scope,completion,progress,queued,capture);
    return capture?drafts.lockFinish(s.group,s.box,capture.evidence.workId,persist,archiveRoute?.generation,completion.scopedReference):persist();
   };
   try{committed=await commit(entries);}
   catch(error){
    if(capture&&error.name==='QuotaExceededError'){
     if(matchesSelection(s))warn(l('기기 저장 공간이 부족해 완료하지 못했어요. 스캔은 그대로예요. 공간을 확보한 뒤 다시 시도해 주세요.',
      'Not enough device storage to save completion. Your scans are unchanged. Free up space, then try again.'));
     return;
    }
    if(requiresAdmission&&error.name==='QuotaExceededError'){
     delivery.queued(false,routes);return;
    }
    if(!entries?.length||error.name!=='QuotaExceededError')throw error;
    deliveryUnavailable=true;
    committed=await commit(undefined);
   }
   if(committed==='selection-changed')return;
   if(committed==='delivery-full'){delivery.queued(false,routes);return;}
   if(committed==='archive-unavailable'||committed==='draft-authorization'){
    warn(l('현재 인박스 승인을 확인한 뒤 다시 완료해 주세요. 스캔은 유지돼요.',
     'Verify the current inbox approval and retry Finish. Your scans are kept.'));
    return;
   }
   if(committed==='saved'||committed==='saved-without-delivery'){
    if(routes.length)delivery.queued(committed==='saved'&&!deliveryUnavailable,routes);
    onLocalOnly?.();
    if(s.mode==='outbound')drafts.finishCommitted(s.group,s.box,completion.drafts);
    else inventoryDrafts.committed(s,scope);
    let applied=false;
    if(s.clearGeneration===clearGeneration&&s.source===work.reference(s.mode)&&runsBySource.get(s.source)?.generation===scope.generation){
     if(work.matchesCompletion(s.mode,s.group,s.box,events)){
      work.finish(s.mode,s.group,s.box,completion.managedInventory);
      applied=true;
      if(matchesSelection(s))loadedStatus={selection:s,scope,record:capture?{...completion,evidence:capture.evidence}:completion,issue:null};
      // A durable save may settle after the worker has reopened a different inspection.
      // Keep the viewed record (and its pending print) pinned, not the save's old selection.
      if(work.completionDetailBytes)cache.remember(s,scope,completion,completionRetentionMs,currentSelection()??(matchesSelection(s)?s:null));
     }else if(matchesSelection(s)){
      loadedStatus={selection:s,scope,issue:'completion-conflict'};
     }
     applySummaries(s.source,s.group.id,[
      ...savedFor(s.source,s.group).filter(summary=>summary.box!==s.box),
      completionSummary('',scope,completion,progress),
     ],matchesSelection(s));
    }
    return applied&&matchesSelection(s);
   }
   if(!matchesSelection(s))return;
   if(committed==='draft-stale'){
    warn(l('다른 창에서 이 작업을 변경했어요. 그 창에서 이어서 검수해 주세요. 현재 스캔은 그대로예요.',
     'This work changed in another tab. Continue in that tab. Your scans here are unchanged.'));
   }else if(committed==='stale'){
    loadedStatus=null;
    warn(l('완료 기록이 변경됐어요. 다시 시도해 주세요.','Saved completion state changed. Try again.'));
   }else if(committed==='scope-conflict'){
    statusCheck=s;
    await checkCompletion(s);
   }else{
    warn(l('다른 창에서 반대 실사 방식을 완료했어요. 현재 스캔은 유지됩니다.','Another tab completed the other counting method. Your scans are kept.'));
   }
  }catch{
   if(matchesSelection(s))warn(l('완료 상태를 저장하지 못했어요. 검수 기록은 그대로예요.','Completion could not be saved. Your scans are unchanged.'));
  }finally{
   savesInFlight--;
   if(statusSave===s)statusSave=null;
   if(matchesSelection(s))onChange();
  }
 }
 async function clear(){
  if(savesInFlight||statusCheck)throw Error('Inspection storage is in use');
  await cache.beforeClear(()=>completions.clear(),currentSelection);
  clearGeneration++;
  savedBySource=new WeakMap();
  runsBySource=new WeakMap();
  invalidate();
  work.clearSavedCompletions();
 }
 async function advancedRun(kind, source, current){
  const reference=await referenceIdentity.reference(source);
  if(!current())return false;
  const run=await completions.resume({workspaceId,workflow:kind,...reference});
  if(!current())return false;
  const next=await completions.startNewRun(run);
  if(!next||!current())return false;
  runsBySource.set(source,next);
  savedBySource.delete(source);
  cache.forget(kind);
  return true;
 }
 return {
  associate, clear, advancedRun, invalidate, verify, finish, savedFor, isSaved,
  associateRecovered(source, scope){
   referenceIdentity.associateRecovered(source,scope);
   runsBySource.set(source,scope);
  },
  selectedCompletion:()=>loadedStatus&&matchesSelection(loadedStatus.selection)&&!loadedStatus.issue?loadedStatus.record:null,
  checkpointScope:s=>loadedStatus?.scope&&matchesSelection(loadedStatus.selection)?loadedStatus.scope:
   runsBySource.has(s.source)?{...runsBySource.get(s.source),groupId:s.group.id,box:s.box}:null,
  run:source=>runsBySource.get(source), generation:()=>clearGeneration,
  checking:()=>!!statusCheck&&matchesSelection(statusCheck),
  saving:()=>!!statusSave&&matchesSelection(statusSave),
  issue:()=>loadedStatus&&matchesSelection(loadedStatus.selection)?loadedStatus.issue:null,
  detailEvicted:selection=>!!cache.find(selection),
 };
}
