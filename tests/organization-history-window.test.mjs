import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readHistoryWindow} from '../src/app/organization-history-view.js';
import {event, profile} from './fixtures/organization-drive.mjs';

const revision = 'd'.repeat(64);
const stream = (streamId, events, issue) => ({streamId, worker: streamId, events, issue});
const page = (results, next = null) => ({results, next, complete: next === null});
function read(pages, cursor = 0) {
  const requests = [];
  const result = readHistoryWindow({profileFileId: profile.fileId, cursor, async fetchPage(number) {
    requests.push(number);
    const result = pages.get(number);
    if (result instanceof Error) throw result;
    return result;
  }});
  return {requests, result};
}

test('a busy first worker retains a separate cursor for later worker matches', async () => {
  const early = Array.from({length: 2000}, (_, i) => event('EARLY-' + i, revision));
  const later = event('LATER-SEARCH-TARGET', revision, {at: '2026-12-04T10:00:00.000Z'});
  const pages = new Map([
    [0, page([stream('a', early), stream('denied', null, 'denied')], 2)],
    [2, page([stream('later', [later])])],
  ]);
  const first = read(pages);
  const result = await first.result;
  assert.deepEqual(first.requests, [0]);
  assert.equal(result.rows.length, early.length);
  assert.equal(result.next, 2);
  assert.deepEqual(result.issues, [{worker: 'denied', issue: 'denied'}]);
  const next = read(pages, result.next);
  assert.deepEqual((await next.result).rows.map(row => row.id), [later.id]);
  assert.deepEqual(next.requests, [2]);
});

test('causal reduction precedes the prefetch budget even for a long revision chain', async () => {
  const chain = [event('CHAIN', revision)];
  for (let i = 1; i < 2001; i++) chain.push(event('CHAIN', revision, {
    previousRevision: chain.at(-1).id,
  }));
  const last = event('OTHER', revision);
  const pages = new Map([
    [0, page([stream('a', chain), stream('b', [])], 2)],
    [2, page([stream('c', [last]), stream('d', [])], 4)],
    [4, page([stream('e', [])])],
  ]);
  const first = read(pages);
  const result = await first.result;
  assert.deepEqual(first.requests, [0, 2]);
  assert.deepEqual(result.rows.map(row => row.id), [chain.at(-1).id, last.id]);
  assert.equal(result.next, 4);
});

test('interrupted prefetch retains a retryable cursor, but stale scope returns no rows', async () => {
  const pageZero = page([stream('a', [event('OLD', revision)]), stream('b', [])], 2);
  const transient = read(new Map([[0, pageZero], [2, Error('unavailable')]]));
  const result = await transient.result;
  assert.equal(result.interrupted, true);
  assert.equal(result.rows.length, 1);
  assert.equal(result.next, 2);
  const stale = Object.assign(Error('history-scope-changed'), {status: 409});
  const changed = read(new Map([[0, pageZero], [2, stale]]));
  await assert.rejects(changed.result, /history-scope-changed/);
});
