import { chromium, expect } from '@playwright/test';
import { enterScan, loadReturnsFixture, returnsInspection, test } from './beam-fixture.mjs';
import { attachReference, openIntake, workbook } from './intake-fixture.mjs';

async function unfinished(page) {
  await page.locator('#beamUnfinishedWork').click();
  const dialog = page.locator('#beamUnfinishedDialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Home resumes the exact saved ASN without a workbook and protects the recovery action from scan keys', async ({beam: page}, info) => {
  await returnsInspection(page, {singleOrder: true});
  const field = page.locator('#barcode');
  await enterScan(field, '0012345678901');
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
  await page.reload();
  const dialog = await unfinished(page);
  const entry = dialog.locator('li').filter({hasText: 'TEST-1'});
  await expect(entry).toContainText('1 EA');
  const resume = entry.getByRole('button', {name: '이어서 작업'});
  await resume.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(dialog).toBeVisible();
  await page.screenshot({path: info.outputPath('unfinished-returns-desktop.png')});
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeHidden();
  await expect(field).toBeFocused();
  await expect(page.locator('#actual')).toHaveText('1');
  await enterScan(field, '0012345678901');
  await expect(page.locator('#actual')).toHaveText('2');
});

test('Home distinguishes blind work for the same store and restores the selected count', async ({beam: page,browser,baseURL}, info) => {
  await loadReturnsFixture(page);
  const scan = page.locator('#physicalScan');
  async function start(waybill, inputs) {
    await page.locator('#physicalReturnsLaunch').click();
    await page.locator('#physicalReturnsChoose').click();
    await page.locator('#physicalStore').fill('가상 거래처');
    await page.getByRole('button', {name: '가상 거래처', exact: true}).click();
    await page.locator('#physicalWaybill').fill(waybill);
    await page.locator('#physicalWaybillForm button[type=submit]').click();
    await expect(scan).toBeVisible();
    for (const input of inputs) await enterScan(scan, input);
    await expect(page.locator('#physicalTotal')).toHaveText('실물 '+inputs.length+'개');
  }
  await start('00001234567890', ['SYNTH-1']);
  await page.locator('#beamBack').click();
  await start('00001234567891', ['SYNTH-2', 'SYNTH-3']);
  await page.reload();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  const dialog = await unfinished(page);
  const first = dialog.locator('li').filter({hasText: '00001234567890'});
  await expect(first).toContainText('1 EA');
  await expect(dialog.locator('li').filter({hasText: '00001234567891'})).toContainText('2 EA');
  await page.screenshot({path: info.outputPath('unfinished-blind-mobile-dark.png')});
  const downloaded=page.waitForEvent('download');
  await first.getByRole('button',{name:'작업 사본 저장'}).click();
  const copy=await downloaded;
  const clean=await browser.newContext({baseURL,locale:'ko-KR'});
  try{
    const reader=await clean.newPage();
    await reader.goto('');
    await unfinished(reader);
    await reader.locator('#beamUnfinishedFile').setInputFiles(await copy.path());
    await reader.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
    const recovered=reader.locator('#beamUnfinishedDialog li').filter({hasText:'00001234567890'});
    await expect(recovered).toContainText('1 EA');
    await recovered.getByRole('button',{name:'이어서 작업'}).click();
    await expect(reader.locator('#physicalTotal')).toHaveText('실물 1개');
  }finally{await clean.close();}
  await first.getByRole('button', {name: '이어서 작업'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#physicalWaybillName')).toHaveText('00001234567890');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
  await expect(scan).toBeFocused();
  await enterScan(scan, 'SYNTH-1');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 2개');
});

test('Intake resumes a one-of-two run after closing Chromium and retires it after the final append', async ({baseURL}, info) => {
  const outside = [], errors = [];
  async function launch() {
    const context = await chromium.launchPersistentContext(info.outputPath('intake-profile'), {baseURL, locale:'ko-KR', timezoneId:'Asia/Seoul'});
    const page = context.pages()[0];
    page.on('pageerror', error=>errors.push(error.message));
    page.on('request', request=>{
      if(new URL(request.url()).origin!==new URL(baseURL).origin)outside.push(request.url());
    });
    await page.goto('./');
    return {context,page};
  }
  const first = await launch();
  try {
    await attachReference(first.page, ...workbook());
    await openIntake(first.page);
    const field = first.page.locator('#returnIntakeScan');
    await enterScan(field, '001234');
    await enterScan(field, '0000001');
    await expect(first.page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  } finally { await first.context.close(); }
  const {context,page} = await launch();
  try {
    const field = page.locator('#returnIntakeScan'), dialog = await unfinished(page);
    const row = dialog.locator('li').filter({hasText: 'RET-101'});
    await expect(row).toContainText('1 / 2 EA');
    await row.getByRole('button', {name: '이어서 작업'}).click();
    await expect(dialog).toBeHidden();
    await expect(field).toBeFocused();
    await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
    await enterScan(field, 'PKG002');
    await expect(page.locator('#returnIntakeNotice')).toContainText('포장재는 건너뛰었어요');
    await enterScan(field, '0000001');
    await expect(page.locator('#returnIntakeNotice')).toContainText('입고 기록 완료');
    await page.reload();
    await unfinished(page);
    await expect(dialog.getByRole('status')).toHaveText('미완료 작업 없음');
    await expect(row).toHaveCount(0);
  } finally { await context.close(); }
  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test('an explicitly empty blind recount is recoverable while the prior sign-off remains effective', async ({beam: page}) => {
  const waybill = '1234567890';
  const created = await page.evaluate(async waybill=>{
    const {createPhysicalCountStore,scopedPhysicalCountKey} = await import(new URL('features/returns/physical-count-store.js',document.baseURI));
    const {newPhysicalCount} = await import(new URL('features/returns/physical-count-model.js',document.baseURI));
    const source = createPhysicalCountStore(), at = new Date().toISOString();
    const completion={...newPhysicalCount(waybill,'Synthetic recount'),finishedAt:at,events:[
      {id:'synthetic-original',code:'C-01',sku:'SKU-1',grade:'A',qty:3,at},
    ]};
    await source.save(completion,null);
    const saved=await source.read(scopedPhysicalCountKey(waybill));
    return !!await source.openCorrection(saved,'recount');
  },waybill);
  expect(created).toBe(true);
  await page.reload();
  const dialog=await unfinished(page);
  const row=dialog.locator('li').filter({hasText:'Synthetic recount'});
  await expect(row).toContainText('0 EA');
  await row.getByRole('button',{name:'이어서 작업'}).click();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 0개');
  await expect(page.locator('#physicalScan')).toBeEditable();
  const accepted = await page.evaluate(async waybill=>{
    const {createPhysicalCountStore,scopedPhysicalCountKey} = await import(new URL('features/returns/physical-count-store.js',document.baseURI));
    return (await createPhysicalCountStore().read(scopedPhysicalCountKey(waybill))).events[0].qty;
  },waybill);
  expect(accepted).toBe(3);
});

test('Intake recovery keeps the saved revision visible when a durable event page is missing', async ({beam: page}) => {
  await attachReference(page, ...workbook());
  await openIntake(page);
  const field = page.locator('#returnIntakeScan');
  await enterScan(field, '001234');
  await enterScan(field, '0000001');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  const removed = await page.evaluate(async()=>{
    const {createIndexedRecoveryStore} = await import(new URL('platform/indexed-recovery.js',document.baseURI));
    const repo = createIndexedRecoveryStore(undefined,'beam-b2c-return-intake');
    return repo.transact('readwrite', (records,finish) => {
      const request = records.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(false); return; }
        if (cursor.value.kind === 'event' && JSON.parse(cursor.value.key)[3] === 'RET-101') {
          cursor.delete();
          finish(true);
        } else cursor.continue();
      };
    });
  });
  expect(removed).toBe(true);
  await page.reload();
  const dialog = await unfinished(page);
  const row = dialog.locator('li').filter({hasText:'RET-101'});
  await row.getByRole('button',{name:'이어서 작업'}).click();
  await expect(dialog.getByRole('status')).toContainText('열 수 없어요');
  await expect(row).toContainText('1 / 2 EA');
  await expect(field).toBeHidden();
});
