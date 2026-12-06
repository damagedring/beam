import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { chooseOutboundCarton, enterScan, openCartons, returnsInspection, seedOtherPhysicalCounts, test } from './beam-fixture.mjs';

const demoAsset = '**/features/examples/cry-later-assets.js?*';
const demoButtonName = 'Cry Later 예제 체험';
const userProfile = {
  version: 1,
  active: 'fixture',
  profiles: {
    fixture: { name: 'Fictional saved profile', file: {}, paste: {}, locationRules: { eligibleTypes: ['RESERVE'], zoneSeparator: '' } },
  },
};

async function openHelp(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#helpLauncher').click();
  return page.getByRole('dialog', { name: '도움말 · 예제' });
}

async function openReference(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#dataLauncher').click();
  return page.getByRole('dialog', { name: '기준 데이터' });
}

async function chooseReference(page, dialog, file) {
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
  await (await chooser).setFiles(file);
}

const profileImportDialog = page => page.getByRole('dialog',{name:'프로필 가져오기'});
const confirmProfileImport = page => profileImportDialog(page).getByRole('button',{name:'불러오기',exact:true}).click();

async function installFixtureProfile(page) {
  const settings = await openReference(page);
  await chooseReference(page, settings, {
    name: 'fictional-profile.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(userProfile)),
  });
  await confirmProfileImport(page);
  await expect(settings.locator('[data-reference-kind=profile] strong')).toHaveText('Fictional saved profile');
  await settings.getByRole('button', { name: '닫기', exact: true }).click();
}

async function scanCryLaterOrder(page, { tracking, code, progress }) {
  const query = page.locator('#beamQuery');
  await query.fill(tracking);
  await query.press('Enter');
  const field = page.locator('#barcode');
  await expect(field).toBeFocused();
  await enterScan(field, code);
  await expect(page.locator('#lastScannedProgress')).toHaveText(progress);
}

function savedProfile(page) {
  return page.evaluate(() => localStorage.getItem('logistics-local-mapping-v1'));
}

test('Cry Later example loads fictional B2B and B2C orders and preserves the active saved profile', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  await enterScan(page.locator('#barcode'), '0012345678901');
  await installFixtureProfile(page);
  const profileBefore = await savedProfile(page);

  const help = await openHelp(page);
  page.once('dialog', dialog => dialog.dismiss());
  await help.getByRole('button', { name: demoButtonName }).click();
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  expect(await savedProfile(page)).toBe(profileBefore);

  const example = await openHelp(page);
  page.once('dialog', dialog => dialog.accept());
  await example.getByRole('button', { name: demoButtonName }).click();
  await expect(example.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await example.getByRole('button', { name: '닫기', exact: true }).click();
  await scanCryLaterOrder(page, { tracking: '0003-0001-7001', code: 'CLB00602', progress: /1\s*\/\s*6/ });
  expect(await savedProfile(page)).toBe(profileBefore);

  await page.locator('#beamBack').click();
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
  await seedOtherPhysicalCounts(page, 'Cry Later 홍대', 'CL-IM-06-02');
  await page.setViewportSize({width:390,height:720});
  await page.locator('#physicalReturnsLaunch').click();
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
    await expect(page.locator('#physicalRows .inspection-product-meta')).toContainText('CL-IM-06-02');
    await expect(page.locator('#physicalRows .physical-row > strong')).toHaveText(code+' · × '+count);
  }
  await page.locator('#physicalFinish').click();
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
    ['Cry Later 홍대','SEO-HD','00012345678901234567','CL-IM-06-02','A','2',''],
    ['Cry Later 홍대','SEO-HD','00012345678901234567','CL-IM-06-02','DP','1',''],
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
  await expect(scan).toBeFocused();
  const history=page.locator('#returnIntakeHistory');
  await history.locator(':scope > summary').click();
  await expect(history).toContainText(/9003-?0099-?7199/);
  const stored=history.locator('details').first();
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
    await page.locator('#beamHomeBack').click();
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
  await expect(count).toContainText('정상 1 / 전체 예정 5');

  reference = await openReference(page);
  expect(await loadProfile(reference, profile)).toContain('RAW를 다시 연결');
  const retry = reference.getByRole('button', { name: '이 프로필로 다시 연결: Cry-Later-Demo.xlsx' });
  await retry.click();
  await expect(status).not.toContainText('출고는 이전 기준 데이터를 사용해요.');
  await openOrderCarton('TRY-02');
  await expect(scan).toBeEnabled();
  await expect(fullCase).toBeEnabled();

  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="TRY-01"]').click();
  await expect(count).toContainText('정상 1 / 전체 예정 5');
  await page.locator('#cartonUndo').click();
  await expect(count).toContainText('정상 0 / 전체 예정 5');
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
  await page.locator('#beamHomeBack').click();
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
  await expect(count).toContainText('정상 1 / 전체 예정 5');
  await enterScan(field, 'CLB00201');
  await expect(count).toContainText('정상 2 / 전체 예정 5');
  await expect(orderTotal).toContainText('정상 2 / 전체 예정 17');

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
  await expect(orderTotal).toContainText('정상 12 / 전체 예정 17');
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
  await expect(count).toContainText('정상 1 / 전체 예정 2');
  await page.locator('#cartonUndo').click();
  await fullCase.click();
  await enterScan(field, 'CL-RO-01-01');
  const history=page.locator('#cartonHistory');
  await expect(history.locator('.sheet-qty b')).toHaveText('10');
  await history.getByRole('button',{name:/박스당 수량 수정/}).click();
  const edit=history.getByRole('textbox',{name:'박스당 수량'});
  await expect(edit).toHaveValue('10');
  await edit.fill('2');
  await edit.press('Enter');
  await expect(count).toContainText('정상 2 / 전체 예정 2');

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
  page.once('dialog', dialog => dialog.accept());
  await help.getByRole('button', { name: demoButtonName }).click();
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
  page.once('dialog', dialog => dialog.accept());
  try {
    await help.getByRole('button', { name: demoButtonName }).click();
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

test('Returns Location switch gates picking locations in the detail and comparison views', async ({beam:page})=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await scanCryLaterOrder(page,{tracking:'0003-0001-7001',code:'CLB00602',progress:/1\s*\/\s*6/});
  const toggle=page.locator('#availabilityToggle'),legacy=page.locator('#location');
  const comparison=page.locator('#rows'),putaway=page.locator('#overviewPutaway');
  const expectOff=async()=>{
    await expect(toggle).toHaveAttribute('aria-checked','false');
    await expect(legacy).toBeEmpty();
    await expect(comparison).not.toContainText('피킹 위치');
    await expect(putaway).toBeHidden();
  };
  await expect(comparison.locator('tr').first()).toBeAttached();
  await expectOff();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  await expect(legacy).toContainText('피킹 위치');
  await expect(comparison).toContainText('피킹 위치');
  const tile=putaway.locator('.picking-zone-group').first();
  await expect(tile.locator('.picking-loc').first()).toBeVisible();
  await expect(putaway).not.toContainText('Suggested Location');
  const route=putaway.locator('.picking-route');
  await expect(route.locator('.picking-route-pack')).toHaveText('[10 / FULL]');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
  const expectHorizontalRack=async()=>{
    const [pack,arrow,rack]=await Promise.all([route.locator('.picking-route-pack').boundingBox(),route.locator('svg').boundingBox(),tile.boundingBox()]);
    expect(pack.x+pack.width).toBeLessThan(arrow.x);
    expect(arrow.x+arrow.width).toBeLessThan(rack.x);
    expect(Math.abs(arrow.y+arrow.height/2-rack.y-rack.height/2)).toBeLessThan(2);
    if(page.viewportSize().width>760){
      const folder=page.locator('#lastScanned'),bounds=await folder.boundingBox();
      const shoulder=await folder.evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
      expect(rack.y).toBeCloseTo(bounds.y+shoulder,0);
      expect(rack.y+rack.height).toBeCloseTo(bounds.y+bounds.height,0);
    }else expect(Math.abs(rack.width-rack.height)).toBeLessThan(1);
  };
  await expectHorizontalRack();
  const heading=page.locator('#lastScanned .last-scanned-label');
  await expect(heading).toHaveText('Last Scanned');
  const brand=page.locator('#lastScannedBrand');
  await expect(brand).toBeVisible();
  const [caption, badge]=await Promise.all([heading.boundingBox(),brand.boundingBox()]);
  expect(badge.x).toBeCloseTo(caption.x,0);
  expect(badge.y).toBeGreaterThanOrEqual(caption.y+caption.height);
  await expect(tile).toHaveCSS('background-color','rgb(21, 21, 21)');
  await expect(tile.locator('strong')).toHaveCSS('color','rgb(255, 255, 255)');
  if(process.env.BEAM_LOCATION_CAPTURE)await page.screenshot({path:process.env.BEAM_LOCATION_CAPTURE+'-light.png'});
  await page.locator('#theme').click();
  await expect(tile).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(tile.locator('.picking-loc').first()).toHaveCSS('color','rgb(21, 21, 21)');
  await page.setViewportSize({width:390,height:844});
  await expect(tile).toBeVisible();
  await expectHorizontalRack();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  if(process.env.BEAM_LOCATION_CAPTURE)await page.screenshot({path:process.env.BEAM_LOCATION_CAPTURE+'-phone-dark.png'});
  await toggle.click();
  await expectOff();
});

test('unloaded Returns location data keeps its warning without a title or route', async ({beam:page})=>{
  await returnsInspection(page,{singleOrder:true});
  await enterScan(page.locator('#barcode'),'0012345678901');
  const toggle=page.locator('#availabilityToggle');
  await toggle.click();
  const putaway=page.locator('#overviewPutaway'),note=putaway.locator('.picking-note');
  await expect(putaway).not.toContainText('Suggested Location');
  await expect(putaway.locator('.picking-route')).toHaveCount(0);
  await expect(note).toHaveText('위치 자료를 불러오세요');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:860});
    await expect(note).toBeVisible();
    const [panel,empty]=await Promise.all([putaway.boundingBox(),note.boundingBox()]);
    expect(Math.abs(panel.x-empty.x)).toBeLessThan(2);
  }
});

test('UX-35/36 DAS groups assigned orders, restores its selected receipt, and keeps eligibility by workflow', async ({beam:page})=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await expect(page.getByRole('button',{name:'단일 오더',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#availabilityToggle')).toHaveAttribute('aria-checked','true');
  await page.getByRole('button',{name:'DAS',exact:true}).click();
  const query=page.locator('#cartonQuery');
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
  await expect(page.locator('#cartonLastLocation')).toBeVisible();
  await page.locator('#availabilityToggle').click();
  await expect(page.locator('#cartonLastLocation')).toBeHidden();
  await page.locator('#cartonBack').click();
  await expect(center).toBeFocused();
  await center.press('Enter');
  await expect(slip).toBeVisible();
  await dialog.getByRole('button',{name:'닫기'}).click();
  await page.locator('#beamHomeBack').click();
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

test('blind Returns uses the same rack card beside Last Scanned without an ASN', async ({beam:page},testInfo)=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalStore').fill('홍대');
  await page.getByRole('button',{name:'Cry Later 홍대',exact:true}).click();
  await page.locator('#physicalWaybill').fill('09912233445566');
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  const aside=page.locator('#physicalPutaway'),toggle=page.locator('#availabilityToggle'),field=page.locator('#physicalScan');
  await expect(toggle).toHaveAttribute('aria-checked','false');
  await enterScan(field,'CLB00602');
  await expect(page.locator('#physicalRecent tr')).toHaveCount(1);
  await expect(aside).toBeHidden();
  await toggle.click();
  const tile=aside.locator('.picking-zone-single');
  await expect(tile).toBeVisible();
  await expect(aside.locator('.picking-route-pack')).toHaveText('[10 / FULL]');
  await expect(aside).not.toContainText('Suggested Location');
  await expect(tile).toHaveCSS('background-color','rgb(21, 21, 21)');
  const [folder,desktopRack]=await Promise.all([page.locator('#physicalLast').boundingBox(),tile.boundingBox()]);
  const shoulder=await page.locator('#physicalLast').evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
  expect(desktopRack.y).toBeCloseTo(folder.y+shoulder,0);
  expect(desktopRack.y+desktopRack.height).toBeCloseTo(folder.y+folder.height,0);
  await page.screenshot({path:testInfo.outputPath('blind-rack-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#theme').click();
  await expect(tile).toHaveCSS('background-color','rgb(255, 255, 255)');
  const [heading,rack,arrow]=await Promise.all([
    page.locator('#physicalLast .last-scanned-label').boundingBox(),tile.boundingBox(),aside.locator('svg').boundingBox(),
  ]);
  expect(rack.x).toBeGreaterThan(heading.x);
  expect(Math.abs(rack.y-heading.y)).toBeLessThan(20);
  expect(arrow.x+arrow.width).toBeLessThan(rack.x);
  expect(Math.abs(rack.width-rack.height)).toBeLessThan(1);
  expect(rack.x+rack.width).toBeLessThanOrEqual(390);
  await page.screenshot({path:testInfo.outputPath('blind-rack-phone.png')});
  await enterScan(field,'UNKNOWN-FIXTURE');
  await expect(aside.locator('.picking-note')).toContainText('SKU');
  await expect(tile).toHaveCount(0);
  await page.locator('#physicalUndo').click();
  await expect(tile).toBeVisible();
  await toggle.click();
  await expect(aside).toBeHidden();
  await expect(page.locator('#physicalRecent tr')).toHaveCount(1);
});

test('blind Returns displays catalog identity for both Cry Later scan codes and a manual SKU',async({beam:page},info)=>{
  const reference=await openReference(page);
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-profile.json',import.meta.url).pathname);
  await confirmProfileImport(page);
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url).pathname);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.setViewportSize({width:390,height:844});
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalStore').fill('한남');
  await page.getByRole('button',{name:'Cry Later 한남',exact:true}).click();
  await page.locator('#physicalWaybill').fill('1234');
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  const scan=page.locator('#physicalScan');
  for(const [value,brand,name,sku,barcode] of [
    ['CLB00101','Sick Owens','Longline Button Coat','CL-RO-01-01','CLB00101'],
    ['CLB01101','Dust Archive Faction','Foldline Jacket','CL-PAF-11-01','CLB01101'],
    ['CL-PAF-11-01','Dust Archive Faction','Foldline Jacket','CL-PAF-11-01','CLB01101'],
  ]){
    await enterScan(scan,value);
    await expect(page.locator('#physicalLastBrand')).toHaveText(brand);
    await expect(page.locator('#physicalLastProduct')).toContainText(name);
    await expect(page.locator('#physicalLastSku')).toHaveText(sku);
    await expect(page.locator('#physicalLastBarcode')).toHaveText(barcode);
  }
  await page.screenshot({path:info.outputPath('blind-cry-later-last-scanned.png')});
  await enterScan(scan,'CLB1101');
  await expect(page.locator('#physicalLastProduct')).toHaveText('상품 정보 확인 필요');
  await expect(page.locator('#physicalLastBrand')).toBeHidden();
  await expect(page.locator('#physicalRecent tr').first()).toContainText('CLB1101');
});

test('a catalog brand stays legible inside the store-wide Returns warning', async ({beam:page},info)=>{
  await installFixtureProfile(page);
  const raw=[{receipt:'DEMO-ASN',seller:'Fiction Store',returnTracking:'1111-2222-3333',barcode:'0012345678901',
    sku:'SKU-PLAN',name:'Planned shirt',qty:3,returnChannel:'b2b'}];
  const sku=[{barcode:'0012345678999',sku:'SKU-EXTRA',name:'Unlisted shirt',brand:'Sample Studio'}];
  const loc=[{sku:'SKU-EXTRA',barcode:'0012345678999',warehouse:'W1',zone:'42',loc:'42-A-03',locationType:'RESERVE'},
    {sku:'SKU-EXTRA',barcode:'0012345678999',warehouse:'W1',zone:'43',loc:'43-B-02',locationType:'HOLD'}];
  await page.locator('#backup').setInputFiles({name:'fictional-brand.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc},scans:[]}))});
  const query=page.locator('#beamQuery');
  await expect(query).toBeVisible();
  await query.fill('1111-2222-3333');await query.press('Enter');
  const input=page.locator('#barcode'),badge=page.locator('#lastScannedBrand');
  await expect(input).toBeEnabled();
  await enterScan(input,'0012345678999');
  const card=page.locator('#lastScanned'),warning=page.locator('#lastScannedStoreWarning');
  await expect(warning).toHaveText('선택 매장 전체 ASN에 미등록');
  const row=page.locator('#rows tr[data-store-unregistered]'),recent=page.locator('#scanActivity tr[data-store-unregistered]');
  const rack=page.locator('#overviewPutaway');
  await expect(rack).toBeHidden();
  await page.locator('#availabilityToggle').click();
  await expect(rack.locator('.picking-loc')).toHaveText(['42-A-03']);
  await expect(page.locator('#lastScannedProgressGroup')).toBeHidden();
  await expect(row.locator('.store-unregistered-mark')).toHaveText('?');
  await expect(recent.locator('.sheet-status')).toHaveText('?');
  await expect(page.locator('#returnMixNotice')).toHaveAttribute('data-tone','neutral');
  await expect(badge).toHaveText('Sample Studio');
  for(const theme of ['light','dark']){
    if(theme==='dark')await page.locator('#theme').click();
    await expect(rack.locator('.picking-loc')).toBeVisible();
    const signal=theme==='light'?'rgb(232, 232, 232)':'rgb(48, 48, 48)';
    await expect(page.locator('#returnMixHint')).toHaveCSS('background-color',signal);
    await expect(row.locator('.results-delta')).toHaveCSS('background-color',signal);
    await expect(card).toHaveClass(/store-unregistered/);
    await expect(warning).toBeVisible();
    await expect(warning).toHaveCSS('background-color',signal);
    const glyph=row.locator('.store-unregistered-mark');
    await expect(glyph).toBeVisible();
    const [delta,mark]=await Promise.all([row.locator('.results-delta').boundingBox(),glyph.boundingBox()]);
    expect(mark.height).toBe(delta.height);
    expect(Math.abs(mark.y-delta.y)).toBeLessThanOrEqual(1);
    await expect(recent.locator('.status-symbol')).toHaveCSS('height','24px');
    await expect(recent.locator('.sheet-status')).toHaveCSS('background-color',signal);
    await expect(page.locator('#outsideDetails')).toHaveCSS('background-color',signal);
    await expect(badge).toHaveCSS('background-color',theme==='light'?'rgb(255, 255, 255)':'rgb(17, 17, 17)');
    await expect(badge).toHaveCSS('color',theme==='light'?'rgb(23, 23, 23)':'rgb(255, 255, 255)');
    await page.screenshot({path:info.outputPath('brand-alert-'+theme+'.png'),animations:'disabled'});
  }
  await page.setViewportSize({width:390,height:844});
  await expect(rack.locator('.picking-loc')).toBeVisible();
  await page.screenshot({path:info.outputPath('unregistered-rack-phone-dark.png'),animations:'disabled'});
  await enterScan(input,'0012345678988');
  await expect(rack.locator('.picking-loc')).toHaveCount(0);
  await expect(rack).toContainText('SKU 확인 필요');
  await page.locator('#undo').click();
  await expect(rack.locator('.picking-loc')).toHaveText(['42-A-03']);
  await page.locator('#availabilityToggle').click();
  await expect(rack).toBeHidden();
  await expect(warning).toBeVisible();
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
