import {registerConfirmationAction} from '../../ui/action-confirmation.js';
import {savedReturnConfirmation} from './work-session.js';

// Follow-up is separate from physical evidence and never sends a message or writes WMS.
const actionPrefix = 'return-discrepancy:';
const reviewTransitions = Object.freeze({
  counted: [['reported', '고객사에 전달했어요', 'Report sent to customer']],
  reported: [
    ['new-reference', '새 전산을 받았어요', 'Revised order received'],
    ['confirmed-original', '고객사가 기존 전산을 확정했어요', 'Customer confirmed original order'],
  ],
  'new-reference': [],
  'confirmed-original': [['adjustment-requested', '재고 조정을 요청했어요', 'Inventory adjustment requested']],
  'adjustment-requested': [['adjusted', '재고 조정을 확인했어요', 'Inventory adjustment verified']],
  adjusted: [],
});

export function discrepancyReview(record, audit = []) {
  if (record?.outcome !== 'difference') return null;
  const note = JSON.stringify([record.originalBatch || record.batch, record.at]);
  let stage = 'counted';
  for (const event of audit) {
    if (event.receipt !== record.receipt || event.note !== note || !event.action?.startsWith(actionPrefix)) continue;
    const next = event.action.slice(actionPrefix.length);
    if (reviewTransitions[stage].some(([id]) => id === next)) stage = next;
  }
  return {stage, note, actions: reviewTransitions[stage]};
}

export function discrepancyReviewAction(review, next) {
  return review?.actions.some(([id]) => id === next) ? actionPrefix + next : null;
}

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
 switchWorkTab,assignReceipt,focusBeamInput,audit,changed,draw}) {
 function sameReturnRecheckScope(){
  const state=getState(),saved=savedReturnConfirmation(state,state.receipt);
  return saved?JSON.stringify([state.currentBatch,state.receipt,saved.at]):'';
 }
 $('returnRecheck').onclick=()=>{
  const scope=sameReturnRecheckScope();
  if(!scope||isOrganizationInspection())return;
  const dialog=$('returnRecheckDialog');
  dialog.dataset.scope=scope;
  openUtilityDialog('returnRecheckDialog','returnRecheck','returnRecheckClose');
 };
 $('returnRecheckStart').onclick=()=>{
  const dialog=$('returnRecheckDialog');
  if(!dialog.open||dialog.dataset.scope!==sameReturnRecheckScope()||!sameReturnRecheckScope()||isOrganizationInspection())return;
  const {receipt,store,storeSelection}=getState();
  if(!switchWorkTab('',true))return;
  const state=getState();state.store=store;
  if(storeSelection)state.storeSelection=storeSelection;
  $('store').value=store;
  dialog.close();
  assignReceipt(receipt);
  focusBeamInput('barcode','overviewStatus');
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
