import {discrepancyReview, discrepancyReviewLabel} from './discrepancy-review.js';

const receiptReasonCodes = new WeakMap();

export function paintReturnReasonCodes($, rows) {
 const container = $('returnReasonCodes'), value = $('returnReasonCodesValue');
 let text = '';
 if (rows?.length) {
  text = receiptReasonCodes.get(rows);
  if (text === undefined) {
   const codes = new Set(rows.map(row => String(row.returnReasonCode ?? '').trim()).filter(Boolean));
   text = [...codes].join(' · ');
   receiptReasonCodes.set(rows, text);
  }
 }
 if (value.textContent !== text) value.textContent = text;
 container.hidden = !text;
}

export function paintReturnCompletion({$,state,completionState,savedReturnConfirmation,inspectionCompletion,
 returnReadOnly,receiptIds,latestSheetEvent,isOrganizationInspection,beamL,completionMark,
 inspectionReportState,referenceFingerprintState,fingerprintReadinessMessage,language,
 allocationReviewEntries,refreshReportDialog,paintDiscrepancyReview}){
 const result=completionState(),button=$('confirmInspection'),report=$('directReport'),mix=$('orderMixReview');
 const saved=savedReturnConfirmation(state,state.receipt),record=saved&&inspectionCompletion(),readOnly=returnReadOnly();
 $('barcode').disabled=$('scanbutton').disabled=readOnly||!receiptIds.length;
 $('undo').disabled=readOnly||!latestSheetEvent();
 $('reset').disabled=readOnly||!state.receipt;
 const review=discrepancyReview(saved,state.audit);
 $('returnReview').hidden=!review||isOrganizationInspection();
 $('returnRecheck').hidden=!saved||isOrganizationInspection();
 $('returnRecheck').textContent=beamL('재검수 시작','Start reinspection');
 $('currentAsnActions').hidden=$('returnPrimaryActions').hidden=!state.receipt;
 $('activeAsnMark').innerHTML=record?completionMark(state.receipt):'';
 const isReport=inspectionReportState(true).mode==='report',reference=referenceFingerprintState();
 report.hidden=!isReport||!!saved&&!record;
 $('print').disabled=!state.receipt||!!saved&&!record;
 button.hidden=!!saved;button.disabled=readOnly||result.blocked||reference.status!=='ready';
 button.textContent=result.mode==='report'?beamL('실물 확인 완료','Confirm physical count'):beamL('검수 완료','Finish inspection');button.setAttribute('data-mode',result.mode);
 const hint=result.blocked?result.message:reference.status!=='ready'?fingerprintReadinessMessage(reference.status):result.mode==='report'?(language==='en'?'Confirm physical count and keep discrepancies open':'실물 확인을 마치고 전산과의 차이는 열어 둡니다'):(language==='en'?'Finish matched inspection':'수량 일치 검수 완료');
 const savedHint=!saved?'':saved.outcome==='difference'
  ?discrepancyReviewLabel(review.stage,beamL)
  :beamL('검수 완료 · 읽기 전용','Inspection complete · read only');
 $('confirmHint').textContent=savedHint||hint;button.title=hint;
 if(saved&&!record)$('confirmHint').textContent+=' · '+beamL('현재 기준자료와 별도로 저장된 기록','Record saved against earlier reference data');
 button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','confirmDifferenceDialog');
 mix.hidden=!allocationReviewEntries().some(e=>(e.receipt||e.holdOrigin)===state.receipt);
 mix.disabled=readOnly||!!state.receiptLocked;mix.textContent=language==='en'?'Assign':'배정 검토';
 if($('reportDialog').open)refreshReportDialog();
 if($('discrepancyReviewDialog').open)paintDiscrepancyReview();
}

export function bindReturnCompletionDialog({$,getState,completionState,confirmationSignature,returnReadOnly,beamL,openUtilityDialog,
 notice,confirmationFingerprintGuard,confirmMatchedInspection,completeLocalInspection,printComparison}) {
function completionDialogScope(mode){
 return JSON.stringify([mode,getState().currentBatch,getState().receipt,confirmationSignature(getState().receipt)]);
}
function openInspectionConfirm(mode){
 const dialog=$('confirmDifferenceDialog');
 dialog.dataset.scope=completionDialogScope(mode);
 $('confirmDifferenceTitle').textContent=mode==='matched'?beamL('검수를 완료할까요?','Finish this inspection?'):
  beamL('실물 확인을 마칠까요? 전산과 다른 내역은 아직 해결되지 않았어요.','Confirm the physical count? Order discrepancies remain open.');
 $('confirmDifferenceAccept').textContent=mode==='report'?beamL('실물 확인 완료','Confirm physical count'):beamL('검수 완료','Finish inspection');
 $('confirmDifferenceClose').textContent=beamL('취소','Cancel');
 $('confirmInspectionPrintMenu').hidden=true;
 $('confirmInspectionShare').setAttribute('aria-expanded','false');
 openUtilityDialog('confirmDifferenceDialog','confirmInspection','confirmDifferenceClose');
}
function currentInspectionDialog(){
 const dialog=$('confirmDifferenceDialog'),result=completionState();
 if(dialog.open&&!returnReadOnly()&&!result.blocked&&dialog.dataset.scope===completionDialogScope(result.mode))return result;
 if(dialog.open)dialog.close();
 notice(beamL('검수 내용이 바뀌었어요. 다시 확인해 주세요.','The inspection changed. Review it before finishing.'),'warning');
 return null;
}
$('confirmDifferenceAccept').onclick=()=>{
 if(!confirmationFingerprintGuard())return;
 const result=currentInspectionDialog();if(!result)return;
 $('confirmDifferenceDialog').close();
 if(result.mode==='matched')confirmMatchedInspection();else completeLocalInspection('difference');
};
$('confirmInspectionShare').onclick=()=>{
 if(!currentInspectionDialog())return;
 const menu=$('confirmInspectionPrintMenu');
 menu.hidden=!menu.hidden;
 $('confirmInspectionShare').setAttribute('aria-expanded',String(!menu.hidden));
 if(!menu.hidden)$('confirmInspectionPrint').focus();
};
$('confirmInspectionPrint').onclick=()=>{
 if(currentInspectionDialog())printComparison();
};
 return openInspectionConfirm;
}
