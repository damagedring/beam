import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createReturnLineage, effectiveReturnEvents, finishReturnCorrection, openReturnCorrection,
  returnLineageKey, saveReturnCorrection,
} from '../src/features/returns/reinspection-lineage.js';

const scope = { workspace: 'W', reference: 'f'.repeat(64), batch: 'work-7', receipt: 'ASN-A' };
const at = '2026-12-13T10:00:00.000Z';
const event = (id, properties = {}) => ({
  id, batch: scope.batch, receipt: scope.receipt, qty: 1, at, ...properties,
});
const scans = [
  event('first', { qty: 10, barcode: '0012', mode: 'FULL', originReceipt: 'ASN-X' }),
  event('second', { qty: 1, grade: 'A' }),
];

const completion = {
  batch: scope.batch, receipt: scope.receipt, at, outcome: 'matched',
  signature: 'v2:sha256-chunks:' + JSON.stringify([scope.reference, scope.batch, scope.receipt, scans, []]),
};

function initial() {
  const created = createReturnLineage(scope, { id: 'original', events: scans, completion }, []);
  assert.equal(created.status, 'created');
  return created.lineage;
}

function expected(lineage) {
  return { scope, revision: lineage.revision, predecessor: lineage.history.at(-1).id, attempt: lineage.draft?.id };
}

test('seeded correction preserves observation identity, order and old completion, with no new job ID', () => {
  const origin = initial();
  const { status, lineage } = openReturnCorrection(origin, expected(origin), { id: 'retry-1', mode: 'seed' });
  assert.equal(status, 'opened');
  assert.equal(lineage.scope.batch, scope.batch);
  assert.deepEqual(lineage.draft.events, scans);
  lineage.draft.events[0].qty = 9;
  assert.deepEqual(lineage.history[0].events, scans);
  assert.deepEqual(origin.history[0].completion, completion);
  assert.equal(origin.draft, null);
});

test('fresh recount is explicit; double-open cannot replace mode or race an existing attempt', () => {
  const origin = initial();
  const stale = expected(origin);
  assert.equal(openReturnCorrection(origin, stale, { id: 'retry-1' }).status, 'invalid');
  const { lineage } = openReturnCorrection(origin, stale, { id: 'retry-1', mode: 'seed' });
  assert.equal(openReturnCorrection(lineage, stale, { id: 'retry-2', mode: 'recount' }).status, 'stale');
  const resumed = openReturnCorrection(lineage, expected(lineage), { id: 'retry-2', mode: 'recount' });
  assert.equal(resumed.status, 'resume');
  assert.equal(resumed.lineage.draft.mode, 'seed');
  const empty = openReturnCorrection(origin, stale, { id: 'retry-1', mode: 'recount' }).lineage;
  assert.deepEqual(empty.draft.events, []);
  assert.deepEqual(empty.history[0].events, scans);
});

test('effective totals select only the latest completion, never an active draft or both revisions', () => {
  const origin = initial();
  const { lineage: draft } = openReturnCorrection(origin, expected(origin), { id: 'retry-1', mode: 'seed' });
  const applied = saveReturnCorrection(draft, expected(draft), [scans[0], event('added', { qty: 3 })]);
  assert.equal(applied.status, 'saved');
  const sibling = event('sibling', { receipt: 'ASN-B' });
  const otherWork = event('unrelated', { batch: 'work-8' });
  const current = [scans[0], sibling, scans[1], otherWork];
  assert.deepEqual(effectiveReturnEvents(applied.lineage, scope, current), current);
  const nextConfirmation = {
    ...completion, at: '2026-12-13T10:10:00.000Z',
    signature: 'v2:sha256-chunks:' + JSON.stringify([scope.reference, scope.batch, scope.receipt, applied.lineage.draft.events, []]),
  };
  assert.equal(finishReturnCorrection(applied.lineage, expected(applied.lineage), completion).status, 'invalid');
  assert.equal(finishReturnCorrection(applied.lineage, expected(draft), nextConfirmation).status, 'stale');
  const done = finishReturnCorrection(applied.lineage, expected(applied.lineage), nextConfirmation);
  assert.equal(done.status, 'finished');
  assert.deepEqual(done.lineage.history[0], origin.history[0]);
  assert.deepEqual(effectiveReturnEvents(done.lineage, scope, current), [scans[0], sibling, otherWork, event('added', { qty: 3 })]);
  assert.equal(finishReturnCorrection(done.lineage, expected(applied.lineage), nextConfirmation).status, 'already-finished');
});

test('cross-work/ASN events, malformed evidence, and overlapping observation IDs fail closed', () => {
  const origin = initial();
  const wrong = { ...scope, batch: 'work-9' };
  assert.notEqual(returnLineageKey(scope), returnLineageKey(wrong));
  assert.equal(createReturnLineage(wrong, origin.history[0], []).status, 'invalid');
  const { lineage } = openReturnCorrection(origin, expected(origin), { id: 'retry-1', mode: 'seed' });
  assert.equal(saveReturnCorrection(lineage, expected(lineage), [event('bad', { receipt: 'ASN-X' })]).status, 'invalid');
  assert.equal(saveReturnCorrection(lineage, expected(lineage), [scans[0], scans[0]]).status, 'invalid');
  assert.equal(effectiveReturnEvents(lineage, scope, [event('first', { batch: 'work-9' })]), null);
});


test('the initial snapshot must match the predecessor seal; unresolved pending is not omitted', () => {
  const snapshot = initial().history[0];
  const tampered = { ...snapshot, events: [event('first', {qty: 999}), scans[1]] };
  assert.equal(createReturnLineage(scope, tampered, []).status, 'invalid');
  assert.equal(createReturnLineage(scope, snapshot, [event('pending')]).status, 'invalid');
  assert.equal(createReturnLineage({ ...scope, reference: 'b'.repeat(64) }, snapshot, []).status, 'invalid');
});
