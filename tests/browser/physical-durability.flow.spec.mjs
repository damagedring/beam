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
    const other = createPhysicalCountStore(physicalWorkspaceFor({...route,destination:route.destination.replace('"worker"','"other"')},'local'));
    return {first,accepted,retry,revision:accessed.revision,scoped:(await reopened.list()).map(r=>r.store),
      local:(await createPhysicalCountStore().list()).map(r=>r.store),other:(await other.list()).length,
      held:!!held, destination:queued.route.destination,outcome:remote.outcome, reference:remote.reference, count:remote.scanCount,
      leaked:[n,'Private store','PRIVATE-BARCODE','PRIVATE-SKU','scan-1'].some(term=>queued.text.includes(term))};
  });
  expect(result).toEqual({first:'saved',accepted:'saved',retry:'conflict',revision:2,scoped:['Private store'],local:['Legacy'],
    other:0,held:false,destination:'["org","workspace","worker","drive","folder","history"]',outcome:'recorded',reference:null,count:4,leaked:false});
});
