import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('intake final append and archive enrollment survive restart together', async ({beam:page})=>{
  const testData=await page.evaluate(()=>{
    const plan={receipt:'INTAKE-1',waybill:'TEST-1',expected:2,
      signature:JSON.stringify([['012345','SKU-A',2]])};
    const binding={provider:'archive-inbox',destination:'synthetic-inbox',generation:'consent-1'};
    return {plan,binding,database:'beam-intake-archive-'+crypto.randomUUID()};
  });
  const run=(step)=>page.evaluate(async ({plan,binding,database,step})=>{
    const load=path=>import(new URL(path,document.baseURI));
    const {createIndexedRecoveryStore}=await load('platform/indexed-recovery.js');
    const {createIntakeStore}=await load('features/returns/intake-store.js');
    const {createCompletionDeliveryStore}=await load('platform/completion-deliveries.js');
    const storage=createIndexedRecoveryStore(undefined,database);
    const archive={route:binding,current:()=>step!=='blocked'};
    plan.scannable=new Map([['012345',2]]);
    const intake=createIntakeStore({storage,workspaceId:'archive-intake:worker-test',archive});
    const deliveries=createCompletionDeliveryStore(storage), before=await intake.read('test-profile',plan);
    let result;
    if(step==='first'||step==='blocked'||step==='finish'){
      result=await intake.append('test-profile',plan,'012345',
        {expected:{runId:before?.runId??null,revision:before?.revision??0}});
    }
    const record=await intake.read('test-profile',plan), next=await deliveries.next(binding);
    return {before:before?.recorded,recorded:record?.recorded,status:result?.status,
      projection:next&&JSON.parse(next.text).record,delivery:next?.owner.revision,run:record?.runId};
  },{...testData,step});
  expect(await run('first')).toMatchObject({recorded:1,projection:null});
  await page.reload();
  expect(await run('blocked')).toMatchObject({before:1,recorded:1,status:'delivery-unavailable',projection:null});
  await page.reload();
  const finished=await run('finish');
  expect(finished).toMatchObject({before:1,recorded:2,status:'recorded',delivery:finished.run,
    projection:{revisionId:finished.run+':2',items:[['012345','SKU-A','','',2,2]]}});
  expect(finished.projection.events.map(event=>event[1])).toEqual([1,2]);
  await page.reload();
  expect(await run('observe')).toMatchObject({before:2,recorded:2,delivery:finished.delivery,projection:finished.projection});
});

test('an editable intake copy preserves events and cannot replace completed work',async({beam:page})=>{
  const result=await page.evaluate(async()=>{
    const load=path=>import(new URL(path,document.baseURI));
    const {createIndexedRecoveryStore}=await load('platform/indexed-recovery.js');
    const {createIntakeStore}=await load('features/returns/intake-store.js');
    const create=()=>createIntakeStore({storage:createIndexedRecoveryStore(undefined,'intake-copy-'+crypto.randomUUID())});
    const original=create(),clean=create(),profile='test-profile';
    const plan={receipt:'ASN-1',waybill:'TEST-COPY',expected:2,signature:JSON.stringify([['012345','SKU-A',2]]),
      scannable:new Map([['012345',2]])};
    await original.append(profile,plan,'012345');
    const {rows:[summary]}=await original.historyPage(profile);
    const copy=await original.editableCopy(profile,summary,()=>true);
    const restored=await clean.restoreCopy(profile,copy,()=>true);
    const before=await clean.read(profile,plan);
    const [input]=await clean.events(profile,before);
    await clean.append(profile,plan,'012345',{expected:{runId:before.runId,revision:before.revision}});
    const replaced=await clean.restoreCopy(profile,copy,()=>true);
    const after=await clean.read(profile,plan);
    return {restored,replaced,original:copy.events[0].id,restoredId:input.id,recorded:after.recorded};
  });
  expect(result).toEqual({restored:true,replaced:false,original:result.restoredId,restoredId:result.original,recorded:2});
});

test('legacy intake resumes without changing its original timestamps or run history', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const load = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await load('platform/indexed-recovery.js');
    const { createIntakeStore } = await load('features/returns/intake-store.js');
    const { intakeRetentionMs } = await load('features/returns/intake-model.js');
    const raw = createIndexedRecoveryStore(undefined, 'intake-legacy-test-' + crypto.randomUUID());
    const initial = '2026-04-01T01:02:03.000Z';
    let now = Date.parse('2026-04-20T01:02:03.000Z');
    const plan = { receipt: 'ASN-1', waybill: '001234', expected: 2,
      signature: JSON.stringify([['000123', 'SKU-A', 2]]),
      scannable: new Map([['000123', 2]]), packageCodes: new Set() };
    const shipmentKey = JSON.stringify(['shipment', 'profile', plan.waybill, plan.receipt]);
    const eventKey = JSON.stringify(['event', 'profile', plan.waybill, plan.receipt, '0000000000000001']);
    const legacy = { key: shipmentKey, signature: plan.signature, receipt: plan.receipt, waybill: plan.waybill,
      expected: 2, recorded: 1, counts: [['000123', 1]], startedAt: initial, at: initial, timezone: 'UTC' };
    const event = { key: eventKey, revision: initial, code: '000123', at: initial, timezone: 'UTC', sequence: 1 };
    await raw.transact('readwrite', (store, finish) => { store.put(legacy); store.put(event); finish(); });
    const repository = createIntakeStore({ storage: raw, now: () => new Date(now), newId: () => 'new-run' });
    const before = await repository.read('profile', plan);
    const oldEvents = await repository.events('profile', before);
    const saved = await repository.append('profile', plan, '000123');
    const after = await repository.read('profile', plan);
    const allEvents = await repository.events('profile', after);
    now = Date.parse(initial) + intakeRetentionMs;
    await repository.prune('profile');
    const retained = await repository.read('profile', plan);
    const retainedEvents = await repository.events('profile', retained);
    return { before, oldEvents, saved, after, allEvents, retainedEvents, oldEvent: await raw.read(eventKey) };
  });
  expect(result.before.startedAt).toBe('2026-04-01T01:02:03.000Z');
  expect(result.before.runId).toBe('legacy:2026-04-01T01:02:03.000Z');
  expect(result.oldEvents).toHaveLength(1);
  expect(result.saved.status).toBe('recorded');
  expect(result.after).toMatchObject({ schemaVersion: 1, revision: 2, recorded: 2,
    runId: result.before.runId, startedAt: result.before.startedAt });
  expect(result.allEvents.map(event => event.sequence)).toEqual([2, 1]);
  expect(result.allEvents[1].at).toBe(result.before.startedAt);
  expect(result.retainedEvents.map(event => event.sequence)).toEqual([2]);
  expect(result.oldEvent).toBeNull();
});

test('intake isolates workspaces, serializes concurrent scans, and preserves unknown formats', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const load = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await load('platform/indexed-recovery.js');
    const { createIntakeStore } = await load('features/returns/intake-store.js');
    const { intakeRetentionMs } = await load('features/returns/intake-model.js');
    const { intakeKey } = await load('features/returns/intake-record.js');
    const raw = createIndexedRecoveryStore(undefined, 'intake-isolation-test-' + crypto.randomUUID());
    const initial = Date.parse('2026-04-20T01:02:03.000Z');
    let now = initial;
    const plan = { receipt: 'ASN-2', waybill: '001235', expected: 2,
      signature: JSON.stringify([['000124', 'SKU-B', 2]]),
      scannable: new Map([['000124', 2]]), packageCodes: new Set() };
    const makeStore = workspaceId => createIntakeStore({ storage: raw, workspaceId,
      now: () => new Date(now), newId: () => 'run-' + workspaceId });
    const first = makeStore('workspace-a'), second = makeStore('workspace-b');
    const writes = await Promise.all([first.append('profile', plan, '000124'), first.append('profile', plan, '000124')]);
    await second.append('profile', plan, '000124');
    const firstSaved = await first.read('profile', plan), secondSaved = await second.read('profile', plan);
    const firstEvents = await first.events('profile', firstSaved), secondEvents = await second.events('profile', secondSaved);
    const futureKey = intakeKey('workspace-a', 'shipment', 'future-profile', plan.waybill, plan.receipt);
    const future = { key: futureKey, schemaVersion: 99, revision: 1, at: '2000-01-01T00:00:00.000Z' };
    await raw.write(future, null);
    let readRejected = false, writeRejected = false;
    try { await first.read('future-profile', plan); } catch { readRejected = true; }
    try { await first.append('future-profile', plan, '000124'); } catch { writeRejected = true; }
    now = initial + intakeRetentionMs;
    await first.prune('profile');
    return { writes: writes.map(item => item.record?.recorded), firstSaved, secondSaved,
      firstEvents: firstEvents.length, secondEvents: secondEvents.length, readRejected, writeRejected,
      future: await raw.read(futureKey), firstRaw: await raw.read(firstSaved.key), secondRaw: await raw.read(secondSaved.key) };
  });
  expect(result.writes.sort()).toEqual([1, 2]);
  expect(result.firstSaved.recorded).toBe(2);
  expect(result.secondSaved.recorded).toBe(1);
  expect(result.firstSaved.runId).not.toBe(result.secondSaved.runId);
  expect(result.firstEvents).toBe(2);
  expect(result.secondEvents).toBe(1);
  expect(result.readRejected).toBe(true);
  expect(result.writeRejected).toBe(true);
  expect(result.future.schemaVersion).toBe(99);
  expect(result.firstRaw).toBeNull();
  expect(result.secondRaw.recorded).toBe(1);
});

test('an older open tab and a new tab keep one readable intake history', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const load = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await load('platform/indexed-recovery.js');
    const { createIntakeStore } = await load('features/returns/intake-store.js');
    const { applyIntakeScan } = await load('features/returns/intake-model.js');
    const raw = createIndexedRecoveryStore(undefined, 'intake-mixed-version-' + crypto.randomUUID());
    const now = new Date('2026-04-20T01:02:03.000Z');
    const plan = { receipt: 'ASN-3', waybill: '001236', expected: 3,
      signature: JSON.stringify([['000125', 'SKU-C', 3]]),
      scannable: new Map([['000125', 3]]), packageCodes: new Set() };
    const repository = createIntakeStore({ storage: raw, now: () => now, newId: () => 'new-run-id' });
    const firstKey = JSON.stringify(['shipment','profile',plan.waybill,plan.receipt]);
    const firstEventKey = JSON.stringify(['event','profile',plan.waybill,plan.receipt,'0000000000000001']);
    // Seed an inspection written by the supported older tab. It cannot
    // acquire a new, action-backed receipt that uses the protected schema.
    const started = applyIntakeScan(null,plan,'000125',{at:now.toISOString(),timezone:'UTC'});
    const old = {schemaVersion:1,workspaceId:'43fb3e9a-d22f-4d47-a697-975c28a30ff4',profileId:'profile',runId:'old-v1-run'};
    await raw.transact('readwrite',(records,finish)=>{
      records.put({...started.record,...old,key:firstKey,kind:'shipment',revision:1});
      records.put({...started.event,...old,key:firstEventKey,kind:'event',revision:started.record.startedAt,recordRevision:1});
      finish();
    });
    const first = await repository.read('profile', plan);
    const oldDirectory = await repository.historyPage('profile');
    const firstEvent = await raw.read(firstEventKey);
    const oldTab = applyIntakeScan(first, plan, '000125', { at: now.toISOString(), timezone: 'UTC' });
    const secondEventKey = JSON.stringify(['event', 'profile', plan.waybill, plan.receipt, '0000000000000002']);
    await raw.transact('readwrite', (store, finish) => {
      store.put({ key: first.key, ...oldTab.record });
      store.put({ key: secondEventKey, revision: oldTab.record.startedAt, ...oldTab.event });
      finish();
    });
    const resumed = await repository.read('profile', plan);
    let detectedStale=false;
    try{await repository.historyEvents('profile',oldDirectory.rows[0]);}catch{detectedStale=true;}
    const repaired=await repository.historyPage('profile');
    const pageOne=await repository.historyEvents('profile',repaired.rows[0],{limit:1});
    const pageTwo=await repository.historyEvents('profile',repaired.rows[0],{limit:1,before:pageOne.next});
    const before = await repository.events('profile', resumed);
    await repository.append('profile', plan, '000125');
    const finished = await repository.read('profile', plan);
    const after = await repository.events('profile', finished);
    return { first, firstEvent, resumed, before: before.map(event => event.sequence), detectedStale,
      paged:[pageOne.rows[0].sequence,pageTwo.rows[0].sequence],repaired:repaired.rows[0].revision,
      finished, after: after.map(event => event.sequence) };
  });
  expect(result.firstEvent.revision).toBe(result.first.startedAt);
  expect(result.firstEvent.recordRevision).toBe(1);
  expect(result.resumed.recorded).toBe(2);
  expect(result).toMatchObject({detectedStale:true,repaired:2,paged:[2,1]});
  expect(result.before).toEqual([2, 1]);
  expect(result.finished.recorded).toBe(3);
  expect(result.after).toEqual([3, 2, 1]);
});

test('Intake plan is written once, final append failure is atomic, and missing or foreign pages stay incomplete', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const load = path => import(new URL(path, document.baseURI));
    const { createIndexedRecoveryStore } = await load('platform/indexed-recovery.js');
    const { createIntakeStore } = await load('features/returns/intake-store.js');
    const { intakeKey } = await load('features/returns/intake-record.js');
    const { intakePlanKey } = await load('features/returns/intake-evidence.js');
    const { defaultInspectionWorkspace } = await load('platform/inspection-completion-record.js');
    const db = 'synthetic-intake-evidence-'+crypto.randomUUID(), profile='p', code='000001';
    const raw = createIndexedRecoveryStore(undefined, db);
    const plan = { receipt:'ASN', waybill:'00045', expected:101, signature:JSON.stringify([[code,'SKU-가',101]]),
      scannable:new Map([[code,101]]), products:new Map([[code,{sku:'SKU-가',name:'Original jacket',brand:'Demo'}]]),
      packageCodes:new Set(['BOX']), customerName:'never persist', originalAddress:'never persist' };
    const options = { storage:raw, newId:()=> 'original-run' };
    const repository = createIntakeStore(options);
    for (let i=0;i<100;i++) await repository.append(profile, plan, code);
    const before=await repository.read(profile,plan);
    const closeToFinish={runId:before.runId,revision:before.revision};
    const oldSummary=(await repository.historyPage(profile)).rows[0];
    const original = IDBObjectStore.prototype.put;
    let failed=false;
    IDBObjectStore.prototype.put=function(value,...args) {
      if(!failed && this.transaction.db.name===db && value.kind==='event' && value.sequence===101){
        failed=true; throw new DOMException('synthetic quota','QuotaExceededError');
      }
      return original.call(this,value,...args);
    };
    let rejected=false;
    try { await repository.append(profile,plan,code,{expected:closeToFinish}); }
    catch { rejected=true; }
    finally { IDBObjectStore.prototype.put=original; }
    const reopened=createIntakeStore(options);
    const afterFailure=await reopened.read(profile,plan);
    const changed={...plan,products:new Map([[code,{sku:'SKU-가',name:'New product name',brand:'New brand'}]])};
    await reopened.append(profile,changed,code,{expected:closeToFinish,input:{value:'SKU-가',source:'camera'}});
    const retry=await reopened.append(profile,changed,code,{expected:closeToFinish});
    let revisionRefused=false;
    try{await reopened.historyEvents(profile,oldSummary,{before:50});}catch{revisionRefused=true;}
    const summary=(await reopened.historyPage(profile)).rows[0];
    const page1=await reopened.historyEvents(profile,summary);
    const page2=await reopened.historyEvents(profile,summary,{before:page1.next});
    const portable=await reopened.portableSelection(profile,summary);
    let archiveWrites=0;
    const originalTransaction=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=function(stores,mode,...args){
      if(this.name===db && mode==='readwrite')archiveWrites++;
      return originalTransaction.call(this,stores,mode,...args);
    };
    let stale;
    try{stale=(await reopened.portableSelection(profile,{...summary,revision:100})).status;}
    finally{IDBDatabase.prototype.transaction=originalTransaction;}
    const key = sequence => intakeKey(defaultInspectionWorkspace,'event',profile,plan.waybill,plan.receipt,String(sequence).padStart(16,'0'));
    await raw.transact('readwrite',(records,finish)=>{
      records.delete(key(50));const get=records.get(key(51));get.onsuccess=()=>{
        const record=get.result;const runId='foreign-run';
        records.put({...record,runId,id:JSON.stringify([runId,51])});
        const unknown=records.get(key(52));
        unknown.onsuccess=()=>{ records.put({...unknown.result,code:'outside-original-product-plan'}); finish(); };
      };
    });
    const partial=await reopened.historyEvents(profile,summary);
    const unexportable=(await reopened.portableSelection(profile,summary)).status;
    const snapshot=await raw.read(intakePlanKey(before.key));
    return {rejected,capturedSchema:before.schemaVersion,afterFailure:afterFailure.recorded,finished:summary.recorded,retry:retry.status,revisionRefused,
      newest:page1.rows[0],middle:page1.rows.at(-1).sequence,oldest:page2.rows.map(e=>e.sequence),
      plan:page1.plan.products.get(code),partial:[partial.integrity,partial.rows.length,partial.next],
      archive:{status:portable.status,first:portable.record?.events[0][1],last:portable.record?.events.at(-1)[1],stale,
        archiveWrites,unexportable,privateData:JSON.stringify(portable.record).includes('00045')},
      snapshot,privateData:JSON.stringify(snapshot).includes('never persist')};
  });
  expect(result).toMatchObject({rejected:true,capturedSchema:2,afterFailure:100,finished:101,retry:'advanced',revisionRefused:true,
    newest:{sequence:101,code:'000001',input:'SKU-가',inputSource:'camera',quantity:1,outcome:'accepted'},
    middle:2,oldest:[1],plan:{name:'Original jacket',brand:'Demo',expected:101},partial:['partial',97,2],privateData:false,
    archive:{status:'ready',first:1,last:101,stale:'changed',archiveWrites:0,unexportable:'missing-page',privateData:false}});
  expect(result.snapshot.runId).toBe('original-run');
});

test('completed Intake distinguishes equal-time order across the 100-entry history page', async ({beam:page}) => {
 const evidence=await page.evaluate(async()=>{
  const {createIntakeStore}=await import(new URL('features/returns/intake-store.js',document.baseURI));
  const at='2026-04-20T02:30:00Z',repository=createIntakeStore({now:()=>new Date(at)});
  const profile='synthetic-portable-baseline',a='00001',b='00002';
  const capture=async(waybill,first)=>{
   const expected=new Map([[a,2],[b,99]]);
   const plan={receipt:'ASN-'+waybill,waybill,expected:101,scannable:expected,
    signature:JSON.stringify([[a,'SKU-A',2],[b,'SKU-B',99]]),
    products:new Map([[a,{sku:'SKU-A',name:'A'}],[b,{sku:'SKU-B',name:'B'}]])};
   for(const code of [...first,...Array(98).fill(b)])await repository.append(profile,plan,code);
   const directory=await repository.historyPage(profile);
   const selected=directory.rows.find(x=>x.waybill===waybill);
   const firstPage=await repository.historyEvents(profile,selected);
   const secondPage=await repository.historyEvents(profile,selected,{before:firstPage.next});
   const ordered=[...firstPage.rows,...secondPage.rows].sort((x,y)=>x.sequence-y.sequence);
   const archive=await repository.portableSelection(profile,selected);
   return {
    recorded:selected.recorded,
    plan:[...firstPage.plan.products.values()].map(x=>[x.code,x.expected]),
    pageSizes:[firstPage.rows.length,secondPage.rows.length],
    integrity:[firstPage.integrity,secondPage.integrity],
    first:ordered.slice(0,3).map(x=>x.code),
    archiveFirst:archive.record?.events.slice(0,3).map(event=>event[2]),
    last:ordered.at(-1).sequence,
    timestamps:[...new Set(ordered.map(x=>x.at))],
   };
  };
  return [await capture('00017',[a,b,a]), await capture('00018',[a,a,b])];
 });
 const expected={
  recorded:101,plan:[['00001',2],['00002',99]],pageSizes:[100,1],
  integrity:['complete','complete'],last:101,timestamps:['2026-04-20T02:30:00.000Z'],
 };
 expect(evidence).toEqual([
  {...expected,first:['00001','00002','00001'],archiveFirst:['00001','00002','00001']},
  {...expected,first:['00001','00001','00002'],archiveFirst:['00001','00001','00002']},
 ]);
});
