import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { openLegacyReturnsSearch,clickReceiptAction, goBeamHome, chooseOutboundCarton, enterScan, openCartons, returnsInspection, seedOtherPhysicalCounts, test } from './beam-fixture.mjs';

import { demoButtonName, openHelp, openReference, chooseReference, profileImportDialog, confirmProfileImport, installFixtureProfile, scanCryLaterOrder, savedProfile } from './examples-fixture.mjs';

const demoAsset = '**/features/examples/cry-later-assets.js?*';
test('Cry Later example loads fictional B2B and B2C orders and preserves the active saved profile', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  await enterScan(page.locator('#barcode'), '0012345678901');
  await installFixtureProfile(page);
  const profileBefore = await savedProfile(page);

  const help = await openHelp(page);
  await help.getByRole('button', { name: demoButtonName }).click();
  await page.locator('#beamActionConfirmation').getByRole('button',{name:'취소',exact:true}).click();
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  expect(await savedProfile(page)).toBe(profileBefore);

  const example = await openHelp(page);
  await example.getByRole('button', { name: demoButtonName }).click();
  await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(example.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  // Hold only the app's queued close handler, not native modal dismissal or focus.
  await page.evaluate(() => {
    const dialog = document.getElementById('helpDialog'), restore = dialog.onclose;
    dialog.onclose = event => {
      dialog.onclose = restore;
      window.deliverHelpClose = () => restore.call(dialog, event);
    };
  });
  await example.getByRole('button', { name: '닫기', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.deliverHelpClose)).toBe('function');
  const query = page.locator('#beamQuery');
  await query.fill('0003-0001-7001');
  await query.press('Enter');
  const field = page.locator('#barcode');
  await expect(field).toBeFocused();
  await page.evaluate(() => {
    const deliver = window.deliverHelpClose;
    delete window.deliverHelpClose;
    deliver();
  });
  await expect(field).toBeFocused();
  await enterScan(field, 'CLB00602');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
  expect(await savedProfile(page)).toBe(profileBefore);

  await openLegacyReturnsSearch(page);
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  await page.locator('#beamQuery').fill('임민서 (데모)');
  await expect(page.locator('#beamSearchStatus')).toHaveText('검색 결과 2건');
  await scanCryLaterOrder(page, { tracking: '9003-0001-7001', code: 'CLB00801', progress: /1\s*\/\s*2/ });
  expect(await savedProfile(page)).toBe(profileBefore);
});

test('Cry Later downloads preserve the supplied files and reconnect in the normal reference importer', async ({ beam: page }) => {
  const help = await openHelp(page);
  const files = [];
  for (const [button, name, mimeType, sourceName] of [
    ['Cry Later 프로필 JSON 다운로드', 'Cry-Later-Profile.json', 'application/json', 'cry-later-profile.json'],
    ['Cry Later XLSX 다운로드', 'Cry-Later-Demo.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'cry-later-demo.xlsx'],
  ]) {
    const pending = page.waitForEvent('download');
    await help.getByRole('button', { name: button, exact: true }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(name);
    const bytes = await buffer(await file.createReadStream());
    const expected=await readFile(new URL('../../src/features/examples/'+sourceName,import.meta.url));
    const digest=data=>createHash('sha256').update(data).digest('hex');
    expect(digest(bytes)).toBe(digest(expected));
    files.push({ name, mimeType, buffer: bytes });
  }
  await help.getByRole('button', { name: '닫기', exact: true }).click();

  const reference = await openReference(page);
  await chooseReference(page, reference, files[0]);
  await confirmProfileImport(page);
  await expect(reference.locator('#profileShelf .profile-storage-note')).toHaveText('프로필 적용 완료 · 저장된 Excel 시트 4개');
  await chooseReference(page, reference, files[1]);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await scanCryLaterOrder(page, { tracking: '0003-0001-7001', code: 'CLB00602', progress: /1\s*\/\s*6/ });
});

test('Cry Later mapped return reason codes support the documented ASN-free grade exercise', async ({ beam: page }) => {
  const reference = await openReference(page);
  await chooseReference(page, reference, new URL('../../src/features/examples/cry-later-profile.json', import.meta.url).pathname);
  await confirmProfileImport(page);
  await chooseReference(page, reference, new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url).pathname);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await seedOtherPhysicalCounts(page, 'Cry Later 홍대', 'IM006-CBN-3');
  await page.setViewportSize({width:390,height:720});
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('홍대');
  await page.getByRole('button',{name:'Cry Later 홍대',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00012345678901234567');
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  for (const [code, condition, reason, count, total] of [['A','SELLABLE','STOCK_ROTATION',2,2],['DP','NON_SELLABLE','DISPLAY_SAMPLE_RETURN',1,3]]) {
    await page.locator('#physicalAddGrade').click();
    await expect(page.locator('#physicalGradeCodes option[value="'+code+'"]')).toHaveAttribute('label',reason);
    await expect(page.locator('#physicalGrade')).toHaveValue('');
    await page.locator('#physicalCondition').selectOption(condition);
    await page.locator('#physicalGrade').fill(code);
    await page.locator('#physicalGradeForm button').click();
    for (let i=0;i<count;i++) await enterScan(page.locator('#physicalScan'),'CLB00602');
    await expect(page.locator('#physicalTotal')).toHaveText('실물 '+total+'개');
    await expect(page.locator('#physicalRows .inspection-product-meta')).toContainText('IM006-CBN-3');
    await expect(page.locator('#physicalRows .physical-row > strong')).toHaveText(code+' · × '+count);
  }
  await clickReceiptAction(page,'#physicalFinish');
  await leaveFinishedLauncher(page,{next:true,result:'3 EA'});
  const saved = page.waitForEvent('download');
  await page.locator('#physicalExport').click();
  const bytes = [...await readFile(await (await saved).path())];
  const rows = await page.evaluate(async bytes => {
    const {createWorkbookSource} = await import(new URL('import/workbook-source.js',document.baseURI));
    const workbook = createWorkbookSource(new File([new Uint8Array(bytes)],'return-counts.xlsx'));
    const reader = await workbook.openRead({language:'ko',MetadataParser:DOMParser});
    const sheet = await reader.xml('xl/worksheets/sheet1.xml');
    return [...sheet.getElementsByTagNameNS('*','row')].map(row => [...row.children].map(cell => cell.textContent));
  },bytes);
  const [columns,...lines]=rows;
  expect(columns).toEqual(['Return Order ID','Return Reference','Channel Code','Return Tracking','Request Date','SKU','Scan Code',
    'Product Name','Expected Units','Store','Store Code','Account','Area','Notes','Customer Name','Customer Phone','Original Order ID',
    'Original Line','Brand','Carton LPN','Demo Tag ID','Return Reason','Return Reason Code','Expected Inventory Status','Return Condition Notes']);
  const field=(row,name)=>row[columns.indexOf(name)];
  expect(lines.map(row=>['Store','Store Code','Return Tracking','SKU','Return Reason Code','Expected Units','Return Order ID'].map(name=>field(row,name)))).toEqual([
    ['Cry Later 홍대','SEO-HD','00012345678901234567','IM006-CBN-3','A','2',''],
    ['Cry Later 홍대','SEO-HD','00012345678901234567','IM006-CBN-3','DP','1',''],
  ]);
});

test('reference-imported Cry Later logs B2C units from SKU Item Type and skips packaging', async ({ beam: page }) => {
  const reference=await openReference(page);
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-profile.json',import.meta.url).pathname);
  await confirmProfileImport(page);
  await expect(reference.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url).pathname);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.getByRole('button',{name:'B2C',exact:true}).click();
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#returnIntakeMode').click();
  const scan=page.locator('#returnIntakeScan'),target=page.locator('#returnIntakeTarget'),notice=page.locator('#returnIntakeNotice');
  await enterScan(scan,'9003-0099-7199');
  await expect(target).toContainText('상품 바코드 스캔');
  await enterScan(scan,'CLB00801');
  await enterScan(scan,'CLPKG0001');
  await expect(target).toContainText('상품 바코드 스캔');
  await enterScan(scan,'CLB00801');
  await expect(notice).toContainText('입고 기록 완료');
  await expect(target).toContainText('반송장번호 스캔');
  await leaveFinishedLauncher(page,{next:true,result:'입고 기록 완료'});
  await expect(scan).toBeFocused();
  const history=page.locator('#returnIntakeHistory');
  const disclosure=history.locator(':scope > summary');
  const stored=history.locator('#returnIntakeLog > details').filter({hasText:/9003-?0099-?7199/});
  await expect(stored.locator('summary')).toBeVisible();
  await disclosure.click();
  await expect(stored.locator('summary')).toBeHidden();
  await disclosure.click();
  await stored.locator('summary').click();
  await expect(stored.locator('li')).toHaveCount(2);
  await expect(stored.locator('li').first()).toContainText('CLB00801');
  await expect(history).not.toContainText('CLPKG0001');
  await expect(stored.locator('li time').first()).toHaveAttribute('datetime',/T\d{2}:\d{2}:\d{2}/);
});

test('reference-imported Cry Later links the right repeat-customer order by phone and items', async ({ beam: page }) => {
  const reference = await openReference(page);
  await chooseReference(page, reference, new URL('../../src/features/examples/cry-later-profile.json', import.meta.url).pathname);
  await confirmProfileImport(page);
  await expect(reference.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  await chooseReference(page, reference, new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url).pathname);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  const query=page.locator('#beamQuery');
  await query.fill('9003-0070-7070');
  await page.locator('#beamStart').click();
  await page.getByRole('button', { name: '파일 열기', exact: true }).click();
  const original=page.locator('#returnOriginalSearch');
  await expect(original).toHaveText('원주문 CL-OC-0070');
  await original.click();
  await expect(page.locator('#returnOriginalLinked')).toContainText('전화번호·고객명·상품 수량 일치로 자동 연결');
  await expect(page.locator('#returnOriginalDialog')).not.toContainText('555-0101');
  await page.locator('#returnOriginalClose').click();
  await page.getByRole('button', { name: '선택한 주문 검수 시작' }).click();
  await page.locator('#receiptToggle').click();
  await expect(page.locator('#returnOriginalFolder')).toHaveText('원주문 CL-OC-0070');
});

test('explicit Settings reconnect accepts new case mapping while retaining Outbound scans', async ({ beam: page }) => {
  const order = 'CL-OB-DEMO-TRY';
  const raw = {
    name: 'Cry-Later-Demo.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await readFile(new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url)),
  };
  const profile = {
    name: 'Cry-Later-Profile.json',
    mimeType: 'application/json',
    buffer: await readFile(new URL('../../src/features/examples/cry-later-profile.json', import.meta.url)),
  };
  const earlier = JSON.parse(profile.buffer);
  const mapping = earlier.profiles[earlier.active];
  mapping.name = 'Fictional earlier mapping';
  for (const field of ['verificationUnit', 'unitsPerCase', 'caseBarcode']) delete mapping.cartonMappings.outbound.headers[field];
  delete mapping.file.sku.headerNames.unitsPerCase;

  async function loadProfile(dialog, file) {
    await chooseReference(page, dialog, file);
    const confirmation = profileImportDialog(page);
    await expect(confirmation).toBeVisible();
    const message = await confirmation.innerText();
    await confirmProfileImport(page);
    await expect(dialog.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
    return message;
  }
  async function openOrderCarton(box) {
    await goBeamHome(page);
    await openCartons(page, 'Outbound');
    await chooseOutboundCarton(page, order, box);
  }

  let reference = await openReference(page);
  await loadProfile(reference, { ...profile, name: 'earlier-mapping.json', buffer: Buffer.from(JSON.stringify(earlier)) });
  await chooseReference(page, reference, raw);
  const status = page.locator('#beamRawAnnounce');
  await expect(status).toHaveText('기준 데이터 연결 완료');
  await expect(status).not.toContainText('출고는 이전 기준 데이터를 사용해요.');
  await openOrderCarton('TRY-01');
  const scan = page.locator('#cartonScan');
  const count = page.locator('#cartonCount');
  const fullCase = page.locator('#cartonScanCase');
  const unitNote = page.locator('#cartonScanUnitNote');
  await enterScan(scan, 'CLB00101');
  await expect(count).toContainText('정상 1 / 전체 예정 12');

  reference = await openReference(page);
  const importMessage=await loadProfile(reference,profile);
  expect(importMessage).toContain('기존 프로필을 유지');
  expect(importMessage).toContain('연결된 RAW와 검수 기록은 바뀌지 않아요');
  await expect(count).toContainText('정상 1 / 전체 예정 12');
  const retry = reference.getByRole('button', { name: '이 프로필로 다시 연결: Cry-Later-Demo.xlsx' });
  await expect(retry).toHaveAttribute('title', '현재 프로필: Cry Later · Demo · Full case');
  await retry.click();
  await expect(status).toHaveText('기준 데이터 연결 완료');
  await expect(page.getByRole('dialog', { name: 'RAW에 사용할 프로필' })).toBeHidden();
  await openOrderCarton('TRY-02');
  await expect(scan).toBeEnabled();
  await expect(fullCase).toBeEnabled();

  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-01"]').click();
  await expect(count).toContainText('정상 1 / 전체 예정 12');
  await page.locator('#cartonUndo').click();
  await expect(count).toContainText('정상 0 / 전체 예정 12');
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-02"]').click();
  await expect(fullCase).toBeEnabled();
  await fullCase.click();
  await enterScan(scan, 'CLCASE00110');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-03"]').click();
  await expect(scan).toBeEnabled();
  await expect(fullCase).toBeEnabled();
  await fullCase.click();
  await expect(unitNote).toBeHidden();
});

test('Cry Later Help guides piece scans, case labels, and catalog SKU packs', async ({ beam: page }) => {
  const help = await openHelp(page);
  const exercise = help.locator('#cryLaterCaseExercise');
  await exercise.getByText('출고 FULL 박스 연습', { exact: true }).click();
  await expect(exercise).toContainText('CL-OB-DEMO-TRY');
  await expect(exercise).toContainText('CLCASE00110');
  await help.getByRole('button', { name: demoButtonName }).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await goBeamHome(page);
  await openCartons(page, 'Outbound');

  const field = page.locator('#cartonScan');
  const each = page.locator('#cartonScanEach');
  const fullCase = page.locator('#cartonScanCase');
  const count = page.locator('#cartonCount');
  const details = page.locator('#outboundOrderCoverage');
  const orderTotal = page.locator('#outboundOrderQuantity');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-01');
  await expect(details).not.toHaveAttribute('open');
  await expect(orderTotal).toBeHidden();
  await page.locator('#beamContextToggle').press('Space');
  await expect(orderTotal).toBeVisible();
  await expect(each).toHaveAttribute('aria-pressed', 'true');
  await expect(fullCase).toBeEnabled();
  await enterScan(field, 'CLB00101');
  await expect(count).toContainText('정상 1 / 전체 예정 12');
  await enterScan(field, 'CLB00201');
  await expect(count).toContainText('정상 2 / 전체 예정 12');
  await expect(orderTotal).toContainText('정상 2 / 전체 예정 32');

  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-02"]').click();
  await expect(details).not.toHaveAttribute('open');
  await expect(orderTotal).toBeHidden();
  await details.locator('summary').press('Enter');
  await expect(fullCase).toBeEnabled();
  await enterScan(field, 'CLCASE00110');
  await expect(page.locator('#cartonFeedback')).toContainText('FULL 박스 모드로 바꿔');
  await expect(count).toContainText('정상 0 / 전체 예정 10');
  await fullCase.click();
  await enterScan(field, 'CLB00101');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await page.locator('#cartonUndo').click();
  await enterScan(field, 'CLCASE00110');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await expect(orderTotal).toContainText('정상 12 / 전체 예정 32');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  await page.locator('#cartonUndo').click();
  await expect(count).toContainText('정상 0 / 전체 예정 10');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(0);

  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-03"]').click();
  await expect(each).toHaveAttribute('aria-pressed', 'true');
  await expect(fullCase).toBeEnabled();
  await enterScan(field, 'CLB00101');
  await expect(count).toContainText('정상 1 / 전체 예정 10');
  await page.locator('#cartonUndo').click();
  await fullCase.click();
  await enterScan(field, 'RO001-BLK-IT46');
  const history=page.locator('#cartonHistory');
  await expect(history.locator('.sheet-qty b')).toHaveText('10');
  await history.getByRole('button',{name:/박스당 수량 수정/}).click();
  const edit=history.getByRole('textbox',{name:'박스당 수량'});
  await expect(edit).toHaveValue('10');
  await edit.fill('2');
  await edit.press('Enter');
  await expect(count).toContainText('정상 2 / 전체 예정 10');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#language').click();
  await page.locator('#helpLauncher').click();
  const english = page.locator('#cryLaterCaseExercise');
  await expect(english.getByText('Outbound full-case exercise')).toBeVisible();
  await expect(english).toContainText('One scan adds 10 units');
  await expect(english).toContainText('uses its catalog pack size');
});

test('Cry Later asset failure leaves existing work and mapping intact', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  await enterScan(page.locator('#barcode'), '0012345678901');
  await installFixtureProfile(page);
  const profileBefore = await savedProfile(page);
  await page.route(demoAsset, route => route.abort());

  const help = await openHelp(page);
  await help.getByRole('button', { name: demoButtonName }).click();
  await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러오지 못했습니다. 현재 작업은 유지됩니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  expect(await savedProfile(page)).toBe(profileBefore);
});

test('Closing Help during Cry Later loading cancels the pending example', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  await enterScan(page.locator('#barcode'), '0012345678901');
  const profileBefore = await savedProfile(page);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const requested = page.waitForRequest(demoAsset);
  await page.route(demoAsset, async route => {
    await pending;
    await route.continue();
  });

  const help = await openHelp(page);
  try {
    await help.getByRole('button', { name: demoButtonName }).click();
    await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
    await requested;
    await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러오는 중…');
    await help.getByRole('button', { name: '닫기', exact: true }).click();
  } finally {
    release();
  }
  await expect(page.locator('#demo')).toBeEnabled();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  expect(await savedProfile(page)).toBe(profileBefore);
  await openHelp(page);
  await expect(page.locator('#demoStatus')).toBeHidden();
});

test('UX-35/36 unified Outbound search finds DAS orders, restores its selected receipt, and keeps eligibility by workflow', async ({beam:page})=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await goBeamHome(page);
  await openCartons(page,'Outbound');
  await expect(page.getByRole('button',{name:'단일 오더',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'DAS',exact:true})).toHaveCount(0);
  await expect(page.locator('#availabilityToggle')).toHaveAttribute('aria-checked','true');
  const query=page.getByRole('searchbox',{name:'주문 식별자 · 박스 라벨 · 매장명 · DAS'});
  await expect(query).toHaveCount(1);
  await query.fill('CL-DAS-0001');
  await query.press('Enter');
  const center=page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]');
  await expect(center.locator('.beam-file-position')).toHaveText('1 / 4');
  await expect(page.locator('.outbound-carton')).toHaveCount(0);
  await center.press('Enter');
  const dialog=page.locator('.outbound-ticket-dialog');
  for(let step=0;step<4&&!(await dialog.getByRole('heading').textContent()).includes('CL-SHIP-B2C-0002');step++){
    await dialog.getByRole('button',{name:'다음 영수증'}).click();
  }
  const slip=page.getByRole('button',{name:/^CL-SHIP-B2C-0002 BOX 01 ·/});
  await slip.click();
  await expect(page.locator('#cartonCurrent')).toHaveText('CL-SHIP-B2C-0002 BOX 01');
  await expect(page.locator('#cartonSheet .inspection-sheet-tab')).toHaveCount(0);
  await expect(page.locator('#cartonOrderDetails')).toContainText('DAS · CL-DAS-0001');
  const emptyLast=page.locator('#cartonLastItem').getByText('아직 스캔한 상품이 없어요.',{exact:true});
  await expect(emptyLast).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  const dock=page.locator('#cartonScanForm'),scan=page.locator('#cartonScan');
  await expect(dock).toHaveCSS('position','fixed');
  await scan.focus();
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>425});
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('#cartonWorkspace')).toHaveAttribute('data-scan-keyboard','');
  await expect.poll(async()=>{const box=await dock.boundingBox();return box.y+box.height;}).toBeCloseTo(418,0);
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>innerHeight});
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.setViewportSize({width:1440,height:900});
  const code=await page.locator('#cartonRows .primary-code').first().innerText();
  await enterScan(page.locator('#cartonScan'),code);
  await expect(emptyLast).toBeHidden();
  await expect(page.locator('#cartonLastLocation')).toBeVisible();
  await page.locator('#availabilityToggle').click();
  await expect(page.locator('#cartonLastLocation')).toBeHidden();
  await page.locator('#cartonUndo').click();
  await expect(emptyLast).toBeVisible();
  await page.locator('#cartonBack').click();
  await expect(center).toBeFocused();
  await center.press('Enter');
  await expect(slip).toBeVisible();
  await dialog.getByRole('button',{name:'닫기'}).click();
  await goBeamHome(page);
  await expect(page.locator('#availabilityToggle')).toHaveAttribute('aria-checked','false');
});

for(const automatic of [false,true])test(automatic?'single original order links on the receipt without a click and stays unlinked after undo':'original outbound lookup joins distinct tracking and contact clues in the receipt and inspection',async({beam:page})=>{
 const {zip}=await import('../fixtures/scan-workload.mjs');
 const entries={
  raw:{sheet:'Return fixture', mapping:{receipt:'R',returnChannel:'Segment',returnTracking:'Return Waybill',originalTracking:'Upstream Waybill',customerAddress:'Ship To',customerPhone:'Contact',customerName:'Buyer',barcode:'Item',sku:'Item Code',name:'Name',qty:'Units',seller:'Store'},rows:[
   ['RET-F1','B2B','7777-1234-5678','0012-3456-7890','77 Fiction Road, Unit 2','01023456789','Fictional Customer','0001234567890','SKU-A','Field jacket','1','Fictional Store']]},
  phoneOrders:{sheet:'Shipment fixture',mapping:{id:'O',originalTracking:'Picked Waybill',address:'Destination',phone:'Delivery Contact',customerName:'Receiver',barcode:'Product Barcode',sku:'SKU',name:'Product'},rows:[
   ['OUT-F1','X001234567890X','77 Fiction Road Unit 2','+82 10 2345 6789','fictional customer','0001234567890','SKU-A','Field jacket'],
   ['OUT-F2','001299999990','77 Fiction Road Unit 12','01023456789','Fictional Customer','0001234567890','SKU-A','Field jacket'],
   ['OUT-F3','400000012340','88 Fiction Road Unit 5','','Other Customer','0001234567890','SKU-A','Field jacket']]},
 };
 if(automatic){
  // Two different returned products, each counted once, from an original order of four units.
  entries.raw.rows.push([...entries.raw.rows[0].slice(0,7),'0001234567891','SKU-B','Field top','1','Fictional Store']);
  entries.phoneOrders.mapping.qty='Shipped Units';
  entries.phoneOrders.rows.splice(1,1);
  entries.phoneOrders.rows.forEach(row=>row.push('1'));
  for(const [code,sku,name] of [['0001234567891','SKU-B','Field top'],['0001234567892','SKU-C','Field coat'],['0001234567893','SKU-D','Field boots']]){
   entries.phoneOrders.rows.push([...entries.phoneOrders.rows[0].slice(0,5),code,sku,name,'1']);
  }
 }
 const file={};
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',related='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const specs=Object.entries(entries).map(([kind,v],i)=>{
  const header=Object.values(v.mapping),id=i+1;
  file[kind]={version:1,kind,sheetName:v.sheet,headerNames:v.mapping,signature:[...header].sort(),...(kind==='raw'?{returnChannelReviewed:true,returnChannelValues:{b2b:['B2B'],b2c:['B2C'],exact:true}}:{})};
  const data=[header,...v.rows];
  return {id,name:v.sheet,xml:`<worksheet xmlns="${ns}"><sheetData>${data.map((row,n)=>`<row r="${n+1}">${row.map((value,c)=>`<c r="${String.fromCharCode(65+c)}${n+1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`};
 });
 const workbook=zip({
  'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${related}"><sheets>${specs.map(s=>`<sheet name="${s.name}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${specs.map(s=>`<Relationship Id="rId${s.id}" Type="${related}/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')}</Relationships>`,
  ...Object.fromEntries(specs.map(s=>[`xl/worksheets/sheet${s.id}.xml`,s.xml])),
 });
 const reference=await openReference(page);
 await chooseReference(page,reference,{name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,active:'fixture',profiles:{fixture:{name:'Fixture',file,paste:{}}}}))});
  await confirmProfileImport(page);
 await expect(reference.locator('[data-reference-kind=profile] strong')).toHaveText('Fixture');
 await chooseReference(page,reference,{name:'fixture.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbook});
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 const search=page.locator('#beamQuery');
 await search.fill('7777-1234-5678');await page.locator('#beamStart').click();await page.locator('#beamStart').click();
 const action=page.locator('#returnOriginalSearch');
 const dialog=page.locator('#returnOriginalDialog'),results=dialog.locator('#phoneOrderResults');
 if(automatic){
  const partial='원주문 OUT-F1 · 4 EA 중 2 EA 부분반품';
  await expect(action).toHaveText(partial);
  await action.click();
  await expect(dialog.locator('#returnOriginalLinked')).toContainText('전화번호·고객명·상품 수량 일치로 자동 연결');
  await expect(dialog).not.toContainText('Fictional Customer');
  await page.locator('#returnOriginalClose').click();
  await page.locator('#beamStart').click();
  await page.locator('#receiptToggle').click();
  await expect(page.locator('#returnOriginalFolder')).toHaveText(partial);
  await page.locator('#beamFolderReceiptClose').click();
  await page.locator('#receiptBarcode').click();
  await expect(page.locator('#returnOriginalBarcode')).toHaveText(partial);
  await page.locator('#returnOriginalBarcode').click();
  await dialog.getByRole('button',{name:'연결 해제',exact:true}).click();
  await expect(page.locator('#returnOriginalBarcode')).toHaveText('원주문 찾기');
  await page.locator('#receiptBarcodeClose').click();
  await page.locator('#receiptToggle').click();
  await expect(page.locator('#returnOriginalFolder')).toHaveText('원주문 찾기');
  await page.locator('#returnOriginalFolder').click();
  await expect(results.locator('li')).toHaveCount(1);
  await expect(dialog.getByRole('button',{name:'원주문 연결: OUT-F1',exact:true})).toBeVisible();
  return;
 }
 await expect(action).toHaveText('원주문 찾기');
 await action.click();
 await expect(results.locator('li').first()).toContainText('OUT-F1');
 await expect(results.locator('li').first()).toContainText('원운송장 · 전화번호 · 배송 주소');
 await expect(results).not.toContainText('77 Fiction Road');
 const input=dialog.locator('#returnOriginalTracking');
 await input.fill('4000-0001-2340');await input.press('Enter');
 await expect(results.locator('li')).toHaveCount(1);
 await expect(results.locator('li')).toContainText('OUT-F3');
 await input.fill('7777-1234-5678');await input.press('Enter');
 await expect(results).toContainText('일치하는 출고 이력이 없어요');
 await input.fill('0012-3456-7890');await input.press('Enter');
 await dialog.getByRole('button',{name:'원주문 연결: OUT-F1',exact:true}).click();
 await expect(page.locator('#returnOriginalSearch')).toHaveText('원주문 OUT-F1');
 await page.locator('#beamStart').click();
 await page.locator('#receiptToggle').click();
 await expect(page.locator('#returnOriginalFolder')).toHaveText('원주문 OUT-F1');
 await page.locator('#beamFolderReceiptClose').click();
 await page.locator('#receiptBarcode').click();
 await expect(page.locator('#returnOriginalBarcode')).toHaveText('원주문 OUT-F1');
 await page.locator('#returnOriginalBarcode').click();
 await dialog.getByRole('button',{name:'연결 해제',exact:true}).click();
 await expect(page.locator('#returnOriginalBarcode')).toBeFocused();
 await expect(page.locator('#returnOriginalBarcode')).toHaveText('원주문 찾기');
});

test('switching from the bundled example to the same RAW preserves active Returns scans',async({beam:page})=>{
 const profile=await openReference(page);
 await chooseReference(page,profile,new URL('../../src/features/examples/cry-later-profile.json',import.meta.url).pathname);
 await confirmProfileImport(page);
 await profile.getByRole('button',{name:'닫기',exact:true}).click();
 const help=await openHelp(page);
 await help.getByRole('button',{name:demoButtonName}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('#beamQuery').fill('0003-0001-7001');
 await page.locator('#beamQuery').press('Enter');
 await enterScan(page.locator('#barcode'),'CLB00602');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(1);
 const before=await page.locator('#lastScannedSku').textContent();
 const reference=await openReference(page);
 await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url).pathname);
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await expect(page.locator('#beamQuery')).toBeVisible();
 await page.locator('#beamQuery').fill('0003-0001-7001');
 await page.locator('#beamQuery').press('Enter');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(1);
 await expect(page.locator('#scanActivity .inspection-product-meta')).toContainText('CLB00602');
 await enterScan(page.locator('#barcode'),'CLB00602');
 await expect(page.locator('#lastScannedSku')).toHaveText(before);
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(2);
});
