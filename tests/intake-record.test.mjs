import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeIntakeRecord, intakeKey } from '../src/features/returns/intake-record.js';
import { defaultInspectionWorkspace } from '../src/platform/inspection-completion-record.js';

const startedAt = '2026-11-01T01:02:03.000Z';
const legacy = {
  key: intakeKey(defaultInspectionWorkspace, 'shipment', 'profile', '001234', 'ASN-1'),
  signature: JSON.stringify([['000123', 'SKU', 2]]),
  receipt: 'ASN-1', waybill: '001234', expected: 2, recorded: 1, counts: [['000123', 1]],
  startedAt, at: startedAt, timezone: 'UTC',
};

test('legacy intake decodes without changing its timestamp or durable bytes', () => {
  const before = JSON.stringify(legacy);
  const decoded = decodeIntakeRecord(legacy);
  assert.equal(decoded.legacy, true);
  assert.equal(decoded.record.startedAt, startedAt);
  assert.equal(decoded.record.runId, `legacy:${startedAt}`);
  assert.equal(decoded.record.revision, 1);
  assert.equal(JSON.stringify(legacy), before);
});

test('invalid counts, incompatible versions and inconsistent owners are rejected', () => {
  assert.equal(decodeIntakeRecord({ ...legacy, recorded: 2 }), null);
  assert.equal(decodeIntakeRecord({ ...legacy, counts: [['000123', 3]], recorded: 2 }), null);
  assert.equal(decodeIntakeRecord({ ...legacy, counts: [['000123', 1], ['000123', 1]], recorded: 2 }), null);
  assert.equal(decodeIntakeRecord({ ...legacy, schemaVersion: 99 }), null);
  assert.equal(decodeIntakeRecord({ ...legacy, receipt: 'OTHER' }), null);
  assert.equal(decodeIntakeRecord({ ...legacy, key: intakeKey('another-workspace', 'shipment', 'profile', '001234', 'ASN-1') }), null);
});
