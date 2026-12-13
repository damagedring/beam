import {registerConfirmationAction} from '../../ui/action-confirmation.js';
import {savedReturnConfirmation} from './work-session.js';

import {discrepancyReview,discrepancyReviewAction} from './discrepancy-steps.js';
export {discrepancyReview,discrepancyReviewAction} from './discrepancy-steps.js';

export function discrepancyReviewLabel(stage, l) {
  return l(...({
    counted: ['실물 확인 완료 · 고객사 전달 필요', 'Physical count confirmed · report needed'],
    reported: ['고객사 답변 대기', 'Awaiting customer response'],
    'new-reference': ['새 전산 수신 · 다시 대조 필요', 'Revised order received · comparison needed'],
    'confirmed-original': ['기존 전산 확정 · 재고 조정 요청 필요', 'Original order confirmed · adjustment request needed'],
    'adjustment-requested': ['재고 조정 확인 대기', 'Awaiting inventory adjustment'],
    adjusted: ['최종 완료 · 재고 조정 확인', 'Finalized · inventory adjustment verified'],
  }[stage]));
}

export function attachDiscrepancyReview({$,document,beamL,getState,isOrganizationInspection,openUtilityDialog,
 loadReinspection,audit,changed,draw}) {
 function sameReturnRecheckScope(){
  const state=getState(),saved=savedReturnConfirmation(state,state.receipt);
  return saved?JSON.stringify([state.currentBatch,state.receipt,saved.at]):'';
 }
 $('returnRecheck').onclick=()=>{
  const scope=sameReturnRecheckScope();
  if(!scope||isOrganizationInspection())return;
  loadReinspection();
 };
 function paintDiscrepancyReview(){
  const state=getState(),dialog=$('discrepancyReviewDialog'),record=savedReturnConfirmation(state,state.receipt);
  const review=discrepancyReview(record,state.audit);
  if(!review||dialog.dataset.scope!==sameReturnRecheckScope()||isOrganizationInspection()){dialog.close();return;}
  const status=$('discrepancyReviewStatus'),actions=$('discrepancyReviewActions');
  const label=discrepancyReviewLabel(review.stage,beamL);
  if(status.textContent===label&&actions.dataset.stage===review.stage)return;
  status.textContent=label;actions.dataset.stage=review.stage;
  actions.replaceChildren(...review.actions.map(([id,ko,en])=>{
   const button=document.createElement('button');button.type='button';button.dataset.reviewStep=id;button.textContent=beamL(ko,en);
   registerConfirmationAction(button);
   return button;
  }));
 }
 $('returnReview').onclick=()=>{
  const state=getState();
  if(!discrepancyReview(savedReturnConfirmation(state,state.receipt),state.audit)||isOrganizationInspection())return;
  $('discrepancyReviewDialog').dataset.scope=sameReturnRecheckScope();
  paintDiscrepancyReview();
  openUtilityDialog('discrepancyReviewDialog','returnReview','discrepancyReviewClose');
 };
 $('discrepancyReviewActions').onclick=e=>{
  const step=e.target.closest('button[data-review-step]'),dialog=$('discrepancyReviewDialog');
  if(!step||!dialog.open||dialog.dataset.scope!==sameReturnRecheckScope()||isOrganizationInspection())return;
  const state=getState(),record=savedReturnConfirmation(state,state.receipt),review=discrepancyReview(record,state.audit);
  const action=discrepancyReviewAction(review,step.dataset.reviewStep);
  if(!action)return;
  audit(action,[],record.receipt,review.note);
  $('discrepancyReviewClose').focus();
  changed();draw();
 };
 return {refresh:paintDiscrepancyReview};
}
