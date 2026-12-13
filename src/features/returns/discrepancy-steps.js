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

export function canAdvanceReturnDiscrepancy(stage, next) {
  return reviewTransitions[stage]?.some(([id]) => id === next) === true;
}

// This identifies the saved physical confirmation, not the current RAW or tab.
export function returnDiscrepancyNote(record) {
  return JSON.stringify([record.originalBatch || record.batch, record.at]);
}

export function returnDiscrepancyStage(action) {
  return typeof action === 'string' && action.startsWith(actionPrefix) ? action.slice(actionPrefix.length) : null;
}

export function discrepancyReview(record, audit = []) {
  if (record?.outcome !== 'difference') return null;
  const note = returnDiscrepancyNote(record);
  let stage = 'counted';
  for (const event of audit) {
    if (event.receipt !== record.receipt || event.note !== note) continue;
    const next = returnDiscrepancyStage(event.action);
    if (canAdvanceReturnDiscrepancy(stage, next)) stage = next;
  }
  return {stage, note, actions: reviewTransitions[stage]};
}

export function discrepancyReviewAction(review, next) {
  return review?.actions.some(([id]) => id === next) ? actionPrefix + next : null;
}
