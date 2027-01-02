import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const platform = ['platform/indexed-recovery.js', 'platform/completion-deliveries.js', 'platform/organization-history.js'];
const returns = ['reinspection-storage.js', 'reinspection-lineage.js', 'split-completion.js','discrepancy-steps.js']
  .map(name => 'features/returns/' + name);
const modules = new Set([...platform, ...returns, 'inspection-archive/returns.js','inspection-archive/canonical-json.js']);

test('Returns reinspection writes one durable lineage and checkpoint across competing tabs', async ({ context }) => {
  await context.route('http://beam.test/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>IndexedDB fixture</title>' });
    if (!modules.has(name)) return route.abort();
    return route.fulfill({
      contentType: 'text/javascript',
      body: await readFile(new URL('../../src/' + name, import.meta.url), 'utf8'),
    });
  });
  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(tabs.map(page => page.goto('http://beam.test/')));
  const original = await tabs[0].evaluate(async () => {
    const { createIndexedRecoveryStore } = await import('/platform/indexed-recovery.js');
    const scope = { workspace: 'default', reference: 'f'.repeat(64), batch: 'work-7', receipt: 'ASN-A' };
    const at = '2026-12-13T10:00:00.000Z';
    const events = [{ id: 'scan-1', receipt: scope.receipt, batch: scope.batch, qty: 10, at, mode: 'FULL' }];
    const completion = { receipt: scope.receipt, batch: scope.batch, at, outcome: 'matched',
      signature: 'v2:sha256-chunks:' + JSON.stringify([scope.reference, scope.batch, scope.receipt, events, []]) };
    const text = JSON.stringify({ format: 'beam-return-recovery', version: 2, workspaceId: scope.workspace, source: 'asn-baseline',
      envelope: { format: 'logistics-work-delta', version: 1, reference: { root: scope.reference },
        work: { currentBatch: scope.batch, scans: events, confirmations: [completion], pending: [] } } });
    const old = await new Promise((resolve, reject) => {
      const req = indexedDB.open('beam-work-recovery', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('drafts', { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = old.transaction('drafts', 'readwrite');
      tx.objectStore('drafts').put({ key: 'v2:returns', revision: 'prior', text });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    old.onversionchange = () => { globalThis.v1Closed = true; old.close(); };
    const work = createIndexedRecoveryStore();
    if ((await work.read('v2:returns')).revision !== 'prior' || globalThis.v1Closed !== true) {
      throw Error('Database did not upgrade in place or release the incompatible connection');
    }
    return { scope, snapshot: { id: 'origin', completion, events } };
  });
  const results = await Promise.all(tabs.map((page, i) => page.evaluate(async ({ scope, snapshot, i }) => {
    const { createIndexedRecoveryStore } = await import('/platform/indexed-recovery.js');
    const { createReturnReinspectionStorage } = await import('/features/returns/reinspection-storage.js');
    const db = createReturnReinspectionStorage(createIndexedRecoveryStore());
    const text = JSON.stringify({ format: 'beam-return-recovery', version: 2, workspaceId: scope.workspace, source: 'asn-baseline',
      envelope: { format: 'logistics-work-delta', version: 1, reference: { root: scope.reference },
        work: { currentBatch: scope.batch, scans: snapshot.events, confirmations: [snapshot.completion], pending: [] } } });
    return db.open({
      scope, snapshot, pending: [],
      expected: { scope, revision: null, predecessor: 'origin' },
      options: { id: 'attempt-' + i, mode: 'seed' },
      checkpointOwnerRevision: 'prior',
      checkpoint: { key: 'v2:returns', revision: 'next-' + i, text },
    });
  }, { ...original, i })));
  expect(results.map(result => result.status).sort()).toEqual(['opened', 'stale-checkpoint']);
  const winning = results.findIndex(result => result.status === 'opened');
  await tabs[1].reload();
  const restored = await tabs[1].evaluate(async scope => {
    const { createIndexedRecoveryStore } = await import('/platform/indexed-recovery.js');
    const { createReturnReinspectionStorage } = await import('/features/returns/reinspection-storage.js');
    const work = createIndexedRecoveryStore();
    const reinspection = createReturnReinspectionStorage(work);
    const checkpoint = await work.read('v2:returns');
    const oldWriter = await new Promise((resolve, reject) => {
      const req = indexedDB.open('beam-work-recovery', 1);
      req.onerror = () => resolve(req.error?.name);
      req.onsuccess = () => { req.result.close(); reject(Error('Opened old version')); };
    });
    const genericWrite = await work.write({ key: checkpoint.key, revision: 'other-basic-writer', text: 'replacement' }, checkpoint.revision);
    const genericDiscard = await work.discard(checkpoint.key, checkpoint.revision);
    return { row: await reinspection.read(scope), checkpoint, oldWriter, genericWrite, genericDiscard };
  }, original.scope);
  expect(restored.row.lineage.draft.id).toBe('attempt-' + winning);
  expect(restored.row.lineage.draft.events).toEqual(original.snapshot.events);
  expect(restored.row.lineage.history[0]).toEqual(original.snapshot);
  expect(restored.checkpoint.revision).toBe('next-' + winning);
  expect(restored.oldWriter).toBe('VersionError');
  expect(restored.genericWrite).toBe(false);
  expect(restored.genericDiscard).toBe(false);
  const second = await tabs[1].evaluate(async ({ scope, winning }) => {
    const { createIndexedRecoveryStore } = await import('/platform/indexed-recovery.js');
    const { createReturnReinspectionStorage } = await import('/features/returns/reinspection-storage.js');
    const work = createIndexedRecoveryStore();
    const reinspection = createReturnReinspectionStorage(work);
    const entry = await reinspection.read(scope);
    const expected = { scope, revision: entry.lineage.revision, predecessor: 'origin', attempt: 'attempt-' + winning };
    const events = [{ ...entry.lineage.draft.events[0], qty: 11 }];
    const published = await work.read('v2:returns');
    const unpublished = { ...published, revision: 'bad' };
    const changed = JSON.parse(published.text);
    changed.envelope.work.scans = events;
    unpublished.text = JSON.stringify(changed);
    const rejected = await reinspection.save({
      scope, expected, events, checkpointOwnerRevision: 'next-' + winning,
      checkpoint: unpublished,
    });
    const saved = await reinspection.save({
      scope, expected, events, checkpointOwnerRevision: 'next-' + winning,
      checkpoint: { key: 'v2:returns', revision: 'edited', text: published.text },
    });
    const completion = { ...entry.lineage.history[0].completion, at: '2026-12-13T10:10:00.000Z',
      signature: 'v2:sha256-chunks:' + JSON.stringify([scope.reference, scope.batch, scope.receipt, events, []]) };
    changed.envelope.work.confirmations = [completion];
    const finishRequest = {
      scope, completion, expected: { ...expected, revision: saved.lineage.revision },
      checkpointOwnerRevision: 'edited',
      checkpoint: { key: 'v2:returns', revision: 'finished', text: JSON.stringify(changed) },
    };
    const stale = await reinspection.finish({ ...finishRequest, expected });
    const finished = await reinspection.finish(finishRequest);
    const duplicate = await reinspection.finish(finishRequest);
    return { rejected, stale, finished, duplicate, checkpoint: await work.read('v2:returns') };
  }, { scope: original.scope, winning });
  expect(second.rejected.status).toBe('invalid-effective-checkpoint');
  expect(second.stale.status).toBe('stale');
  expect(second.finished.status).toBe('finished');
  expect(second.finished.lineage.history.map(attempt => attempt.events[0].qty)).toEqual([10, 11]);
  expect(second.finished.lineage.history[0]).toEqual(original.snapshot);
  expect(second.finished.lineage.draft).toBeNull();
  expect(second.duplicate.status).toBe('stale-checkpoint');
  expect(second.checkpoint.revision).toBe('finished');

});

test('organization recovery fences old writers and imports only the selected checkpoint once',async({page})=>{
  await page.goto('./platform/indexed-recovery.js');
  const result=await page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import('./indexed-recovery.js');
    const {connectedRecoveryStore}=await import('../features/returns/connected-completion.js');
    const legacy='beam-work-recovery',delivery='beam-inspection-completions';
    const open=(name,version)=>new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,version);
      request.onupgradeneeded=()=>request.result.createObjectStore('drafts',{keyPath:'key'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const workspace='assigned-worker',key=JSON.stringify(['returns-recovery',workspace]);
    const original={key,revision:'prior',text:'unchanged historic bytes'};
    const old=await open(legacy,2),queue=await open(delivery,3);
    await new Promise((resolve,reject)=>{
      const tx=old.transaction('drafts','readwrite');
      tx.objectStore('drafts').add(original);
      tx.objectStore('drafts').add({...original,key:'v2:returns'});
      tx.oncomplete=resolve;
      tx.onabort=reject;
    });
    old.onversionchange=()=>old.close();
    queue.onversionchange=()=>queue.close();
    const previous=createIndexedRecoveryStore();
    const first=connectedRecoveryStore(previous,workspace);
    const second=connectedRecoveryStore(previous,workspace);
    const copies=await Promise.all([first.read(key),second.read(key)]);
    const refused=await Promise.all([[legacy,2],[delivery,3]].map(([name,version])=>
      open(name,version).then(()=>false,error=>error.name==='VersionError')));
    const discarded=await first.discard(key,'prior');
    // Simulate an interrupted source cleanup after the import decision.
    await previous.write(original,null);
    const after=await connectedRecoveryStore(previous,workspace).read(key);
    return {copies,refused,discarded,after,local:await previous.read('v2:returns'),old:await previous.read(key)};
  });
  expect(result.copies.map(row=>row.text)).toEqual(Array(2).fill('unchanged historic bytes'));
  expect(result.refused).toEqual([true,true]);
  expect(result.discarded).toBe(true);
  expect(result.after).toBeNull();
  expect(result.old).toBeNull();
  expect(result.local.revision).toBe('prior');
});
