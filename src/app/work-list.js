import {returnHistorySummary} from '../components/inspection-console/history-row.js';
import {discrepancyReview,discrepancyReviewLabel} from '../features/returns/discrepancy-review.js';
import {savedReturnConfirmation} from '../features/returns/work-session.js';

export function attachWorkList({
 $,window,getState,isImportBusy,isDirty,beamKnownJobs,beamKnownAsns,workLabel,saveWorkDetails,splitWork,workRevision,
 navigation,receiptDisplay,historyParty,beamL,beamView,switchWorkTab,switchOrderTab,notice,focusBeamInput,
}){
 const save=$('beamSaveHint');
 function list(){
  const state=getState();
  return beamKnownJobs().filter(w=>w.currentBatch&&(w.workNumber>1||w.workName||w.workWaybill||w.receipt||w.store||w.scans?.length||w.pending?.length||w.audit?.length)).map(w=>({
   batch:w.currentBatch,number:w.workNumber||1,label:workLabel(w),mode:w.searchMode==='b2c'?'B2C':'B2B',
   workName:w.workName||'',workWaybill:w.workWaybill||'',history:returnHistorySummary(w,historyParty(w)),
   active:w===state&&navigation.isInspection(),
   orders:beamKnownAsns(w).map(id=>{
    const saved=savedReturnConfirmation(w,id),review=discrepancyReview(saved,w.audit);
    const status=review?discrepancyReviewLabel(review.stage,beamL):saved?beamL('검수 완료','Inspection complete'):'';
    return {id,label:receiptDisplay(id)||id,status};
   }),
  }));
 }
 function open(batch,asn){
  if(isImportBusy()||!list().some(job=>job.batch===batch&&(!asn||job.orders.some(order=>order.id===asn))))return false;
  if(navigation.isInspection()&&$('barcode').value.trim()&&(getState().currentBatch!==batch||asn&&asn!==getState().receipt)){
   notice(beamL('스캔 입력을 기록한 뒤 다른 작업을 열어 주세요.','Record the pending scan before opening another work.'),'warning');
   return false;
  }
  if(beamView(false)===false)return false;
  if(getState().currentBatch!==batch&&!switchWorkTab(batch)){beamView(true);return false;}
  if(asn&&asn!==getState().receipt&&!switchOrderTab(asn)){
   notice(beamL('검수 대상 고정을 먼저 해제해 주세요.','Unlock the current order first.'),'warning');return false;
  }
  return true;
 }
 function updateSave(){
  const label=beamL('변경사항 저장','Save changes');save.setAttribute('aria-label',label);save.title=label;
  save.hidden=!isDirty()||/다운로드 요청됨|download requested/i.test($('saved').textContent);
 }
 save.onclick=async()=>{
  save.disabled=true;
  try{await $('save').onclick();}
  finally{save.disabled=false;updateSave();if(save.hidden)$('workFolderTitle').focus({preventScroll:true});}
 };
 navigation.watchView(view=>{$('workSidebarToggle').hidden=view==='home'||view==='folders';});
 new window.MutationObserver(updateSave).observe($('saved'),{childList:true,subtree:true,characterData:true});
 return {list,open,splitWork,workRevision,saveDetails:saveWorkDetails,focus:()=>focusBeamInput('barcode'),updateSave};
}
