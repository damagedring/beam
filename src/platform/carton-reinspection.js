import { createIndexedRecoveryStore } from './indexed-recovery.js';
import { completionDatabase, writeCompletionDeliveries } from './completion-deliveries.js';
import { decodeInspectionCompletion, decodeInspectionEvents, encodeInspectionCompletion, completionRetentionMs, completionSummary, isCompletionSummary, maxCompletionEvents } from './inspection-completion-record.js';
import { actionsPerPage, isInspectionAction, decodeInspectionActionPage, inspectionActionPageKey, isInspectionEvidence, validateActionCoverage, writeInspectionActionPages } from './inspection-action-history.js';
import { readInspectionSnapshot } from './inspection-history.js';
import { correctionHeadKey, correctionHeadKind, correctionDraftKind, correctionDraftSummaryKind, correctionRecordKey, correctionSummaryKey, originalSummaryKey, readEffectiveHead } from './carton-completion-lineage.js';

const pointerKey = s => JSON.stringify(['inspection-run',s.workspaceId,s.workflow,s.referenceId]);
const scoped = (kind,s) => JSON.stringify([kind,s.workspaceId,s.workflow,s.referenceId,s.runId,s.groupId,s.box]);
const summaryKey = scope => scoped(correctionDraftSummaryKind,scope);
const load = (store,key,next) => { const lookup=store.get(key); lookup.onsuccess=()=>next(lookup.result); };
const live = (record,at) => Number.isFinite(Date.parse(record?.completedAt)) && Date.parse(record.completedAt)>at-completionRetentionMs;
const hasOrganizationMarker = record => record && ['archiveDelivery','archiveOriginalAt','organizationAdmission','recoveryBinding'].some(field=>record[field]!=null);

/**
 * Local-only correction storage. Neither corrections nor draft operations
 * mutate the original or advance the workbook run. This kernel must not
 * be exposed until native inspection/report readers use its projection.
 */
export function createCartonReinspectionDrafts({storage=createIndexedRecoveryStore(undefined,completionDatabase), now=Date.now,
 id=()=>crypto.randomUUID(), isLocal, recoveryAuthority=()=>null}) {
 const draftKey = scope => scoped(correctionDraftKind,scope);
 const resultKey = correctionRecordKey;
 function saveSummary(records,scope,draft){
  records.put({key:summaryKey(scope),kind:correctionDraftSummaryKind,generation:scope.generation,
   revision:draft.revision,savedAt:draft.savedAt,progress:draft.events.length,recoveryBinding:draft.recoveryBinding});
 }
 function transact(scope,mode,operation,directoryBinding,legacyAttached) {
  const binding=recoveryAuthority(scope.workflow);
  const directoryRead=directoryBinding!==undefined;
  const authorized=()=>binding!==undefined&&recoveryAuthority(scope.workflow)===binding&&
   (directoryRead?directoryBinding===binding:isLocal?.()===true)&&
   (!legacyAttached||binding===null&&legacyAttached(scope));
  if(!authorized())return Promise.resolve({status:'denied'});
  if(!['inventory','outbound'].includes(scope.workflow))return Promise.resolve({status:'invalid'});
  return storage.transact(mode,(records,finish)=>{
   load(records,pointerKey(scope),pointer=>{
    const run=pointer?.run;
    if(!authorized()){finish({status:'denied'});return;}
    if(pointer?.kind!=='run'||!run||run.runId!==scope.runId||run.generation!==scope.generation){
     finish({status:'stale'});return;
    }
    const originalKey=scoped('inspection-record',scope);
    const at=now();
    readEffectiveHead(records,scope,head=>{
     if(head===undefined){
      finish({status:'stale'});return;
     }
     const key=head?resultKey(scope,head.attempt):originalKey;
     load(records,key,source=>{
      const decoded=decodeInspectionCompletion(source,scope.workflow);
      if(decoded.status==='ready'&&(decoded.completion.managedInventory||decoded.completion.scopedReference))return finish({status:'missing-evidence'});
      if(!live(source,at)||source.key!==key||decoded.status!=='ready'||(head&&source.revision!==head.revision)){
       finish({status:'missing-source'});return;
      }
      if((source.archiveDelivery?.generation??null)!==binding){finish({status:'denied'});return;}
      load(records,draftKey(scope),draft=>{
       if(!authorized()||(draft&&(draft.recoveryBinding!==binding&&(directoryRead||draft.recoveryBinding!==undefined||binding!==null)))){
        finish({status:'denied'});return;
       }
       if(legacyAttached&&!legacyDraftReady(draft,scope,source,at)){finish({status:'denied'});return;}
       if(draft&&!matches(draft,scope,source.revision)){finish({status:'stale'});return;}
       operation({records,finish,source,events:decoded.completion.events,draft,at,binding,authorized});
      });
     });
    });
   });
  });
 }

 function open(scope,{predecessor,method='seed'}={},resumeOnly=false) {
  if(!['seed','recount'].includes(method)||(scope.workflow==='outbound'&&method!=='seed'))return Promise.resolve({status:'invalid'});
  return transact(scope,resumeOnly?'readonly':'readwrite',({records,finish,source,events,draft,at,binding,authorized})=>{
   if(source.revision!==predecessor){finish({status:'stale'});return;}

   if(resumeOnly&&!draft){finish({status:'missing-draft'});return;}

   // Require a frozen baseline to seed, and never infer a FULL count from a
   // replacement product master. Missing optional evidence is not guessed.
   if(!readInspectionSnapshot(source.archive)||((draft?.method??method)==='seed'&&events.some(event=>event.unit==='case'&&!event.caseUnitsOverride&&!event.recordedCaseQuantity))){
    finish({status:'missing-evidence'});return;
   }
   const reserve=(originalActions=null)=>{
    if(!authorized()){finish({status:'denied'});return;}
    const snapshot=events.map(event=>event.unit==='case'&&!event.caseUnitsOverride&&event.recordedCaseQuantity?
     {...event,caseUnitsOverride:event.recordedCaseQuantity}:event);
    const created=draft??{
     key:draftKey(scope),kind:correctionDraftKind,schemaVersion:1,
     generation:scope.generation,predecessor,attempt:id(),revision:id(),method,
     savedAt:at,events:method==='seed'?snapshot:[],recoveryBinding:binding,
    };
    const capture=originalActions?{
     evidence:draft?.appended?.evidence??source.evidence,
     actions:[...originalActions,...(draft?.appended?.actions??[])],
     originalCount:originalActions.length,
    }:null;
    if(capture&&!validateActionCoverage(capture.actions,capture.evidence,created.events)){
     finish({status:'missing-evidence'});return;
    }
    if(!draft&&!resumeOnly){records.add(created);saveSummary(records,scope,created);}
    finish({status:draft?'resumed':'started',draft:created,...(capture?{capture}:{})});
   };
   if(scope.workflow==='inventory'){reserve();return;}
   readCompleteActions(records,source,events,actions=>{
    if(!actions){finish({status:'missing-evidence'});return;}
    reserve(actions);
   });
  });
 }

 function read(scope,directoryBinding) {
  return transact(scope,'readonly',({finish,draft})=>finish(draft?{status:'resumed',draft}:{status:'missing-draft'}),directoryBinding);
 }

 function readLegacy(scope,legacyAttached) {
  if(typeof legacyAttached!=='function')return Promise.resolve({status:'denied'});
  return transact(scope,'readonly',({finish,draft})=>finish({status:'resumed',draft}),undefined,legacyAttached);
 }

 function save(scope,{attempt,revision,events,appended}){
  const decoded=Array.isArray(events)&&events.length===0?[]:decodeInspectionEvents(events,scope.workflow);
  if(!decoded)return Promise.resolve({status:'invalid'});
  return transact(scope,'readwrite',({records,finish,draft,at,source})=>{
   if(!draft||draft.attempt!==attempt||draft.revision!==revision){finish({status:'stale'});return;}
   if(scope.workflow==='outbound'&&(!complete(appended?.evidence)||!Array.isArray(appended.actions)||
     appended.actions.length!==appended.evidence.count-source.evidence?.count||
     !appended.actions.every((action,i)=>isInspectionAction(action,source.evidence.count+i+1)))){
    finish({status:'missing-evidence'});return;
   }
   const updated={...draft,revision:id(),savedAt:at,events:decoded,...(appended?{appended}:{})};
   records.put(updated);
   saveSummary(records,scope,updated);
   finish({status:'saved',draft:updated});
  });
 }

 function effective(scope) {
  return transact(scope,'readonly',({finish,source})=>finish({status:'ready',result:source}));
 }

 function publish(scope,{attempt,revision,build,prepareDeliveries}){
  return transact(scope,'readwrite',({records,finish,source,events,draft,at,authorized})=>{
   // Retry returns the exact already-published attempt without changing the head.
   if(!draft&&source.key===resultKey(scope,attempt)&&source.draftRevision===revision){
    finish({status:'published',result:source});return;
   }
   if(!draft||draft.attempt!==attempt||draft.revision!==revision){finish({status:'stale'});return;}
   if(!draft.events.length){finish({status:'empty-draft'});return;}
   const sourceArchive=readInspectionSnapshot(source.archive);
   if(!sourceArchive){finish({status:'missing-evidence'});return;}
   const persist=sourceActions=>{
    if(!authorized()){finish({status:'denied'});return;}
    // Synchronous domain projection keeps the checked draft and frozen reference
    // in this same transaction. Never trust a snapshot supplied by UI state.
    let value;
    try{value=build(structuredClone({baseline:sourceArchive,events:draft.events}));}
    catch{finish({status:'invalid'});return;}
    const archive=readInspectionSnapshot(value?.archive);
    if(!sameBaseline(sourceArchive,archive)||!['matched','difference'].includes(value?.outcome)){
     finish({status:'invalid'});return;
    }
    const capture=scope.workflow==='outbound'?{
     evidence:draft.appended?.evidence??{...source.evidence,workId:attempt},
     actions:[...sourceActions,...(draft.appended?.actions??[])],
    }:null;
    if(scope.workflow==='outbound'&&(!complete(capture?.evidence)||
       !validateActionCoverage(capture.actions,capture.evidence,draft.events))){
     finish({status:'missing-evidence'});return;
    }
    const key=resultKey(scope,attempt);
    const saved=encodeInspectionCompletion(key,{
     id:attempt,revision:id(),completedAt:new Date(at).toISOString(),events:draft.events,
     outcome:value.outcome,archive,...(scope.workflow==='outbound'?{evidence:capture.evidence}:{}),
    });
    const result={...saved,predecessor:{key:source.key,revision:source.revision},draftRevision:revision,
     ...(source.archiveDelivery?{archiveDelivery:source.archiveDelivery,archiveOriginalAt:source.archiveOriginalAt??source.completedAt}:{})};
    let entries;
    try{entries=prepareDeliveries?.(result,capture)??[];}
    catch{finish({status:'missing-evidence'});return;}
    const progress={covered:0,excess:0,unverified:0};
    for(const item of archive.items){
     const expected=item[3],actual=item[4];
     if(item[5]){progress.unverified+=actual;continue;}
     progress.covered+=Math.min(expected,actual);
     progress.excess+=Math.max(0,actual-expected);
    }
    const summary=completionSummary(correctionSummaryKey(scope,attempt),scope,saved,progress);
    if(!isCompletionSummary(summary)){records.transaction.abort();return;}
    const base=originalSummaryKey(scope);
    writeCompletionDeliveries(records,entries,enrolled=>{
     if(!enrolled){finish({status:'delivery-full'});return;}
     if(!authorized()){records.transaction.abort();return;}
     records.add(result);
     if(scope.workflow==='outbound')writeInspectionActionPages(records,key,saved.revision,saved.completedAt,capture);
     records.add({...summary,correctionOf:base});
     records.put({key:correctionHeadKey(scope),kind:correctionHeadKind,generation:scope.generation,attempt,revision:saved.revision,
      originalSummary:base,effectiveSummary:summary.key,completedAt:saved.completedAt});
     records.delete(draftKey(scope));
     records.delete(summaryKey(scope));
     finish({status:'published',result});
    });
   };
   if(scope.workflow==='inventory'){persist([]);return;}
   readCompleteActions(records,source,events,actions=>{
    if(!actions){finish({status:'missing-evidence'});return;}
    persist(actions);
   });
  });
 }

 function directory(workspaceId, workflow, {after,limit=10,legacyAttached}={}){
  const binding=recoveryAuthority(workflow);
  const authorized=()=>binding!==undefined&&recoveryAuthority(workflow)===binding;
  if(!authorized()||!['inventory','outbound'].includes(workflow))return Promise.resolve({entries:[],next:null});
  const lower=JSON.stringify([correctionDraftKind,workspaceId,workflow]).slice(0,-1)+',',upper=lower+'\uffff';
  const start=typeof after==='string'&&after.startsWith(lower)&&after<upper?after:lower;
  const cap=Math.min(50,Math.max(1,Math.trunc(limit)||1));
  return storage.transact('readonly',(records,finish)=>{
   const request=records.openKeyCursor(IDBKeyRange.bound(start,upper,true)),entries=[];
   let last=null,visited=0;
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor||!authorized()){finish({entries:authorized()?entries:[],next:null});return;}
    if(entries.length>=cap||visited>=cap*8){finish({entries,next:last});return;}
    const key=last=cursor.primaryKey;
    visited++;
    let parts;
    try { parts=JSON.parse(key); }
    catch { cursor.continue();return; }
    if(!Array.isArray(parts)){cursor.continue();return;}
    const [,,,referenceId,runId,groupId,box]=parts;
    if(typeof groupId!=='string'||!groupId||(box!==null&&(typeof box!=='string'||!box))||
       key!==draftKey({workspaceId,workflow,referenceId,runId,groupId,box})){cursor.continue();return;}
    load(records,pointerKey({workspaceId,workflow,referenceId}),pointer=>{
     const run=pointer?.run;
     if(!run?.generation||run.runId!==runId){cursor.continue();return;}
     const scope={...run,groupId,box};
     load(records,summaryKey(scope),summary=>{
      if(authorized()&&summary?.kind===correctionDraftSummaryKind&&summary.generation===run.generation&&
         summary.recoveryBinding===binding){
       entries.push({key,scope,revision:summary.revision,savedAt:summary.savedAt,progress:summary.progress,
        expired:summary.savedAt<=now()-completionRetentionMs,recoveryBinding:binding});
      }else if(authorized()&&binding===null&&summary?.recoveryBinding===undefined&&legacyAttached?.(scope)){
       // Legacy records have no directory metadata. Probe only the connected
       // reference and effective predecessor, with no local/organization fallback.
       readEffectiveHead(records,scope,head=>{
        if(head===undefined){cursor.continue();return;}
        const sourceKey=head?resultKey(scope,head.attempt):scoped('inspection-record',scope);
        load(records,sourceKey,source=>{
         if(!live(source,now())||source.key!==sourceKey||source.status!=='complete'||
            (head&&source.revision!==head.revision)||hasOrganizationMarker(source)){cursor.continue();return;}
         load(records,key,draft=>{
          if(authorized()&&legacyAttached(scope)&&legacyDraftReady(draft,scope,source,now())){
           entries.push({key,scope,revision:draft.revision,savedAt:draft.savedAt,progress:draft.events.length,
            recoveryBinding:null,legacy:true});
          }
          cursor.continue();
         });
        });
       });
       return;
      }
      cursor.continue();
     });
    });
   };
  });
 }

 return {begin:(scope,options)=>open(scope,options),resume:(scope,options)=>open(scope,options,true),read,readLegacy,save,publish,effective,directory};
}

function matchingDraft(draft,scope,predecessor) {
 return draft.kind===correctionDraftKind&&draft.schemaVersion===1&&
  draft.generation===scope.generation&&draft.predecessor===predecessor&&
  typeof draft.attempt==='string'&&typeof draft.revision==='string'&&
  ['seed','recount'].includes(draft.method)&&Number.isFinite(draft.savedAt)&&
  Array.isArray(draft.events);
}

function legacyDraftReady(draft,scope,source,at) {
 return draft&&draft.recoveryBinding===undefined&&!hasOrganizationMarker(draft)&&!hasOrganizationMarker(source)&&
  draft.savedAt>at-completionRetentionMs&&matchingDraft(draft,scope,source.revision)&&
  draft.events.length<=maxCompletionEvents&&!!readInspectionSnapshot(source.archive);
}

function matches(draft,scope,predecessor) {
 return matchingDraft(draft,scope,predecessor)&&(draft.events.length===0||!!decodeInspectionEvents(draft.events,scope.workflow));
}

function complete(evidence) {
 return isInspectionEvidence(evidence)&&!evidence.partial&&!evidence.capped;
}

function readCompleteActions(records,source,events,accept) {
 const proof=source.evidence;
 if(!complete(proof)){accept(null);return;}
 const actions=[];
 function page(index){
  if(index>=Math.ceil(proof.count/actionsPerPage)){
   accept(validateActionCoverage(actions,proof,events)?actions:null);return;
  }
  const key=inspectionActionPageKey(source.key,source.revision,index);
  load(records,key,raw=>{
   const decoded=decodeInspectionActionPage(raw,key,source.revision,proof,index);
   if(!decoded){accept(null);return;}
   actions.push(...decoded);
   page(index+1);
  });
 }
 page(0);
}

// The expected item/rule multiset and scope cannot change across revisions.
// Zero-expected observations may legitimately appear or disappear.
function sameBaseline(before,after){
 if(!after||before.version!==after.version||before.external!==after.external)return false;
 const planned=archive=>archive.items.flatMap((row,i)=>row[3]>0?
  [JSON.stringify([...row.slice(0,4),archive.rules?.[i]??null])]:[]).sort();
 const prior=planned(before),next=planned(after);
 return prior.length===next.length&&prior.every((item,i)=>item===next[i]);
}
