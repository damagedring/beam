import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCartonIndex } from '../src/domain/carton-verification.js';
import { decodeOutboundDraft } from '../src/features/cartons/draft-record.js';
import { createOutboundDrafts } from '../src/features/cartons/drafts.js';
import { createCartonWork, projectCartonCompletion } from '../src/features/cartons/model.js';
import { applyOutboundDemand, createCartonReferenceIdentity } from '../src/features/cartons/reference.js';

const row = { group: 'ORDER', box: 'CARTON', name: 'Item', sku: 'SKU', barcode: '001', qty: 12,
  external: 'REF', store: 'Fictional store', country: '' };
const box = row.box;
const build = patch => createCartonIndex([{ ...row, ...patch }]);
const groupFor = index => index.groups.get(row.group);
const captured = { id: 'id', value: row.barcode, at: 1000, unit: 'case', caseUnitsOverride: 2 };

test('a failed draft write retries without editing and a lost CAS remains a conflict', async () => {
  const groups = build();
  const group = groupFor(groups);
  const errors = [];
  const writes = [];
  const store = { write(entry, expected) {
    writes.push({ entry, expected });
    if (writes.length === 1) throw Error('Transient failure');
    return writes.length === 2;
  } };
  const drafts = createOutboundDrafts('workspace', { store, onError: kind => errors.push(kind) });
  const snapshot = () => ({ events: [captured], innerOpen: 0, innerNext: 1 });
  drafts.queue(group, box, snapshot);
  await drafts.flush();
  assert(drafts.unsaved());
  await drafts.flush();
  assert.equal(writes.length, 2);
  assert.equal(writes[0].entry.revision, writes[1].entry.revision);
  assert.equal(drafts.unsaved(), false);
  drafts.queue(group, box, snapshot);
  await drafts.flush();
  await drafts.flush();
  assert.equal(writes.length, 3);
  assert.equal(writes[2].expected, writes[1].entry.revision);
  assert.deepEqual(errors, ['unavailable', 'conflict']);
  assert(drafts.unsaved());
  const {schemaVersion, workspaceId, ...legacy} = writes[0].entry;
  assert.equal(schemaVersion, 2);
  assert.equal(workspaceId, 'workspace');
  assert.equal(decodeOutboundDraft(legacy, 'workspace', legacy.key)?.savedAt, legacy.savedAt);
  assert.equal(decodeOutboundDraft(legacy, 'other', legacy.key), null);
  assert.equal(decodeOutboundDraft({ ...legacy, events: [{...captured, caseUnitsOverride: 0}] }, 'workspace', legacy.key), null);
});

test('an edit with the same scan identity differs from saved completion content', () => {
  const index = build({ catalogPack: 6 });
  const group = groupFor(index);
  const work = createCartonWork(() => captured.at, () => captured.id);
  work.connect('outbound', 'fixture', index);
  work.scan('outbound', group, box, captured.value, captured.at, 'case', 2);
  const saved = work.completionSnapshot('outbound', group, box);
  assert(work.matchesCompletion('outbound', group, box, saved));
  assert(work.reviseCaseUnits(group, box, captured.id, 3));
  assert.equal(work.completionSnapshot('outbound', group, box)[0].id, saved[0].id);
  assert.equal(work.matchesCompletion('outbound', group, box, saved), false);
  assert.equal(work.scopeProgress('outbound', group, box).covered, 3);
});

test('Outbound fingerprints track case/pack interpretation while order demand updates independently', async () => {
  const workbook = new Blob(['fixture workbook bytes']);
  const identity = createCartonReferenceIdentity();
  const first = { index: build({ caseInput: { code: 'CASE-1', hint: 6 }, catalogPack: 6 }) };
  const second = { index: build({ caseInput: { code: 'CASE-1', hint: 6 }, catalogPack: 8 }) };
  const third = { index: build({ caseInput: { code: 'CASE-2', hint: 6 }, catalogPack: 6 }) };
  for (const source of [first, second, third]) identity.associate(source, workbook, 'outbound');
  const [a, b, c] = await Promise.all([first, second, third].map(identity.reference));
  assert.equal(a.previousReferenceId, b.previousReferenceId);
  assert.equal(a.previousReferenceId, c.previousReferenceId);
  assert.notEqual(a.referenceId, b.referenceId);
  assert.notEqual(a.referenceId, c.referenceId);
  applyOutboundDemand(first.index, [{ group: row.group, sku: row.sku, units: 20 }]);
  const updated = { index: first.index };
  identity.associate(updated, workbook, 'outbound');
  assert.deepEqual(await identity.reference(updated), a);
  const display = { index: build({ caseInput: { code: 'CASE-1', hint: 6 }, catalogPack: 6, brand: 'Another brand' }) };
  identity.associate(display, workbook, 'outbound');
  assert.equal((await identity.reference(display)).referenceId, a.referenceId);
  const group = groupFor(first.index);
  assert.ok(projectCartonCompletion('outbound', group, box, [captured], true));
  const newAlias = { ...captured, value: 'CASE-1' };
  assert.ok(projectCartonCompletion('outbound', group, box, [newAlias]));
  assert.equal(projectCartonCompletion('outbound', group, box, [newAlias], true), null);
});

test('a configured carton reference is scoped to its worker destination and profile',async()=>{
  const identity=createCartonReferenceIdentity(), workbook=new Blob(['same workbook']);
  async function reference(destination,revision,generation) {
    const source={index:build(),...(destination?{organizationAdmission:{
      destination,identity:{fileId:'test-profile',revision},generation,
    }}:{})};
    identity.associate(source,workbook,'outbound');
    return identity.reference(source);
  }
  const local=await reference(null);
  const worker=await reference('worker-a','r1','session-1');
  assert.notEqual(worker.workbookId,local.workbookId);
  assert.notEqual(worker.referenceId,(await reference('worker-b','r1','session-1')).referenceId);
  assert.notEqual(worker.referenceId,(await reference('worker-a','r2','session-1')).referenceId);
  assert.deepEqual(worker,await reference('worker-a','r1','session-2'));
});

test('a reused order/carton identifier cannot acquire a different external order’s draft', () => {
  const initial = build();
  const former = groupFor(initial);
  const replacement = build({ external: 'DIFFERENT' });
  const work = createCartonWork(() => captured.at, () => captured.id);
  work.connect('outbound', 'first', initial);
  work.scan('outbound', former, box, row.barcode);
  work.connect('outbound', 'another', replacement, true);
  assert.equal(work.latest('outbound', groupFor(replacement), box), undefined);
  assert.equal(work.latest('outbound', former, box).id, captured.id);
});

test('durable Finish retires a failed pending revision as well as any prior saved checkpoint', async () => {
  const group = groupFor(build());
  for (const withPrior of [false, true]) {
    const records = new Map(), checkpoints = [];
    let fail = false, writes = 0;
    const store = {
      write(entry) {
        writes++;
        if (fail) throw Error('Temporary storage failure');
        records.set(entry.key, entry);
        return true;
      },
      read: key => records.get(key),
      discard(key, revision) {
        if (records.get(key)?.revision !== revision) return false;
        records.delete(key);
        return true;
      },
    };
    const drafts = createOutboundDrafts('workspace', { store, onCleaned: entry => checkpoints.push(entry.revision) });
    const snapshot = qty => () => ({ events: [{ ...captured, caseUnitsOverride: qty }], innerOpen: 0, innerNext: 1 });
    if (withPrior) {
      drafts.queue(group, box, snapshot(2));
      await drafts.flush();
    }
    fail = true;
    drafts.queue(group, box, snapshot(3));
    await drafts.flush();
    assert(drafts.unsaved());
    const finished = drafts.finishCheckpoints(group, box);
    assert.equal(finished.length, withPrior ? 2 : 1);
    drafts.finishCommitted(group, box, finished);
    fail = false;
    await drafts.flush();
    assert.equal(writes, withPrior ? 2 : 1);
    assert.equal(records.size, 0);
    assert.equal(drafts.unsaved(), false);
    assert.deepEqual(checkpoints, finished.map(entry => entry.revision));
  }
});

test('a refused replacement draft remains unsaved and cannot take the earlier order checkpoint', async () => {
  const first = groupFor(build()), second = groupFor(build({ external: 'DIFFERENT' }));
  const stored = [];
  const drafts = createOutboundDrafts('workspace', { store: { write: entry => (stored.push(entry), true) } });
  const snapshot = () => ({ events: [captured], innerOpen: 0, innerNext: 1 });
  drafts.queue(first, box, snapshot);
  await drafts.flush();
  drafts.queue(second, box, snapshot);
  assert(drafts.unsaved());
  assert.deepEqual(drafts.finishCheckpoints(second, box), []);
  assert.equal(drafts.list()[0].rows[0].external, first.external);
  drafts.queue(second, box, null);
  assert.equal(drafts.unsaved(), false);
});

test('current replay can agree while the captured product identities differ', () => {
  const index = build(), group = groupFor(index);
  const work = createCartonWork();
  work.connect('outbound', 'fixture', index);
  const product = { sku: row.sku, barcode: 'OLD-A', name: row.name, known: true };
  const event = { ...captured, product };
  assert(work.restoreDraft(group, box, { events: [event], innerOpen: 0, innerNext: 1 }));
  assert(work.matchesCompletion('outbound', group, box, [event]));
  assert.equal(work.matchesCompletion('outbound', group, box, [{...event,product:{...product,barcode:'OLD-B'}}]), false);
});

test('checkpoint batching copies only the current ledger once across a scan burst and retry', async () => {
  const group = groupFor(build());
  let snapshots = 0, attempts = 0;
  const store = { write() { if (++attempts === 1) throw Error('temporary'); return true; } };
  const drafts = createOutboundDrafts('workspace', { store });
  for (let n = 0; n < 1000; n++) {
    drafts.queue(group, box, () => {
      snapshots++;
      return { events: [captured], innerOpen: 0, innerNext: 1 };
    });
  }
  assert.equal(snapshots, 0);
  await drafts.flush();
  await drafts.flush();
  assert.equal(snapshots, 1);
  assert.equal(attempts, 2);
});

test('legacy and versioned draft rows accept the explicit ambiguous brand value', async () => {
  const index = createCartonIndex([{...row,brand:'Brand A'}, {...row,brand:'Brand B'}]);
  let entry;
  const drafts = createOutboundDrafts('workspace', { store: { write(value) { entry = value; return true; } } });
  drafts.queue(groupFor(index), box, () => ({ events: [captured], innerOpen: 0, innerNext: 1 }));
  await drafts.flush();
  assert.equal(entry.rows[0].brand, null);
  const {schemaVersion, workspaceId, ...legacy}=entry;
  assert.equal(decodeOutboundDraft(entry, 'workspace', entry.key)?.rows[0].brand, null);
  assert.equal(decodeOutboundDraft(legacy, 'workspace', entry.key)?.rows[0].brand, null);
});

test('a display-only brand refresh can still reconcile a legacy completion without product metadata', () => {
  const first = build({brand:'Old brand'}), refreshed = build({brand:'New brand'});
  const work = createCartonWork(() => captured.at, () => captured.id);
  work.connect('outbound', 'fixture', first);
  work.scan('outbound', groupFor(first), box, captured.value, captured.at, 'case', 2);
  const saved = work.completionSnapshot('outbound', groupFor(first), box);
  const draft = work.draftSnapshot(groupFor(first), box);
  work.connect('outbound', 'fixture', refreshed);
  assert(work.restoreDraft(groupFor(refreshed), box, draft));
  assert(work.matchesCompletion('outbound', groupFor(refreshed), box, saved));
});

test('opening a draft retries a failed admission, coalesces retries and pins successful snapshots', async t => {
  const priorKeyRange = globalThis.IDBKeyRange;
  globalThis.IDBKeyRange = { bound: (lower, upper) => [lower, upper] };
  t.after(() => { if (priorKeyRange) globalThis.IDBKeyRange = priorKeyRange; else delete globalThis.IDBKeyRange; });
  const errors = [], source = new Map();
  const store = {
    write(entry) { source.set(entry.key, entry); return true; },
    read: key => source.get(key),
    transact(_mode, run) {
      const rows = source.values();
      return new Promise(resolve => run({ openCursor() {
        const request = { result: null };
        function advance() {
          const { value } = rows.next();
          request.result = value ? { value, primaryKey: value.key, continue: () => queueMicrotask(advance) } : null;
          request.onsuccess();
        }
        queueMicrotask(advance);
        return request;
      } }, resolve));
    },
  };
  const producer = createOutboundDrafts('workspace', { store });
  const group = groupFor(build());
  producer.queue(group, box, () => ({ events: [captured], innerOpen: 0, innerNext: 1 }));
  await producer.flush();
  let checks = 0, releaseRetry;
  const retry = new Promise(resolve => { releaseRetry = resolve; });
  const reader = createOutboundDrafts('workspace', { store, onError: kind => errors.push(kind), async disposition() {
    if (++checks === 1) throw Error('Transient disposition read');
    await retry;
    return { completed: new Set(), retired: new Set() };
  } });
  assert.equal(await reader.load(), false);
  assert.deepEqual(reader.list(), []);
  const pending = reader.load();
  assert.equal(reader.load(), pending);
  releaseRetry();
  assert.equal(await pending, true);
  assert.equal(reader.list()[0]?.events[0]?.id, captured.id);
  assert.equal(await reader.load(), true);
  assert.equal(checks, 2);
  assert.deepEqual(errors, ['read-unavailable']);

  source.clear();
  const empty = createOutboundDrafts('workspace', { store });
  assert.equal(await empty.load(), true);
  producer.queue(group, box, () => ({ events: [captured], innerOpen: 0, innerNext: 1 }));
  await producer.flush();
  assert.equal(await empty.load(), true);
  assert.deepEqual(empty.list(), []);
  assert.equal(await empty.load({ refresh: true }), true);
  assert.equal(empty.list().length, 1);
});
