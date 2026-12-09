import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhysicalScanQueue } from '../src/features/returns/physical-scan-queue.js';

test('blind input refuses excess without dropping queued scans and drains only committed FIFO batches', () => {
  const queue = createPhysicalScanQueue({ count: 3, bytes: 100, batch: 2 });
  const entries = [{ event: 'a' }, { event: '가나다' }, { event: 'c' }];
  assert.equal(queue.admit({ event: '가'.repeat(34) }), false);
  for (const entry of entries) assert.equal(queue.admit(entry), true);
  assert.equal(queue.admit({ event: 'd' }), false);
  assert.equal(queue.length, 3);
  assert.deepEqual(queue.peek(), entries.slice(0, 2));
  assert.throws(() => queue.release([entries[1]]), /order/);
  assert.deepEqual(queue.peek(), entries.slice(0, 2));
  queue.release(entries.slice(0, 2));
  assert.deepEqual(queue.peek(), [entries[2]]);
  assert.equal(queue.admit({ event: 'd' }), true);
});

test('incremental grade views keep membership, count, real ordinals and an exact bounded history', async () => {
  const { createPhysicalScanProjection } = await import('../src/features/returns/physical-scan-projection.js');
  const projection = createPhysicalScanProjection([], 15);
  for (let i = 1; i <= 1000; i++) projection.append({ id: String(i), sku: 'SKU', grade: i % 2 ? 'A' : 'B', code: '001', qty: 1 });
  assert.equal(projection.total, 1000);
  assert.equal(projection.review, 0);
  assert.equal(projection.history('A').length, 500);
  assert.equal(projection.history('A').tail.length, 15);
  assert.equal(projection.history('A').tail.at(-1).id, '999');
  assert.equal(projection.history('A').units({ sku: 'SKU' }), 500);
  assert.equal(projection.rows('A')[0].qty, 500);
  assert.equal(projection.rows('A')[0].ids.length, 500);
  assert.equal(projection.history('').units({ sku: 'SKU' }), 1000);
});
