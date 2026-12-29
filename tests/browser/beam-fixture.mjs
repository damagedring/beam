import { expect, test as base } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const test = base.extend({
  fixedInspectionClock: [true, {option:true}],
  beam: async ({ page, baseURL, fixedInspectionClock }, use) => {
    const errors = [], outside = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).origin !== new URL(baseURL).origin) outside.push(request.url());
    });
    if(fixedInspectionClock)await page.clock.setFixedTime(new Date('2026-04-20T02:30:00Z'));
    await page.goto('./');
    await expect(page.locator('#beamHome')).toBeVisible();
    await use(page);
    expect(errors, 'uncaught browser errors').toEqual([]);
    expect(outside, 'UX-01 runtime requests outside Beam').toEqual([]);
  },
});

export async function loadReturnsFixture(page) {
  const path = fileURLToPath(new URL('../fixtures/returns-inspection.json', import.meta.url));
  await page.locator('#backup').setInputFiles(path);
  await expect(page.locator('#beamQuery')).toBeVisible();
}

export async function returnsInspection(page, { singleOrder = false } = {}) {
  if (singleOrder) {
    const raw = [{ receipt: 'TEST-1', external: 'REF-1', seller: 'Fictional store',
      returnTracking: '1111-2222-3333', barcode: '0012345678901', sku: 'SKU-A', name: 'Field jacket', qty: 3 }];
    await page.locator('#backup').setInputFiles({ name: 'fictional-work.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, data: { raw, sku: [], loc: [] }, scans: [] })) });
    await expect(page.locator('#beamQuery')).toBeVisible();
  } else {
    await loadReturnsFixture(page);
  }
  await openReturnsFixtureOrder(page);
}

export async function openLegacyReturnsSearch(page) {
  await page.locator('#beamBack').click();
  await page.locator('#beamCommandBrowse').click();
  await expect(page.locator('#beamQuery')).toBeVisible();
}

export async function openReturnsFixtureOrder(page) {
  const query = page.locator('#beamQuery');
  await query.fill('1111-2222-3333');
  await query.press('Enter');
  await expect(page.locator('#barcode')).toBeEnabled();
}

export async function enterScan(field, value) {
  await field.fill(value);
  await field.press('Enter');
}

export async function openCartons(page, workflow) {
  await page.locator('#beamCommandChoose').click();
  await page.locator('[data-command-mode='+workflow.toLowerCase()+']').click();
  await page.locator('#beamCommandBrowse').click();
  await expect(page.locator('#cartonWorkspace')).toBeVisible();
}

export async function loadCartons(page, workflow, workbook, sheet) {
  await openCartons(page, workflow);
  const fixture = fileURLToPath(new URL('../fixtures/cartons.xlsx', import.meta.url));
  await page.locator('#cartonFile').setInputFiles(workbook || fixture);
  const dialog = page.locator('#cartonImportDialog'), query=page.locator('#cartonQuery'), pending=page.locator('#cartonMapButton');
  async function reviewPending(){
    await expect.poll(async()=>await dialog.isVisible()?'review':
      await query.isEnabled()&&await pending.isEnabled()?'connected':'pending',{timeout:60_000}).not.toBe('pending');
    return dialog.isVisible();
  }
  if(await reviewPending()){
    if(!await dialog.locator('.mapping-fields').isVisible()){
      await dialog.locator('select').selectOption({ label: sheet ?? (workflow === 'Outbound' ? 'Outbound Carton' : 'Inventory Carton') });
      await page.locator('#cartonImportApply').click();
      // The sheet itself may be the only unresolved choice.
      await expect.poll(async()=>await dialog.locator('.mapping-fields').isVisible()||await query.isEnabled()&&await pending.isEnabled(),{timeout:60_000}).toBe(true);
    }
    if(await dialog.locator('.mapping-fields').isVisible())await page.locator('#cartonImportApply').click();
  }
  await expect(query).toBeEnabled({ timeout: 60_000 });
  await expect(pending).toBeEnabled({timeout:60_000});
}

export async function chooseInventoryScope(page, location, carton = '') {
  const query = page.locator('#cartonQuery');
  const label = page.locator('#cartonBoxQuery');
  if (await page.locator('#cartonInspection').isVisible()) await page.locator('#cartonBack').click();
  await query.fill(location);
  await query.press('Enter');
  await label.fill(carton);
  await label.press('Enter');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').press('Enter');
  await expect(page.locator('#cartonInspectionTitle')).toHaveText(location);
  await expect(page.locator('#cartonCurrent')).toHaveText(carton || 'Location 전체');
}

export async function chooseOutboundCarton(page, orderId, label) {
  const query=page.locator('#cartonQuery');
  await query.fill(orderId);
  await query.press('Enter');
  const receipt=page.locator('.outbound-cartons').filter({has:page.getByRole('img',{name:'Code 128 · '+orderId,exact:true})});
  await receipt.locator('.outbound-carton').filter({hasText:label}).click();
  await expect(page.locator('#cartonCurrent')).toHaveText(label);
}

export async function seedOtherPhysicalCounts(page, store, sku) {
  await page.evaluate(async ({store,sku}) => {
    const base = new URL(document.baseURI);
    const {createPhysicalCountStore} = await import(new URL('features/returns/physical-count-store.js',base));
    const {newPhysicalCount} = await import(new URL('features/returns/physical-count-model.js',base));
    const records = createPhysicalCountStore(), at = '2026-04-20T02:30:00Z';
    for (const [name,waybill,finishedAt] of [[store+' Annex','089991',at],[store,'089992',null]]) {
      const record = newPhysicalCount(waybill,name);
      if (!await records.save({...record,finishedAt,gradeSheets:[{code:'A',condition:'SELLABLE'}],
        events:[{id:waybill,sku,grade:'A',code:sku,qty:99,at}]}, null)) throw Error('Could not seed physical return');
    }
  }, {store,sku});
}

export async function openWorkFolderManager(page) {
  await page.locator('#beamWorkFolder').click();
  if (await page.locator('#workFolderActions').isVisible()) await page.locator('#workFolderManageAction').click();
  await expect(page.locator('#workFolderScreen')).toBeVisible();
}

// Use the real keyboard action on the active scope capsule.
export async function openScopeReceipt(page, workflow = 'returns') {
  if (workflow === 'blind') return;
  const outbound = workflow === 'outbound' || workflow === 'inventory';
  const pane = page.locator(outbound ? '#outboundScopePopover' : '#orderInfoPopover');
  if (await pane.isVisible() && await pane.getAttribute('data-preview') === 'false') return;
  await page.locator(outbound ? '#outboundScopeInfo' : '#activeOrderInfo').press('Enter');
  await expect(pane).toHaveAttribute('data-preview', 'false');
}

export async function clickReceiptAction(page, id, input = 'click') {
  if (id === '#confirmInspection' || id === '#asnShare') await closeScopeReceipt(page);
  else if (id.startsWith('#carton') || id === '#inventoryReinspect') await closeScopeReceipt(page,'outbound');
  else if (id !== '#physicalFinish') await openScopeReceipt(page);
  await page.locator(id)[input]();
  if (id === '#cartonReport') await page.locator('#cartonSharePrint').click();
  if (id === '#cartonFinish'||id === '#physicalFinish') await page.locator('#beamActionConfirmation').getByRole('button', {name:/^(검수 완료|실물 확인 완료|Finish inspection|Confirm physical count)$/}).click();
}

// A completed inspection deliberately opens the contextual launcher. Tests that
// continue on the same work or advance use its actual receipt and action.
export async function leaveFinishedLauncher(page,{next=false,receipt,identifier,result,keyboard=false}={}){
  const launcher=page.locator('#beamCommand');
  const completion=launcher.locator('#beamCommandCompletion');
  await expect(launcher).toBeVisible();
  await expect(completion).toBeVisible();
  const identity=launcher.locator('#beamCommandFinishedReceipt'),status=launcher.locator('#beamCommandFinishedResult');
  if(receipt)await expect(identity).toContainText(receipt);else await expect(identity).not.toHaveText('');
  if(identifier)await expect(launcher.locator('#beamCommandFinishedIdentifier')).toContainText(identifier);
  if(result)await expect(status).toContainText(result);else await expect(status).toContainText(/검수 완료|실물 확인 완료|입고 기록 완료|Inspection complete|Physical count confirmed|Intake recorded/);
  if(next){const advance=launcher.locator('#beamCommandFinishedNext');await expect(advance).toBeVisible();await advance.click();}
  else if(keyboard)await page.keyboard.press('Escape');
  else await launcher.locator('#beamCommandClose').click();
  await expect(launcher).toBeHidden();
  // The native close handler clears the completion and restores focus.
  await expect(completion).toHaveAttribute('hidden','');
}

export async function closeScopeReceipt(page, workflow = 'returns') {
  if (workflow === 'blind') return;
  const pane = page.locator(workflow === 'outbound' || workflow === 'inventory' ? '#outboundScopePopover' : '#orderInfoPopover');
  if (await pane.isVisible() && await pane.getAttribute('data-preview') === 'false')
    await pane.getByRole('button', {name: /^(닫기|Close)$/}).click();
}

export const scopeBackdrop = el => el.evaluate(node => getComputedStyle(node,'::backdrop').backdropFilter);

// The mark opens Quick Nav; Home is now an explicit destination.
export async function goBeamHome(page, method='click'){
 const mark=page.locator(':is(#beamHomeBack,[data-launch-anchor]):visible'),choose=page.locator('#beamCommandChoose'),home=page.locator('#beamCommandHome');
 if(method==='keyboard')await mark.press('Space');
 else if(method==='tap')await mark.tap();
 else await mark.click();
 await choose.click();
 await home.click();
}
