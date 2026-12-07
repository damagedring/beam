import assert from 'node:assert/strict';
import {test} from 'node:test';
import {discrepancyReview, discrepancyReviewAction} from '../src/features/returns/discrepancy-review.js';
import {savedReturnConfirmation} from '../src/features/returns/work-session.js';

const receipt = 'fixture-asn', batch = 'fixture-round';
const record = {receipt, batch, at: '2026-11-30T03:00:00.000Z', outcome: 'difference'};
const event = next => ({action: 'return-discrepancy:' + next, note: JSON.stringify([batch, record.at]), receipt});
test('a physical count is not final approval and follow-up is bound to the saved count', () => {
  assert.equal(discrepancyReview(record).stage, 'counted');
  assert.equal(discrepancyReview({...record, outcome: 'matched'}), null);
  assert.equal(discrepancyReviewAction(discrepancyReview(record), 'adjusted'), null);
  assert.equal(discrepancyReview(record, [{...event('reported'), receipt:'other'}]).stage, 'counted');
  assert.equal(discrepancyReview({...record, batch:'new'}, [event('reported')]).stage, 'counted');
  const work = {currentBatch:batch, confirmations: [record]};
  assert.equal(savedReturnConfirmation(work,receipt),record);
  assert.equal(savedReturnConfirmation({...work,currentBatch:'new'},receipt),null);
});
test('new reference needs comparison; original reference needs adjustment before finalizing', () => {
  assert.equal(discrepancyReview(record, ['reported','new-reference','adjusted'].map(event)).stage, 'new-reference');
  assert.equal(discrepancyReview(record, ['reported','confirmed-original','adjusted'].map(event)).stage, 'confirmed-original');
  assert.equal(discrepancyReview(record, ['reported','confirmed-original','adjustment-requested','adjusted'].map(event)).stage, 'adjusted');
});
