import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('blind count storage isolates legacy work and persists a summary with the original outbox route', async ({beam:page})=>{
  const result = await page.evaluate(async () => {
    const load = path => import(new URL(path,document.baseURI).href);
    const {createPhysicalCountStore,scopedPhysicalCountKey} = await load('features/returns/physical-count-store.js');
    const {newPhysicalCount} = await load('features/returns/physical-count-model.js');
    const {physicalAdmission,physicalRevision,physicalWorkspaceFor} = await load('features/returns/physical-publication.js');
    const {createIndexedRecoveryStore} = await load('platform/indexed-recovery.js');
    const {createCompletionDeliveryStore} = await load('platform/completion-deliveries.js');
    const n = '000000012345', at = '2026-01-01T00:00:00.000Z';
    const local = newPhysicalCount(n,'Legacy');
    await createIndexedRecoveryStore(undefined,'beam-physical-returns').write({...local,revision:1},null);
    const route = {provider:'organization-drive',destination:'["org","workspace","worker","drive","folder","history"]',
      generation:'old-generation',profile:{fileId:'profile',revision:'a'.repeat(64)}};
    const workspaceId = physicalWorkspaceFor(route,'local');
    const scoped = createPhysicalCountStore(workspaceId), key = scopedPhysicalCountKey(n,workspaceId);
    const initial = physicalAdmission({...newPhysicalCount(n,'Private store'),key,workspaceId},[route],null);
    const first = await scoped.save(initial,null);
    const {record,entries} = physicalRevision({...initial,finishedAt:at,events:[
      {id:'scan-1',code:'PRIVATE-BARCODE',sku:'PRIVATE-SKU',grade:'D',qty:4,at},
    ]},at);
    const accepted = await scoped.save(record,1,entries);
    const retry = await scoped.save(record,1,entries);
    const reopened = createPhysicalCountStore(workspaceId);
    const accessed = await reopened.read(key);
    const delivery = createCompletionDeliveryStore();
    const held = await delivery.next({...route,generation:'new-generation'});
    const queued = await delivery.next({...route,generation:'new-generation'},true);
    const remote = JSON.parse(queued.text);
    const draft=await reopened.openCorrection(accessed,'seed');
    const revisedAt='2026-01-02T00:00:00.000Z';
    const correction=physicalRevision({...draft,events:draft.events.map(e=>({...e,qty:3})),finishedAt:revisedAt},revisedAt);
    const corrected=await reopened.save(correction.record,draft.revision,correction.entries);
    const duplicate=await reopened.save(correction.record,draft.revision,correction.entries);
    await delivery.acknowledge(queued);
    const after=await delivery.next(route),revision=JSON.parse(after.text);
    await delivery.acknowledge(after);
    const sameChain=revision.runId===remote.runId&&revision.previousRevision===remote.id&&revision.scanCount===3;
    const oneNewDelivery=!(await delivery.next(route));
    const other = createPhysicalCountStore(physicalWorkspaceFor({...route,destination:route.destination.replace('"worker"','"other"')},'local'));
    return {first,accepted,retry,revision:accessed.revision,scoped:(await reopened.list()).map(r=>r.store),
      local:(await createPhysicalCountStore().list()).map(r=>r.store),other:(await other.list()).length,
      corrected,duplicate,sameChain,oneNewDelivery,held:!!held, destination:queued.route.destination,outcome:remote.outcome, reference:remote.reference, count:remote.scanCount,
      leaked:[n,'Private store','PRIVATE-BARCODE','PRIVATE-SKU','scan-1'].some(term=>queued.text.includes(term))};
  });
  expect(result).toEqual({first:'saved',accepted:'saved',retry:'conflict',revision:2,scoped:['Private store'],local:['Legacy'],
    other:0,corrected:'saved',duplicate:'conflict',sameChain:true,oneNewDelivery:true,held:false,destination:'["org","workspace","worker","drive","folder","history"]',outcome:'recorded',reference:null,count:4,leaked:false});
});

test('blind correction is atomic, resumable and projects one result without replacing the original',async({beam:page})=>{
 const result=await page.evaluate(async()=>{
  const load=path=>import(new URL(path,document.baseURI));
  const {createPhysicalCountStore,scopedPhysicalCountKey}=await load('features/returns/physical-count-store.js');
  const {newPhysicalCount,physicalExportRows}=await load('features/returns/physical-count-model.js');
  const {createIndexedRecoveryStore}=await load('platform/indexed-recovery.js');
  const {readFinishedCounts}=await load('features/returns/work-folder-sources.js');
  // Independent read-write handles emulate contention from two same-version tabs.
  const a=createPhysicalCountStore(),b=createPhysicalCountStore();
  const at='2026-03-01T00:00:00.000Z',later='2026-03-02T00:00:00.000Z';
  const waybill='00001234',key=scopedPhysicalCountKey(waybill),other=scopedPhysicalCountKey('00001235');
  const snapshot={...newPhysicalCount(waybill,'Blind test'),revision:1,finishedAt:at,
   gradeSheets:[{code:'B',condition:'SELLABLE'}],events:[
    {id:'x',code:'0001',sku:'SKU-1',grade:'B',qty:4,at,source:'initial-scan'},
   ]};
  const legacy=createIndexedRecoveryStore(undefined,'beam-physical-returns');
  await legacy.write(snapshot,null);
  await a.save({...newPhysicalCount('00001235','Unrelated'),finishedAt:at,events:snapshot.events.map(e=>({...e,id:'y'}))},null);
  const [first,second]=await Promise.all([a.openCorrection(await a.read(key),'seed'),b.openCorrection(await b.read(key),'seed')]);
  const indexed=await a.page({matches:r=>r.waybill===waybill});
  const resumed=await createPhysicalCountStore().openCorrection(await a.read(key),'recount');
  const before=physicalExportRows(await b.list(r=>r.waybill===waybill));
  const proposal={...first,events:[{...first.events[0],qty:3}]};
  const correction=await a.save(proposal,first.revision);
  const staleWrite=await b.save({...second,events:[]},second.revision);
  const savedDraft=await b.openCorrection(await b.read(key),'seed');
  const completed={...savedDraft,finishedAt:later};
  const racing=await Promise.all([a.save(completed,savedDraft.revision),b.save(completed,savedDraft.revision)]);
  const sameOld=await a.openCorrection(snapshot,'seed');
  const oldWrite=await b.save({...snapshot,finishedAt:null},snapshot.revision);
  const zero=await a.openCorrection(await b.read(key),'recount');
  const {createInspectionCompletionStore}=await load('platform/inspection-completions.js');
  await createInspectionCompletionStore().prune();
  const history=await a.history(key);
  let oldVersion;
  await new Promise(resolve=>{
   const request=indexedDB.open('beam-inspection-completions',2);
   request.onerror=()=>{oldVersion=request.error.name;resolve();};
   request.onsuccess=()=>{request.result.close();resolve();};
  });
  return {
   first, same:first.key===second.key&&first.key===resumed.key, caseCount:indexed.rows.length,
   before, correction, staleWrite, racing, current:await a.read(key), sameOld, oldWrite,
   history, snapshot, legacy:await legacy.read(key), zero,
   finished:physicalExportRows(await b.list(r=>r.waybill===waybill)),
   directParts:(await readFinishedCounts({raw:[],sku:[],loc:[]})).map(part=>[part.batch,part.scanUnits]).sort(),
   unrelated:(await a.read(other)).events[0].qty,oldVersion,
  };
 });
 expect(result.first.events).toEqual(result.snapshot.events);
 expect(result.same).toBe(true);
 expect(result.caseCount).toBe(1);
 expect(result.before).toEqual([['Blind test','00001234','SKU-1','B',4]]);
 expect(result.correction).toBe('saved');
 expect(result.staleWrite).toBe('conflict');
 expect(result.racing.sort()).toEqual(['conflict','saved']);
 expect(result.sameOld).toBeNull();
 expect(result.oldWrite).toBe('conflict');
 expect(result.history.at(-1)).toEqual(result.snapshot);
 expect(result.legacy).toEqual(result.snapshot);
 expect(result.history[0]).toEqual(result.current);
 expect(result.history[0].events[0]).toMatchObject({id:'x',code:'0001',qty:3,source:'initial-scan'});
 expect(result.zero.events).toEqual([]);
 expect(result.finished).toEqual([['Blind test','00001234','SKU-1','B',3]]);
 expect(result.directParts).toEqual([['physical-return:00001234',3],['physical-return:00001235',4]]);
 expect(result.unrelated).toBe(4);
 expect(result.oldVersion).toBe('VersionError');
});
