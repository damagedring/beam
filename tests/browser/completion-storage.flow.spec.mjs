import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { clickReceiptAction, chooseInventoryScope, enterScan, loadCartons, test } from './beam-fixture.mjs';

test('a deferred carton commit atomically keeps delivery under the original consent', async ({ beam: page }) => {
  const evidence=await page.evaluate(async()=>{
    const module=path=>import(new URL(path,document.baseURI));
    const {createInspectionCompletionStore}=await module('platform/inspection-completions.js');
    const {createCompletionDeliveryCoordinator}=await module('app/completion-delivery.js');
    const {createCartonCompletionController}=await module('features/cartons/completion-controller.js');
    const {createInventoryCheckpoints}=await module('features/cartons/inventory-checkpoints.js');
    const original={provider:'onedrive',destination:'personal-a/folder',generation:'consent-a'};
    const newer={provider:'organization',destination:'organization-b/assignment/actor',generation:'consent-b'};
    const reconnected={...original,generation:'reconnected'};
    let org=false,visible=true,savedScope,taskEntered,releaseCommit;
    const entered=new Promise(resolve=>{taskEntered=resolve;});
    const released=new Promise(resolve=>{releaseCommit=resolve;});
    const flushed=[];
    const coordinator=createCompletionDeliveryCoordinator({connections:()=>({
      drive:{authority:()=>null},oneDrive:{authority:()=>original,flush:()=>flushed.push('A')},
      organization:{inOrganization:()=>org,authority:()=>newer,flush:()=>flushed.push('B')},
    }),localWarning:()=>flushed.push('warning')});
    const actual=createInspectionCompletionStore();
    const completions={...actual,async commit(scope,record,progress,entries){
      savedScope=scope;taskEntered();await released;
      return actual.commit(scope,record,progress,entries);
    }};
    const source={};
    const selection={source,mode:'inventory',group:{id:'LOCATION-A'},box:null,clearGeneration:0};
    const events=[{id:'scan-a',value:'00123',at:Date.now(),unit:'each'}];
    const controller=createCartonCompletionController({completions,workspaceId:'workspace-a',delivery:coordinator.cartons,
      inventoryDrafts:createInventoryCheckpoints(completions,()=>{}),
      referenceIdentity:{reference:async()=>({referenceId:'reference-a',workbookId:'workbook-a'}),legacyScopes:async()=>[]},
      work:{completionSnapshot:()=>events,scopeProgress:()=>({covered:1,excess:0,unverified:0}),reference:()=>source,
        matchesCompletion:()=>true,locked:()=>false,canScan:()=>true,latest:()=>events[0],finish(){}},
      matchesSelection:()=>visible,onSummaries(){},onRead(){},onRun(){},onChange(){},warn:text=>flushed.push(text),l:(ko,en)=>en,
    });
    await controller.verify(selection);
    const saving=controller.finish(selection,false);
    await entered;
    const preCommit=await coordinator.store.next(original);
    org=true;visible=false;controller.invalidate();
    releaseCommit();await saving;
    const pending=await coordinator.store.next(original),local=await actual.readHistorical(savedScope);
    return {preCommit,localRevision:local?.revision,owner:pending?.owner,log:JSON.parse(pending.text),flushed,
      wrongOrganization:await coordinator.store.next(newer,true),revokedGeneration:await coordinator.store.next(reconnected),
      manualSameScope:(await coordinator.store.next(reconnected,true))?.key===pending.key};
  });
  expect(evidence).toMatchObject({preCommit:null,flushed:[],wrongOrganization:null,revokedGeneration:null,manualSameScope:true,
    owner:{workspaceId:'workspace-a',workflow:'inventory',revision:evidence.localRevision},
    log:{order:'LOCATION-A',scans:[{code:'00123',quantity:1}]} });
});

test('Returns journal and 21 pending organization receipts survive reload with precise retry scope', async ({ beam: page }) => {
  const original={provider:'organization',destination:'org-a/assignment-a/actor-a',generation:'original'};
  const current={...original,generation:'new-consent'};
  const location={workspaceId:'a',runId:'run-a',receipt:'receipt-a'};
  const started=await page.evaluate(async({original,location})=>{
    const {createCompletionDeliveryStore,completionDelivery}=await import(new URL('platform/completion-deliveries.js',document.baseURI));
    const store=createCompletionDeliveryStore();
    const at=new Date().toISOString();
    const owner={workspaceId:location.workspaceId,runId:location.runId,workflow:'return'};
    const record={receipt:location.receipt,batch:location.runId,at,outcome:'matched',signature:'confirmed-events'};
    const entries=Array.from({length:21},(_,i)=>completionDelivery(original,
      {...owner,revision:'10000000-1111-2222-3333-'+String(i).padStart(12,'0')},at,
      JSON.stringify({workflow:'return',at,outcome:'matched',scanCount:i+1})));
    const saved=await store.saveReturn(location,record,entries);
    const replay=await store.saveReturn(location,{...record,at:new Date(Date.now()+1000).toISOString()},entries);
    return {saved,replay,first:entries[0].owner.revision};
  },{original,location});
  expect(started.replay).toEqual(started.saved);
  await page.reload();
  const observed=await page.evaluate(async({current,location})=>{
    const {createCompletionDeliveryStore}=await import(new URL('platform/completion-deliveries.js',document.baseURI));
    const store=createCompletionDeliveryStore();
    const recovered=await store.recoverReturn(location,()=>'confirmed-events');
    const differentEvidence=await store.recoverReturn(location,()=>'changed-events');
    const auto=await store.next(current),unrelated=await store.next({...current,destination:'org-a/assignment-b/actor-a'},true);
    const revisions=[];
    let entry;
    while((entry=await store.next(current,true))){
      revisions.push(entry.owner.revision);
      await store.acknowledge(entry);
      await store.acknowledge(entry);
    }
    return {recovered,differentEvidence,auto,unrelated,revisions};
  },{current,location});
  expect(observed).toMatchObject({recovered:{receipt:location.receipt,signature:'confirmed-events',at:started.saved.at},
    differentEvidence:null,auto:null,unrelated:null});
  expect(observed.revisions).toHaveLength(21);
  expect(observed.revisions[0]).toBe(started.first);
  expect(new Set(observed.revisions).size).toBe(21);
});

test('a full delivery queue applies backpressure and cannot evict an admitted receipt',async({beam:page})=>{
  const result=await page.evaluate(async()=>{
    const {createCompletionDeliveryStore,completionDelivery}=await import(new URL('platform/completion-deliveries.js',document.baseURI));
    const store=createCompletionDeliveryStore();
    const route={provider:'google',destination:'fictional-destination',generation:'consent'};
    const location={workspaceId:'a',runId:'run-a',receipt:'receipt-a'};
    const at=new Date().toISOString();
    const record={receipt:location.receipt,batch:location.runId,at,outcome:'matched',signature:'first'};
    const entry=i=>completionDelivery(route,{workspaceId:'a',runId:'run-a',workflow:'return',
      revision:'10000000-1111-2222-3333-'+String(i).padStart(12,'0')},at,'{}');
    const admitted=await store.saveReturn(location,record,Array.from({length:150},(_,i)=>entry(i)));
    const rejected=await store.saveReturn(location,{...record,signature:'next'},[entry(150)]);
    const first=await store.next(route);
    return {admitted:admitted.enrolled,rejected:rejected.enrolled,oldest:first?.owner.revision,
      keptLocal:(await store.recoverReturn(location,()=>'next'))?.signature};
  });
  expect(result).toEqual({admitted:true,rejected:false,oldest:'10000000-1111-2222-3333-000000000000',keptLocal:'next'});
});

test('legacy migration, saved summaries, and clear share one IndexedDB transaction boundary', async ({ beam: page }) => {
  const evidence = await page.evaluate(async () => {
    const module = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await module('platform/indexed-recovery.js');
    const { createInspectionCompletionStore, completionRetentionMs } = await module('platform/inspection-completions.js');
    const { defaultInspectionWorkspace, savedInventoryMethod } = await module('platform/inspection-completion-record.js');
    const dbName = 'completion-test-' + crypto.randomUUID();
    const raw = createIndexedRecoveryStore(undefined, dbName);
    const otherRaw = createIndexedRecoveryStore(undefined, dbName);
    const initial = Date.parse('2026-11-10T05:00:00Z');
    const completedAt = new Date(initial).toISOString();
    let now = initial, abortMigration = false;
    const opts = { now: () => now };
    const first = createInspectionCompletionStore({ ...opts, store: {
      ...raw,
      transact(mode, run) {
        return raw.transact(mode, (records, finish) => run(records, result => {
          if (abortMigration) records.transaction.abort();
          else finish(result);
        }));
      },
    } });
    const second = createInspectionCompletionStore({ ...opts, store: otherRaw });
    const reference = { workspaceId: defaultInspectionWorkspace, workflow: 'inventory', referenceId: 'reference', workbookId: 'workbook' };
    const [run, matching] = await Promise.all([first.resume(reference), second.resume(reference)]);
    const scope = { ...run, groupId: 'LOCATION', box: null };
    const otherScope = { ...scope, box: 'CARTON' };
    const legacyKey = JSON.stringify(['v1','inventory','workbook','LOCATION',null,'0'.repeat(64)]);
    const legacy = { key: legacyKey, revision: 'v1', status: 'complete', completedAt, outcome: 'matched',
      events: [{ value: '00123', at: initial }, { value: '00123', at: initial }] };
    const candidates = [{ key: legacyKey, box: null, referenceId: reference.referenceId, eventPrefix: 'legacy:scope' }];
    const progress = { covered: 0, excess: 0, unverified: 0 };
    const project = () => progress;
    const newCompletion = { id: 'completion:synthetic-event', revision: 'synthetic-result', completedAt, outcome: 'matched',
      events: [{ id: 'synthetic-event', value: '00123', at: initial, unit: 'each' }] };

    await raw.write(legacy, null);
    abortMigration = true;
    let interrupted = false;
    try { await first.inspect(scope, candidates, project); }
    catch { interrupted = true; }
    abortMigration = false;
    const beforeRetry = { summaries: await first.summaries(run), source: await raw.read(legacyKey) };
    const migrations = await Promise.all([first.inspect(scope, candidates, project), second.inspect(scope, candidates, project)]);
    const opposite = await second.commit(otherScope, newCompletion, progress);
    const next = await second.startNewRun(run);
    const nextScope = { ...next, groupId: scope.groupId, box: scope.box };
    const otherWorkspace = await first.resume({ ...reference, workspaceId: 'isolated-test-workspace' });
    const otherWorkspaceScope = { ...otherWorkspace, groupId: scope.groupId, box: scope.box };
    const originalSummaries = await first.summaries(run);
    const originalRecord = await first.readHistorical(scope);
    const newRead = await first.inspect(nextScope, candidates, project);
    const isolatedRead = await first.inspect(otherWorkspaceScope);
    const mustConflict = await first.commit(scope, newCompletion, progress);
    const isolatedSave = await first.commit(otherWorkspaceScope, newCompletion, progress);
    const isolatedSummaries = await first.summaries(otherWorkspace);
    now = initial + completionRetentionMs - 1;
    const beforeExpiration = await first.summaries(run);
    now++;
    const atExpiration = await first.summaries(run);

    now = initial;
    await second.clear();
    const waiting = await first.resume(reference);
    const waitingScope = { ...waiting, groupId: scope.groupId, box: scope.box };
    await raw.write(legacy, null);
    const pendingKeys = await first.legacyKeys(waitingScope);
    const pendingSource = await raw.read(legacyKey);
    const lateCandidates = candidates.filter(candidate => pendingKeys.includes(candidate.key));
    await second.clear();
    const delayed = await first.inspect(waitingScope, lateCandidates, project);
    const restarted = await second.resume(reference);
    const restartedScope = { ...restarted, groupId: scope.groupId, box: scope.box };
    const noResurrection = await first.inspect(restartedScope, lateCandidates, project);
    const newMethod = await first.commit({ ...restartedScope, box: 'CARTON' }, newCompletion, progress);
    return {
      sameRun: JSON.stringify(run) === JSON.stringify(matching),
      interruption: interrupted && beforeRetry.summaries.length === 0 && beforeRetry.source?.key === legacyKey,
      sameMigration: JSON.stringify(migrations[0]) === JSON.stringify(migrations[1]),
      oldTimestamp: migrations[0].record?.completedAt,
      legacyEvents: migrations[0].record?.events,
      opposite, distinctRun: next.runId !== run.runId, newRunSummaryCount: newRead.summaries.length,
      nextResumed: (await first.resume(reference)).runId === restarted.runId,
      originalSummaryCount: originalSummaries.length, originalRecordId: originalRecord?.id,
      isolated: isolatedRead.summaries.length === 0 && isolatedSave === 'saved' && isolatedSummaries.length === 1,
      mustConflict, beforeExpiration: beforeExpiration.length, atExpiration: atExpiration.length,
      sourceWasRead: pendingSource?.key === legacyKey, delayed, noResurrection,
      newMethod, retainedMethod: savedInventoryMethod(await first.summaries(restarted)),
    };
  });
  expect(evidence).toMatchObject({
    sameRun: true, interruption: true, sameMigration: true,
    oldTimestamp: '2026-11-10T05:00:00.000Z',
    legacyEvents: [{ id: 'legacy:scope:0', value: '00123', unit: 'each' }, { id: 'legacy:scope:1', value: '00123', unit: 'each' }],
    opposite: 'method-conflict', distinctRun: true, newRunSummaryCount: 0, nextResumed: true,
    originalSummaryCount: 1, originalRecordId: 'legacy:scope', isolated: true, mustConflict: 'stale', beforeExpiration: 1, atExpiration: 0,
    sourceWasRead: true, delayed: { record: null, summaries: [], issue: 'stale' },
    noResurrection: { record: null, summaries: [], issue: null },
    newMethod: 'saved', retainedMethod: 'box',
  });
});


test('overlapping legacy Location methods are preserved and opened read-only', async ({ beam: page }) => {
  const workbook = await readFile(new URL('../fixtures/cartons.xlsx', import.meta.url));
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const value = '0001234567890', at = Date.parse('2026-04-19T00:00:00Z');
  const entries = [[null, 5], ['BOX-1', 3]].map(([box, qty]) => ({
    key: JSON.stringify(['v1', 'inventory', sha(workbook), 'LOC-1', box, sha(JSON.stringify([[JSON.stringify(['SKU-1', value]), qty]]))]),
    revision: 'v1', status: 'complete', outcome: 'matched', completedAt: new Date(at).toISOString(),
    events: Array.from({ length: qty }, () => ({ value, at })),
  }));
  await page.evaluate(async legacy => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    const store = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    for (const entry of legacy) await store.write(entry, null);
  }, entries);
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  await expect(page.locator('#cartonFeedback')).toContainText('읽기 전용');
  await expect(page.locator('#cartonScan')).toBeDisabled();
  await expect(page.locator('#cartonCount')).toContainText('0 / 3');
  await chooseInventoryScope(page, 'LOC-1');
  await expect(page.locator('#cartonFeedback')).toContainText('충돌');
  await expect(page.locator('#cartonCount')).toContainText('0 / 5');
  const preserved = await page.evaluate(async keys => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    const store = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    return Promise.all(keys.map(async key => (await store.read(key))?.events.length));
  }, entries.map(entry => entry.key));
  expect(preserved).toEqual([5, 3]);
});

test('a rejected Finish keeps its scans and can be retried without a duplicate result', async ({ beam: page }) => {
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  const scan = page.locator('#cartonScan');
  for (let i = 0; i < 3; i++) await enterScan(scan, '0001234567890');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, ...options) {
      const request = put.call(this, value, ...options);
      if (this.transaction.db.name === 'beam-inspection-completions' && value.status === 'complete') {
        IDBObjectStore.prototype.put = put;
        queueMicrotask(() => this.transaction.abort());
      }
      return request;
    };
  });
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toContainText('저장하지 못했어요');
  await expect(page.locator('#cartonCount')).toContainText('3 / 3');
  await expect(scan).toBeEnabled();
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect(scan).toBeDisabled();
  await page.reload();
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  await expect(page.locator('#cartonCount')).toContainText('3 / 3');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
});


test('starting a new run keeps an unvisited legacy scope readable until expiration or clear', async ({ beam: page }) => {
  const actual = await page.evaluate(async () => {
    const module = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await module('platform/indexed-recovery.js');
    const { createInspectionCompletionStore, completionRetentionMs } = await module('platform/inspection-completions.js');
    const { defaultInspectionWorkspace } = await module('platform/inspection-completion-record.js');
    const { createCartonReferenceIdentity } = await module('features/cartons/reference.js');
    const { createCartonIndex } = await module('domain/carton-verification.js');

    let now = Date.parse('2026-04-19T01:00:00Z');
    const completedAt = new Date(now).toISOString(), at = now - 5000;
    const source = { index: createCartonIndex([
      { group: 'ORDER', box: 'BOX', barcode: 'ITEM', sku: 'SKU', name: 'Example', qty: 12, verification: { unit: 'case', caseBarcode: 'CASE', unitsPerCase: 6 } },
    ]) };
    const raw = createIndexedRecoveryStore(undefined, 'completion-history-test-' + crypto.randomUUID());
    const repo = createInspectionCompletionStore({ store: raw, now: () => now });
    const identity = createCartonReferenceIdentity();
    identity.associate(source, new File(['Synthetic reference bytes'], 'example.xlsx'));
    const reference = { workspaceId: defaultInspectionWorkspace, workflow: 'outbound', ...await identity.reference(source) };
    const group = source.index.groups.get('ORDER');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([[JSON.stringify(['SKU', 'ITEM']), 12, 'CASE', 6]])));
    const manifest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const key = JSON.stringify(['v1', 'outbound', reference.workbookId, group.id, 'BOX', manifest]);
    const record = { key, revision: 'v1', status: 'complete', completedAt, outcome: 'matched',
      events: [{ value: 'CASE', unit: 'case', at }, { value: 'CASE', unit: 'case', at }] };
    await raw.write(record, null);

    const old = await repo.resume(reference);
    const scope = { ...old, groupId: group.id, box: 'BOX' };
    const next = await repo.startNewRun(old);
    const current = { ...next, groupId: scope.groupId, box: scope.box };
    const unrelated = await repo.resume({ ...reference, workspaceId: 'other-test-workspace' });
    const isolated = { ...unrelated, groupId: scope.groupId, box: scope.box };

    const candidates = await identity.legacyScopes(scope, group, await repo.legacyKeys(scope));
    const keys = () => raw.transact('readonly', (records, finish) => {
      const request = records.getAllKeys();
      request.onsuccess = () => finish(request.result);
    });
    const keysBefore = await keys();
    const saved = await repo.readHistorical(scope, candidates);
    const wrongRevision = await repo.readHistorical(scope, candidates.map(candidate => ({ ...candidate, referenceId: 'another-interpretation' })));
    const isolatedHistory = await repo.readHistorical(isolated, candidates);
    const currentInspection = await repo.inspect(current, candidates, () => ({ covered: 12, excess: 0, unverified: 0 }));
    const historicalSummaries = await repo.summaries(old);
    const sourceAfter = await raw.read(key);
    const keysAfter = await keys();

    now = Date.parse(completedAt) + completionRetentionMs;
    const expired = await repo.readHistorical(scope, candidates);
    now = Date.parse(completedAt);
    await repo.clear();
    const cleared = await repo.readHistorical(scope, candidates);
    const recreated = await repo.resume(reference);
    await raw.write(record, null);
    const oldGeneration = await repo.readHistorical(scope, candidates);
    return {
      sameBytes: JSON.stringify(record) === JSON.stringify(sourceAfter),
      noWrites: JSON.stringify(keysBefore) === JSON.stringify(keysAfter),
      differentRun: old.runId !== next.runId,
      differentGeneration: recreated.generation !== old.generation,
      historical: { completedAt: saved?.completedAt, events: saved?.events, distinctIds: saved?.events[0].id !== saved?.events[1].id },
      currentInspection, isolatedHistory, historicalSummaries, wrongRevision, expired, cleared, oldGeneration,
    };
  });
  expect(actual).toMatchObject({
    sameBytes: true, noWrites: true, differentRun: true, differentGeneration: true,
    historical: {
      completedAt: '2026-04-19T01:00:00.000Z', distinctIds: true,
      events: [{ value: 'CASE', unit: 'case', at: Date.parse('2026-04-19T00:59:55Z') },
        { value: 'CASE', unit: 'case', at: Date.parse('2026-04-19T00:59:55Z') }],
    },
    currentInspection: { record: null, summaries: [], issue: null },
    isolatedHistory: null, historicalSummaries: [], wrongRevision: null, expired: null, cleared: null, oldGeneration: null,
  });
});

test('durable carton detail exceeds two resident windows, reloads exact FULL scans and protects Clear',async({beam:page})=>{
 const observations=await page.evaluate(async()=>{
  const load=path=>import(new URL(path,document.baseURI));
  const {createCartonCompletionController}=await load('features/cartons/completion-controller.js');
  const {createCartonWork}=await load('features/cartons/model.js');
  const {createCartonIndex}=await load('domain/carton-verification.js');
  const {createInspectionCompletionStore}=await load('platform/inspection-completions.js');
  const {createIndexedRecoveryStore}=await load('platform/indexed-recovery.js');
  const raw=createIndexedRecoveryStore(undefined,'carton-cache-test-'+crypto.randomUUID());
  const storage=createInspectionCompletionStore({store:raw});
  const box='CARTON';
  const work=createCartonWork();
  const index=createCartonIndex(Array.from({length:50},(_,i)=>({group:'ORDER-'+i,box,external:'REF-'+i,
   barcode:'00123',sku:'SKU',name:'Fictional product',qty:6})));
  work.connect('outbound','test.xlsx',index);
  const source=work.reference('outbound');
  const reference={workspaceId:'test-cache-workspace',workflow:'outbound',referenceId:'reference',workbookId:'workbook'};
  let selection,failHistory=false;
  const controller=createCartonCompletionController({
   completions:{...storage,readHistorical:scope=>failHistory?Promise.resolve(null):storage.readHistorical(scope)},
   workspaceId:reference.workspaceId,work,
   referenceIdentity:{reference:async()=>reference,legacyScopes:async()=>[]},
   drafts:{lockFinish:(_group,_box,_id,run)=>run(),flush:async()=>{},finishCheckpoints:()=>[],finishCommitted(){},workId:group=>'cache-fixture:'+group.id},
   matchesSelection:s=>s===selection,onSummaries(){},onRead(){},onRun(){},onChange(){},warn(){},l:(ko,en)=>en,
  });
  function select(id){
   controller.invalidate();
   selection={mode:'outbound',group:index.groups.get('ORDER-'+id),box,source,clearGeneration:controller.generation()};
   return controller.verify(selection);
  }
  let originalId;
  for(let i=0;i<50;i++){
   await select(i);
   const {mode,group}=selection;
   if(work.scan(mode,group,box,'00123',Date.now(),'case',6)!=='accepted')throw Error('FULL input refused');
   if(i===0)originalId=work.latest(mode,group,box).id;
   await controller.finish(selection,false,work.rows(mode,group,box));
  }
  const first=index.groups.get('ORDER-0');
  const lockedBefore=work.locked('outbound',first,box);
  const retired=work.latest('outbound',first,box)===undefined;
  failHistory=true;
  await select(0);
  const failed=controller.issue();
  let refusedClear=false;
  try{await controller.clear();}catch{refusedClear=true;}
  const survived=(await storage.summaries(controller.run(source))).length;
  failHistory=false;
  await select(0);
  const restored=work.latest('outbound',first,box);
  const print=work.printScans('outbound',first,box);
  await controller.clear();
  return {lockedBefore,retired,failed,refusedClear,survived,restoredId:restored.id,same:restored.id===originalId,
   qty:restored.qty,unit:restored.unit,print:print[0].qty,lockedAfter:work.locked('outbound',first,box),
   otherRestored:work.latest('outbound',index.groups.get('ORDER-1'),box).qty,
   remaining:(await storage.summaries(await storage.resume(reference))).length};
 });
 expect(observations).toMatchObject({lockedBefore:true,retired:true,failed:'detail-unavailable',refusedClear:true,survived:50,
  same:true,qty:6,unit:'case',print:6,lockedAfter:true,otherRestored:6,remaining:0});
});

test('a background Finish and failed Clear preserve the oversized active record and its deferred Print',async({beam:page})=>{
 const actual=await page.evaluate(async()=>{
  const load=path=>import(new URL(path,document.baseURI));
  const [
   {createCartonCompletionController}, {createCartonWork}, {createCartonIndex}, {createInspectionCompletionStore},
   {createIndexedRecoveryStore}, {createPrintSession}, {renderInspectionReport}
  ]=await Promise.all(['features/cartons/completion-controller.js','features/cartons/model.js','domain/carton-verification.js','platform/inspection-completions.js',
     'platform/indexed-recovery.js','platform/print.js','components/print/inspection-report.js'].map(load));
  const defer=()=>{let release;const wait=new Promise(resolve=>{release=resolve;});return {wait,release};};
  const raw=createIndexedRecoveryStore(undefined,'synthetic-pin-export-'+crypto.randomUUID());
  const completions=createInspectionCompletionStore({store:raw});
  const started=defer(),thenCommit=defer(),fonts=defer();
  const amount=2400,mode='outbound',box='BOX';
  const workbook = [
    {group:'A',external:'REF-A',box,barcode:'00123',sku:'SKU-A',name:'Fictional ref product A',qty:amount},
    {group:'B',external:'REF-B',box,barcode:'00124',sku:'SKU-B',name:'Fictional ref product B',qty:1},
    {group:'C',external:'REF-C',box,barcode:'00125',sku:'SKU-C',name:'Fictional ref product C',qty:2},
  ];
  const index=createCartonIndex(workbook),work=createCartonWork();
  work.connect(mode,'synthetic.xlsx',index);
  const source=work.reference(mode),groups=index.groups;
  const ref={workspaceId:'synthetic-carto-pin-export',workflow:mode,referenceId:'reference',workbookId:'workbook'};
  let active,holdHistorical=false;
  const warnings=[];
  const controller=createCartonCompletionController({
   completions:{...completions,readHistorical:scope=>holdHistorical&&scope.groupId==='B'?Promise.resolve(null):completions.readHistorical(scope),async commit(scope,...args){
    if(scope.groupId==='B'){started.release();await thenCommit.wait;}
    return completions.commit(scope,...args);
   }},
   workspaceId:ref.workspaceId,work,
   referenceIdentity:{reference:async()=>ref,legacyScopes:async()=>[]},
   drafts:{lockFinish:(_group,_box,_id,run)=>run(),flush:async()=>{},finishCheckpoints:()=>[],finishCommitted(){},workId:group=>'cache-fixture:'+group.id},
   matchesSelection:s=>s===active,onSummaries(){},onRead(){},onRun(){},onChange(){},warn:v=>warnings.push(v),l:(ko,en)=>en,
  });
  async function select(id){
   controller.invalidate();active={mode,group:groups.get(id),box,source,clearGeneration:controller.generation()};
   await controller.verify(active);
   return active;
  }
  const scan=(s,code)=>work.scan(mode,s.group,box,code,Date.now(),'each');
  const finish=s=>controller.finish(s,false,work.rows(mode,s.group,box));
  const c=await select('C');
  if(scan(c,'00125')!=='accepted')throw Error('unfinished only-copy scan refused');
  const cId=work.latest(mode,c.group,box).id;
  const a=await select('A');
  for(let i=0;i<amount;i++)if(scan(a,'00123')!=='accepted')throw Error('synthetic active A scan refused '+i);
  await finish(a);
  const aId=work.latest(mode,a.group,box)?.id,bytes=work.completionDetailBytes(mode,a.group,box);
  if(!aId||bytes<=2*1024*1024||!work.locked(mode,a.group,box))throw Error('test did not create durable all-pinned byte pressure');
  const b=await select('B');
  if(scan(b,'00124')!=='accepted')throw Error('synthetic B scan refused');
  const bId=work.latest(mode,b.group,box).id;
  const finishingB=finish(b);
  await Promise.race([started.wait,new Promise((_,reject)=>setTimeout(()=>reject(Error('B did not reach deferred commit: '+warnings.join(' / '))),8000))]);
  const reloaded=await select('A');
  const before={id:work.latest(mode,reloaded.group,box)?.id,evicted:controller.detailEvicted(reloaded),qty:work.printScans(mode,reloaded.group,box).reduce((n,e)=>n+e.qty,0)};
  let printCall=null;
  const paper=document.createElement('article');
  const shellDoc={fonts:{ready:fonts.wait},get title(){return document.title;},set title(v){document.title=v;}};
  const printer=new EventTarget();
  printer.print=()=>{printCall={text:paper.textContent,stable:paper.innerHTML===expectedMarkup};};
  const print=createPrintSession({browser:printer,document:shellDoc,root:paper,nativeTarget:()=>({paper:'',markup:''})});
  const report=renderInspectionReport({mode,orderId:'A',externalId:'REF-A',party:'Demo store',partyLabel:'Destination Store',work:'Carton: BOX',
     scans:work.printScans(mode,reloaded.group,box), rows:work.rows(mode,reloaded.group,box).map(r=>({...r,status:'matched'}))});
  print.open(report,{title:'Synthetic report A',stillCurrent:()=>active===reloaded&&!controller.detailEvicted(reloaded)});
  const expectedMarkup=paper.innerHTML;
  const printWasDeferred=print.busy()&&printCall===null;
  let clearBlocked=false;
  try{await controller.clear();}catch{clearBlocked=true;}
  thenCommit.release();
  await finishingB;
  fonts.release();
  await new Promise(resolve=>setTimeout(resolve,0));
  const after={id:work.latest(mode,reloaded.group,box)?.id,evicted:controller.detailEvicted(reloaded),qty:work.printScans(mode,reloaded.group,box).reduce((n,e)=>n+e.qty,0)};
  const scopeB={...controller.run(source),groupId:'B',box};
  holdHistorical=true;
  let refusedClear=false;
  try{await controller.clear();}catch{refusedClear=true;}
  const keptAfterFailedClear=work.latest(mode,reloaded.group,box)?.id===aId&&!controller.detailEvicted(reloaded);
  const originalBCopy=await completions.readHistorical(scopeB);
  return {amount,bytes,aId,bId,before,after,printWasDeferred,clearBlocked,refusedClear,keptAfterFailedClear,print:printCall&&{stable:printCall.stable,
    rightRef:printCall.text.includes('REF-A')&&!printCall.text.includes('REF-B'),qty:printCall.text.includes(amount+' / '+amount)},
    unfinishedSafe:work.latest(mode,c.group,box)?.id===cId&&!work.locked(mode,c.group,box),bPersisted:originalBCopy?.events[0]?.id===bId,warnings};
 });
 expect(actual.bytes).toBeGreaterThan(2*1024*1024);
 expect(actual.before).toEqual({id:actual.aId,evicted:false,qty:actual.amount});
 expect(actual.after).toEqual(actual.before);
 expect(actual).toMatchObject({printWasDeferred:true,clearBlocked:true,refusedClear:true,keptAfterFailedClear:true,
  print:{stable:true,rightRef:true,qty:true},unfinishedSafe:true,bPersisted:true,warnings:[]});
});
