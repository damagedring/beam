import assert from 'node:assert/strict';
import test from 'node:test';
import { appendInventoryScanRows, inventoryPasteFeedback, inventoryPasteRowLimit, parseInventoryScanPaste } from '../src/features/cartons/inventory-scan-paste.js';

test('plain Excel text keeps repetitions, leading zeros, and clipboard line references', () => {
  assert.deepEqual(parseInventoryScanPaste('00031\t\r\n00031\r\n\r\n \nSKU-02\r\uAC00-1'), {
    rows: [{ code: '00031', line: 1 }, { code: '00031', line: 2 }, { code: 'SKU-02', line: 5 }, { code: '가-1', line: 6 }],
  });
});

test('rectangular or structured clipboard data and reserved commands are not applied', () => {
  for (const input of ['00031\nSKU-02\t7', '00031\n\tSKU-02', '00031\nSKU-02\t\t']) {
    assert.deepEqual(parseInventoryScanPaste(input), { issue: 'columns', line: 2 });
  }
  for (const input of ['[', ']', '=0050', '"SKU-1\nSKU-2"', 'SKU\x00-02', 'x'.repeat(201)]) {
    assert.deepEqual(parseInventoryScanPaste('00031\n'+input), { issue: 'code', line: 2 });
  }
  assert.deepEqual(parseInventoryScanPaste(' \n\r\n'), { issue: 'empty' });
});

test('bounded clipboard validation rejects over-capacity payloads before application', () => {
  assert.equal(inventoryPasteRowLimit, 2500);
  const atLimit = Array(2500).fill('0'.repeat(200)).join('\t\r\n');
  assert.equal(parseInventoryScanPaste(atLimit).rows.length, inventoryPasteRowLimit);
  assert.deepEqual(parseInventoryScanPaste(atLimit+'\n0004'), { issue: 'limit' });
  assert.deepEqual(parseInventoryScanPaste(' '.repeat(510001)), { issue: 'limit' });
});

test('mixed decisions and interrupted batches report actual applied counts without silently replaying', () => {
  const rows = parseInventoryScanPaste('00001\n00001\nAMBIG\nUNEXPECTED\nCASE\n\nSTOP\nUNTOUCHED').rows;
  const attempts = [], recorded = [];
  const result = appendInventoryScanRows(rows, code => {
    attempts.push(code);
    if (code === 'STOP') throw Error('storage gone');
    if (code === 'AMBIG') return 'conflict';
    if (code === 'CASE') return 'wrong-unit';
    recorded.push(code);
    return code === 'UNEXPECTED' ? 'unexpected' : recorded.length === 1 ? 'accepted' : 'excess';
  });
  assert.deepEqual(attempts, ['00001','00001','AMBIG','UNEXPECTED','CASE','STOP']);
  assert.deepEqual(recorded, ['00001','00001','UNEXPECTED']);
  assert.deepEqual(result, { added: 3, unexpected: 1, excess: 1, declined: 2, lines: [3, 5], stoppedAt: 7 });
  assert.match(inventoryPasteFeedback((_, en) => en, result), /3 added · 1 not expected · 1 extra · 2 not added \(rows 3, 5\). Stopped at row 7/);
});
