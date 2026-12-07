import {discrepancyReview, discrepancyReviewLabel} from './discrepancy-review.js';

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
 $('currentAsnActions').hidden=!state.receipt;
 $('activeAsnMark').innerHTML=record?completionMark(state.receipt):'';
 const isReport=inspectionReportState(true).mode==='report',reference=referenceFingerprintState();
 report.hidden=!isReport||!!saved&&!record;
 $('print').disabled=!state.receipt||!!saved&&!record;
 button.hidden=!!saved;button.disabled=readOnly||result.blocked||reference.status!=='ready';
 button.textContent=result.mode==='report'?beamL('실물 확인 완료','Confirm physical count'):beamL('검수 완료','Finish inspection');button.setAttribute('data-mode',result.mode);
 const hint=result.blocked?result.message:reference.status!=='ready'?fingerprintReadinessMessage(reference.status):result.mode==='report'?(language==='en'?'Complete inspection with discrepancies retained':'차이 기록을 남기고 검수 완료'):(language==='en'?'Finish matched inspection':'수량 일치 검수 완료');
 const savedHint=!saved?'':saved.outcome==='difference'
  ?discrepancyReviewLabel(review.stage,beamL)
  :beamL('검수 완료 · 읽기 전용','Inspection complete · read only');
 $('confirmHint').textContent=savedHint||hint;button.title=hint;
 if(saved&&!record)$('confirmHint').textContent+=' · '+beamL('현재 기준자료와 별도로 저장된 기록','Record saved against earlier reference data');
 if(result.mode==='report'){button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','confirmDifferenceDialog');}else{button.removeAttribute('aria-haspopup');button.removeAttribute('aria-controls');}
 mix.hidden=!allocationReviewEntries().some(e=>(e.receipt||e.holdOrigin)===state.receipt);
 mix.disabled=readOnly||!!state.receiptLocked;mix.textContent=language==='en'?'Assign':'배정 검토';
 if($('reportDialog').open)refreshReportDialog();
 if($('discrepancyReviewDialog').open)paintDiscrepancyReview();
}
