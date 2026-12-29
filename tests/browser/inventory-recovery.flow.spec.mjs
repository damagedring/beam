import { chromium, expect } from '@playwright/test';
import { clickReceiptAction, chooseInventoryScope, enterScan, goBeamHome, openCartons, loadCartons, test } from './beam-fixture.mjs';
import { combinedWorkbook } from './reference-fixture.mjs';

const location = 'LOC-RECOVERY', boxA = 'BOX-A', boxB = 'BOX-B';
const code = '0001234567890', unknown = '0000000000009';
const workbook = (quantity = 2, more = []) => combinedWorkbook({ inventory: [
  ['Location', 'Carton ID', 'Barcode', 'SKU', 'Product Name', 'Brand', 'Quantity'],
  [location, boxA, code, 'SKU-A', 'Demo A', 'Synthetic', quantity],
  [location, boxB, '0001234567891', 'SKU-B', 'Demo B', 'Synthetic', 1],
  ...more.map(id => [id, '', code, 'SKU-A', 'Demo A', 'Synthetic', 1]),
] });
async function load(page, quantity, more){
  await loadCartons(page,'Inventory',workbook(quantity,more),'Inventory Cartons');
}
const input = page => page.locator('#cartonScan');
const sequence = page => page.locator('#cartonHistory .inspection-scan-ordinal');
const feedback = page => page.locator('#cartonFeedback');

async function checkpointEvents(page) {
  return page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    const store = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    return store.transact('readonly', (records, finish) => {
      const request = records.getAll();
      request.onsuccess = () => finish(request.result.filter(row => row.kind === 'inventory-checkpoint').map(row => row.events));
    });
  });
}

test('UX-17a restores pasted and scanned events in carton order, then undo and Finish cannot resurrect drafts', async ({ beam: page }) => {
  await load(page);
  await chooseInventoryScope(page, location, boxA);
  await enterScan(input(page), code);
  await clickReceiptAction(page,'#cartonPasteScans');
  await page.locator('#inventoryScanPasteInput').fill(code+'\n'+unknown);
  await page.locator('#inventoryScanPasteApply').click();
  await expect.poll(async () => (await checkpointEvents(page))[0]?.map(e => e.value)).toEqual([code, code, unknown]);
  const before = (await checkpointEvents(page))[0];
  expect(new Set(before.map(e => e.id)).size).toBe(3);

  await page.reload();
  await load(page, 5); // A different RAW must never silently adopt the old scans.
  await chooseInventoryScope(page, location, boxA);
  await expect(input(page)).toBeEnabled();
  await expect(sequence(page)).toHaveCount(0);

  await page.reload();
  await load(page);
  await chooseInventoryScope(page, location);
  await expect(feedback(page)).toContainText('미완료 실사');
  await expect(input(page)).toBeDisabled();

  await chooseInventoryScope(page, location, boxB);
  await expect(input(page)).toBeEnabled();
  await expect(sequence(page)).toHaveCount(0);

  await chooseInventoryScope(page, location, boxA);
  const pins=page.getByRole('region',{name:'고정된 스캔',exact:true});
  await expect(sequence(page)).toHaveText(['1','2']);
  await expect(pins.getByRole('button',{name:'스캔 3 · 미확인',exact:true})).toBeVisible();
  await expect(pins.locator('tbody tr')).toContainText(unknown);
  await expect(page.locator('#cartonHistory')).not.toContainText(unknown);
  await expect(input(page)).toBeEnabled();
  await expect(await checkpointEvents(page)).toEqual([before]);

  await page.locator('#cartonUndo').click();
  await expect.poll(checkpointEvents.bind(null, page)).toEqual([before.slice(0, 2)]);
  await expect(pins).toHaveCount(0);
  await clickReceiptAction(page,'#cartonFinish');
  await expect(feedback(page)).toHaveText('검수를 완료했어요.');
  await expect.poll(checkpointEvents.bind(null, page)).toEqual([]);

  await page.reload();
  await load(page);
  await chooseInventoryScope(page, location, boxA);
  await expect(feedback(page)).toHaveText('검수를 완료했어요.');
  await expect(sequence(page)).toHaveCount(2);
  await expect(input(page)).toBeDisabled();
});

test('UX-17a resumes a whole location and releasing its last scan releases the opposite-method lock', async ({ beam: page }) => {
  await load(page);
  await chooseInventoryScope(page, location);
  await enterScan(input(page), code);
  await expect.poll(async () => (await checkpointEvents(page))[0]?.length).toBe(1);
  await page.reload();
  await load(page);
  await chooseInventoryScope(page, location, boxA);
  await expect(feedback(page)).toContainText('미완료 실사');
  await expect(input(page)).toBeDisabled();
  await chooseInventoryScope(page, location);
  await expect(sequence(page)).toHaveCount(1);
  await page.locator('#cartonUndo').click();
  await expect.poll(checkpointEvents.bind(null, page)).toEqual([]);
  await chooseInventoryScope(page, location, boxA);
  await expect(input(page)).toBeEnabled();
});

test('checkpoint revisions serialize tabs, preserve unfinished work on Clear, and expire without reopening a retired run', async ({ beam: page }) => {
  const results = await page.evaluate(async () => {
    const module = path => import(new URL(path, document.baseURI));
    const { createInspectionCompletionStore, completionRetentionMs } = await module('platform/inspection-completions.js');
    const { createIndexedRecoveryStore } = await module('platform/indexed-recovery.js');
    let at = Date.now();
    const repo = () => createInspectionCompletionStore({
      store: createIndexedRecoveryStore(undefined, 'beam-fixture-inventory-race'), now: () => at,
    });
    const first = repo(), second = repo();
    const ref = { workspaceId: 'test-workspace', workflow: 'inventory', workbookId: 'test', referenceId: 'test' };
    const run = await first.resume(ref);
    const whole = { ...run, groupId: 'LOC', box: null };
    const box = { ...whole, box: 'BOX' };
    const events = [{ id: 'scan-id', value: '00010', at, unit: 'each' }];
    const won = await first.saveInventoryCheckpoint(box, null, { revision: 'first', events });
    const staleSave = await second.saveInventoryCheckpoint(box, null, { revision: 'second', events });
    const wrongMethod = await second.saveInventoryCheckpoint(whole, null, { revision: 'whole', events });
    const completion = { id: 'test', revision: 'done', completedAt: new Date(at).toISOString(), outcome: 'matched', events };
    const staleFinish = await second.commit(box, completion, { covered: 1, excess: 0, unverified: 0 });
    await second.clear();
    const afterClear = await first.readInventoryCheckpoint(box);
    const reopened = await first.resume(ref);
    const generationRotated = reopened.generation !== run.generation && reopened.runId === run.runId;
    const next = await second.startNewRun(reopened);
    const retiredWrite = await first.saveInventoryCheckpoint(box, 'first', { revision: 'retired', events });
    const fresh = await second.readInventoryCheckpoint({ ...next, groupId:'LOC', box:'BOX' });
    at += completionRetentionMs;
    const expired = await first.readInventoryCheckpoint(box);
    return { won, staleSave, wrongMethod, staleFinish, afterClear, generationRotated, retiredWrite, fresh, expired };
  });
  expect(results).toMatchObject({ won:true, staleSave:false, wrongMethod:false, staleFinish:'stale',
    afterClear:{ revision:'first', events:[{ value:'00010' }] }, generationRotated:true, retiredWrite:false, fresh:null, expired:null });
});

test('a cold browser discovers whole Locations and sibling cartons and resumes locally offline', async ({ baseURL }, testInfo) => {
  const profile = testInfo.outputPath('browser-profile');
  const launcher = () => chromium.launchPersistentContext(profile, { locale: 'ko-KR', viewport: { width: 1440, height: 900 } });
  let context = await launcher();
  try {
    let page = context.pages()[0];
    await page.goto(baseURL);
    const whole = Array.from({length: 5},(_,index)=>'WHOLE-'+(index+1));
    await load(page,2,whole);
    await chooseInventoryScope(page, location, boxA);
    await enterScan(input(page), code);
    await enterScan(input(page), unknown);
    await chooseInventoryScope(page, location, boxB);
    await enterScan(input(page), '0001234567891');
    for (const id of whole) {
      await chooseInventoryScope(page,id);
      await enterScan(input(page),code);
    }
    await expect.poll(async () => (await checkpointEvents(page)).map(events => events.map(event => event.value)))
      .toEqual([[code, unknown], ['0001234567891'], ...whole.map(() => [code])]);
    await context.close();

    context = await launcher();
    page = context.pages()[0];
    await page.goto(baseURL);
    await context.setOffline(true);
    await page.locator('#beamUnfinishedWork').click();
    const dialog = page.locator('#beamUnfinishedDialog');
    const first = dialog.locator('li').filter({ hasText: boxA });
    await expect(dialog.locator('li').filter({ hasText: boxB })).toContainText(location);
    await expect(dialog.locator('li').filter({ hasText: /WHOLE-/u })).toHaveCount(5);
    await first.getByRole('button', { name: '이어서 작업' }).click();
    await expect(page.locator('#cartonCurrent')).toHaveText(boxA);
    await expect(input(page)).toBeEnabled();
    await expect(page.getByRole('region',{name:'고정된 스캔',exact:true})).toContainText(unknown);
    await page.locator('#cartonUndo').click();
    await enterScan(input(page), code);
    await expect(sequence(page)).toHaveText(['1','2']);
    await clickReceiptAction(page,'#cartonFinish');
    await expect(feedback(page)).toHaveText('검수를 완료했어요.');
    await context.setOffline(false);
    await expect.poll(async () => (await checkpointEvents(page)).map(events => events.map(event => event.value)))
      .toEqual([['0001234567891'], ...whole.map(() => [code])]);
  } finally {
    await context.close();
  }
});

test('an Inventory work copy restores a missing draft with the matching reference and respects retirement', async ({beam: page}, testInfo) => {
  await load(page);
  await chooseInventoryScope(page,location,boxA);
  await enterScan(input(page),code);
  await expect.poll(async () => (await checkpointEvents(page))[0]?.length).toBe(1);
  const before = (await checkpointEvents(page))[0];
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  let row = page.locator('#beamUnfinishedDialog li').filter({ hasText: boxA });
  const download = page.waitForEvent('download');
  await row.getByRole('button',{name:'작업 사본 저장'}).click();
  const path = testInfo.outputPath('inventory-work.json');
  await (await download).saveAs(path);
  await page.reload();
  // Simulate loss of the draft body while preserving the run and its directory.
  await page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    const store = createIndexedRecoveryStore(undefined,'beam-inspection-completions');
    return store.transact('readwrite',(records,finish)=>{
      const request=records.getAll();
      request.onsuccess=()=>{
        const draft=request.result.find(value=>value.kind==='inventory-checkpoint');
        if(draft)records.delete(draft.key);
        finish();
      };
    });
  });
  await load(page);
  await chooseInventoryScope(page,location,boxA);
  await expect(input(page)).toBeEnabled();
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  async function importCopy(){
    await page.locator('#beamUnfinishedFile').setInputFiles(path);
    await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  }
  await importCopy();
  await expect.poll(checkpointEvents.bind(null,page)).toEqual([before]);
  row=page.locator('#beamUnfinishedDialog li').filter({hasText:boxA});
  await row.getByRole('button',{name:'이어서 작업'}).click();
  await expect(input(page)).toBeEnabled();
  await page.locator('#cartonUndo').click();
  await expect.poll(checkpointEvents.bind(null,page)).toEqual([]);
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  await importCopy();
  await expect(page.locator('#beamUnfinishedStatus')).toContainText('열 수 없어요');
  expect(await checkpointEvents(page)).toEqual([]);
});

test('combined reference replacement isolates saved inventory draft by workbook', async ({beam:page})=>{
  const {referenceSettings,chooseReferenceFile,mapWorkbook,mapConfirm,annexMapping}=await import('./reference-fixture.mjs');
  const {goBeamHome}=await import('./beam-fixture.mjs');
  await load(page,2);
  await chooseInventoryScope(page,location,boxA);
  await enterScan(input(page),code);
  await expect.poll(async()=> (await checkpointEvents(page))[0]?.length).toBe(1);
  await chooseReferenceFile(page,await referenceSettings(page),workbook(5));
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await goBeamHome(page);
  await openCartons(page,'Inventory');
  await chooseInventoryScope(page,location,boxA);
  await expect(input(page)).toBeEnabled();
  await expect(sequence(page)).toHaveCount(0);
  await expect(page.locator('#cartonInspectionCount')).toContainText('5');
  await chooseReferenceFile(page,await referenceSettings(page),workbook(2));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await goBeamHome(page);
  await openCartons(page,'Inventory');
  await chooseInventoryScope(page,location,boxA);
  await expect(sequence(page)).toHaveCount(1);
});
