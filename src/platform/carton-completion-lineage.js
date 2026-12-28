// Physical correction records retain the history reader's seven-part keys.
// Their reserved run slot never advances the workbook's actual run pointer.
const key = (kind,s,run=s.runId) => JSON.stringify([kind,s.workspaceId,s.workflow,s.referenceId,run,s.groupId,s.box]);
export const correctionDraftKind = 'inspection-correction-draft';
export const correctionDraftSummaryKind = 'inspection-correction-draft-summary';
export const correctionHeadKind = 'inspection-correction-effective';
export const correctionHeadKey = scope => key(correctionHeadKind,scope);
export const correctionRecordKey = (scope,attempt) => key('inspection-record',scope,'correction:'+attempt);
export const correctionSummaryKey = (scope,attempt) => key('inspection-summary',scope,'correction:'+attempt);
export const originalSummaryKey = scope => key('inspection-summary',scope);
export const isCorrectionSlot = slot => typeof slot==='string'&&slot.startsWith('correction:');
export const readStored = (store,key,next) => {const request=store.get(key);request.onsuccess=()=>next(request.result);};

export function readEffectiveHead(store,scope,accept) {
 readStored(store,correctionHeadKey(scope),row=>{
  if(!row){accept(null);return;}
  accept(validCorrectionHead(row,scope)&&row.generation===scope.generation?row:undefined);
 });
}

export function correctionScope(row){
 try{
  const [kind,workspaceId,workflow,referenceId,runId,groupId,box,...extra]=JSON.parse(row.key);
  if(kind!==correctionHeadKind||extra.length||!['outbound','inventory'].includes(workflow)||
     ![workspaceId,referenceId,runId,groupId].every(x=>typeof x==='string'&&x)||
     (box!==null&&(typeof box!=='string'||!box))||isCorrectionSlot(runId))return null;
  return {workspaceId,workflow,referenceId,runId,groupId,box};
 }catch{return null;}
}

export function validCorrectionHead(row,scope){
 return row?.kind===correctionHeadKind&&row.key===correctionHeadKey(scope)&&
  typeof row.attempt==='string'&&!!row.attempt&&typeof row.revision==='string'&&!!row.revision&&
  row.originalSummary===originalSummaryKey(scope)&&row.effectiveSummary===correctionSummaryKey(scope,row.attempt);
}
