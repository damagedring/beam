import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chooseOutboundCarton, enterScan, loadCartons, openCartons, test } from './beam-fixture.mjs';
import { zip } from '../fixtures/scan-workload.mjs';

const originalMapping = {
  '주문 식별자': 'A · Intake ID',
  '외부 주문 식별자': 'B · Public Ref',
  'B2B/B2C 구분 열': 'C · Segment',
  '반송장번호 (선택)': 'D · Waybill',
  '상품 바코드': 'E · Item barcode',
  '상품 코드': 'F · Item code',
  상품명: 'G · Item title',
  '예정 수량': 'H · Units planned',
  매장명: 'I · Shop',
  '고객명 · 조회용 (선택)': 'J · Recipient',
};

const annexMapping = {
  '예정 수량': 'A · Annex units',
  매장명: 'B · Annex shop',
  '주문 식별자': 'C · Annex key',
  '상품 코드': 'D · Annex code',
  상품명: 'E · Annex title',
  '상품 바코드': 'F · Annex barcode',
  '반송장번호 (선택)': 'G · Annex waybill',
};

const wholesaleBarcode = '0012345678901';
const wholesaleTracking = '0011-2233-4455';
const searchStatus = page => page.locator('#beamSearchStatus');
const columnDialog = page => page.getByRole('dialog', { name: 'Return ASN · 열 연결' });
const mapConfirm = dialog => dialog.getByRole('button', { name: '연결 확인' });

async function referenceSettings(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '기준 데이터', exact: true }).click();
  return page.getByRole('dialog', { name: '기준 데이터' });
}

async function chooseReferenceFile(page, settings, file) {
  const chooser = page.waitForEvent('filechooser');
  await settings.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
  await (await chooser).setFiles(file);
}

async function chooseWorkbook(page, name, mode = 'replace') {
  const settings = await referenceSettings(page);
  await settings.getByRole('combobox', { name: '예정 자료 적용' }).selectOption(mode);
  const path = fileURLToPath(new URL('../fixtures/reference-' + name + '.xlsx', import.meta.url));
  await chooseReferenceFile(page, settings, path);
}

async function mapWorkbook(page, sheet, fields) {
  const sheets = page.getByRole('dialog', { name: '시트 연결' });
  const role = sheets.getByRole('combobox', { name: 'Return ASN' });
  await expect(role).toBeFocused();
  await role.selectOption({ label: sheet });
  await mapConfirm(sheets).click();
  const columns = columnDialog(page);
  const header = columns.getByRole('combobox', { name: '헤더 행' });
  await expect(header).toBeFocused();
  await header.selectOption('1');
  for (const [name, label] of Object.entries(fields)) {
    await columns.getByRole('combobox', { name, exact: true }).selectOption({ label });
  }
  return columns;
}

async function expectImported(page) {
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

async function importOriginal(page) {
  await page.getByRole('button', { name: /Returns/ }).click();
  await chooseWorkbook(page, 'original');
  const columns = await mapWorkbook(page, 'Fictional Returns', originalMapping);
  await columns.getByRole('textbox', { name: 'B2B 원본 값' }).fill('WHOLE');
  await columns.getByRole('textbox', { name: 'B2C 원본 값' }).fill('HOME');
  await mapConfirm(columns).click();
  await expectImported(page);
}

async function exportProfiles(page) {
  const settings = await referenceSettings(page);
  const exportButton = settings.getByRole('button', { name: 'JSON 내보내기' });
  if (!await exportButton.isVisible()) await settings.getByText('연결 프로필 관리', { exact: true }).click();
  const download = page.waitForEvent('download');
  await exportButton.click();
  const file = await download;
  const profiles = JSON.parse((await buffer(await file.createReadStream())).toString());
  await settings.getByRole('button', { name: '닫기', exact: true }).click();
  return profiles;
}

async function enterInspection(page, value) {
  const query = page.locator('#beamQuery');
  await query.fill(value);
  await query.press('Enter');
  await page.getByRole('button', { name: '파일 열기', exact: true }).click();
  await page.getByRole('button', { name: '선택한 주문 검수 시작' }).click();
  await expect(page.locator('#barcode')).toBeFocused();
}

const profileImportDialog = page => page.getByRole('dialog', { name: '프로필 가져오기' });
const confirmProfileImport = page => profileImportDialog(page).getByRole('button', { name: '불러오기', exact: true }).click();

test('UX-19 Outbound without reference data shows one temporary top notice', async ({ beam: page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.clock.install();
  await openCartons(page, 'Outbound');
  const strip=page.locator('#beamNoticeStrip'),message='기준 데이터 연결이 필요해요';
  await expect(strip).toBeVisible();
  await expect(strip.locator('.beam-notice-face').first()).toHaveText(message);
  await expect(page.locator('#cartonSource')).toBeEmpty();
  await expect(page.locator('#cartonSearchNote')).toBeHidden();
  await expect(page.locator('#cartonQuery')).toBeDisabled();
  await expect(page.locator('#cartonFileButton')).toBeHidden();
  await expect(page.locator('#cartonWorkspace #outboundDemandButton')).toHaveCount(0);
  await page.clock.fastForward(8000);
  await expect(strip).toBeHidden();
  await page.locator('#outboundSearchModes [data-outbound-kind=das]').click();
  await expect(strip).toBeHidden();
  await expect(page.locator('#cartonSource')).toBeEmpty();
});

test('UX-19 Outbound file controls live in Reference Data and still connect picking results', async ({ beam: page }) => {
  await openCartons(page,'Outbound');
  const settings=await referenceSettings(page);
  await expect(settings.locator('#openWorkbook')).toBeVisible();
  await settings.locator('#dataManualDetails summary').click();
  await expect(settings.getByRole('button',{name:'출고 주문 자료 연결'})).toBeVisible();
  const chooser=page.waitForEvent('filechooser');
  await settings.getByRole('button',{name:'피킹 결과 연결'}).click();
  await (await chooser).setFiles(fileURLToPath(new URL('../fixtures/cartons.xlsx',import.meta.url)));
  const mapping=page.locator('#cartonImportDialog');
  await expect(mapping).toBeVisible();
  await mapping.locator('select').selectOption({label:'Outbound Carton'});
  await page.locator('#cartonImportApply').click();
  await expect(mapping.locator('.mapping-fields')).toBeVisible();
  await page.locator('#cartonImportApply').click();
  await expect(mapping).toBeHidden();
  await settings.getByRole('button',{name:'닫기',exact:true}).click();
  await expect(page.locator('#cartonQuery')).toBeEnabled();
  await expect(page.locator('#outboundReceiptHost')).toBeVisible();
  await expect(page.locator('#cartonFileButton')).toBeHidden();
});

test('UX-02 Profile import works on a touch viewport even when native confirmation is unavailable', async ({ beam: page, context }) => {
  await page.setViewportSize({width:390,height:844});
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await page.evaluate(() => { window.confirm = () => false; });
  const settings = await referenceSettings(page);
  const profile = fileURLToPath(new URL('../../src/features/examples/cry-later-profile.json', import.meta.url));
  const stored = () => page.evaluate(() => localStorage.getItem('logistics-local-mapping-v1'));
  const before = await stored();
  await chooseReferenceFile(page, settings, profile);
  const confirmation = profileImportDialog(page);
  await expect(confirmation.getByRole('button', {name:'취소',exact:true})).toBeFocused();
  expect(await stored()).toBe(before);
  await page.keyboard.press('Escape');
  await expect(settings.locator('.profile-storage-note')).toContainText('가져오기를 취소했어요');
  expect(await stored()).toBe(before);
  await chooseReferenceFile(page, settings, profile);
  await confirmProfileImport(page);
  await expect(settings.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  expect(await stored()).not.toBe(before);
});

test('UX-02 Reference Data imports a selected JSON and RAW together, regardless of selection order', async ({ beam: page }) => {
  await page.getByRole('button', { name: /Returns/ }).click();
  const settings = await referenceSettings(page);
  const workbook = fileURLToPath(new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url));
  const profile = fileURLToPath(new URL('../../src/features/examples/cry-later-profile.json', import.meta.url));
  await chooseReferenceFile(page, settings, [workbook, profile]);
  const confirmation = profileImportDialog(page);
  await expect(confirmation).toContainText('새 프로필로 선택한 RAW');
  await confirmProfileImport(page);
  await expectImported(page);
  const source = await referenceSettings(page);
  for (const kind of ['profile','raw']) {
    const pair=source.locator('[data-reference-kind='+kind+']');
    await expect(pair).toHaveAttribute('data-origin','device');
    await expect(pair.locator('.reference-origin')).toHaveText('이 기기');
  }
  await expect(source.locator('[data-reference-kind=raw] strong')).toHaveText('cry-later-demo.xlsx');
  await expect(source).toHaveCSS('backdrop-filter','blur(14px) saturate(0.72)');
  await page.setViewportSize({width:320,height:800});
  expect(await source.locator('.reference-file-pair').evaluateAll(rows=>rows.every(row=>row.scrollWidth===row.clientWidth))).toBe(true);
});

test('UX-02 Reference Data does not import RAW when its paired profile is cancelled or invalid', async ({ beam: page }) => {
  await page.getByRole('button', { name: /Returns/ }).click();
  const settings = await referenceSettings(page);
  const workbook = fileURLToPath(new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url));
  const profile = fileURLToPath(new URL('../../src/features/examples/cry-later-profile.json', import.meta.url));
  await chooseReferenceFile(page, settings, [workbook, profile]);
  await profileImportDialog(page).getByRole('button',{name:'취소',exact:true}).click();
  const storageNote = settings.locator('.profile-storage-note');
  await expect(storageNote).toContainText('가져오기를 취소했어요');
  await expect(page.locator('#beamRawAnnounce')).toBeEmpty();
  await chooseReferenceFile(page, settings, [{name:'cry-later-demo.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await readFile(workbook)}, {
    name: 'not-a-profile.json', mimeType: 'application/json', buffer: Buffer.from('{}'),
  }]);
  await expect(storageNote).toContainText('PROFILE-FORMAT');
  await expect(page.locator('#beamRawAnnounce')).toBeEmpty();
  await expect(settings).toBeVisible();
});

test('UX-03 paired import preserves the current RAW and saved profiles if RAW fails or mapping is cancelled', async ({ beam: page }) => {
  await importOriginal(page);
  const old = await exportProfiles(page);
  old.profiles.backup = {name:'Backup profile',file:{},paste:{}};
  const json = (value,name) => ({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  const connect = async files => {
    const dialog = await referenceSettings(page);
    await chooseReferenceFile(page,dialog,files);
    await confirmProfileImport(page);
    return dialog;
  };
  const setup = await connect([json(old,'two-profiles.json')]);
  await expect(setup.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  await setup.getByRole('button',{name:'닫기',exact:true}).click();
  const stored = () => page.evaluate(() => localStorage.getItem('logistics-local-mapping-v1'));
  const before = await stored();
  const unmapped = {version:1,active:'newProfile',profiles:{newProfile:{name:'New staging profile',file:{},paste:{}}}};
  const pair = book => [book,json(unmapped,'new-profile.json')];
  const xlsx = (name,buffer) => ({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await connect(pair(xlsx('corrupt.xlsx',Buffer.from('broken workbook'))));
  await expect(page.locator('#beamRawMessage')).toContainText('[RAW-READ]');
  expect(await stored()).toBe(before);
  await page.locator('#beamQuery').fill('Juniper Supply');
  await expect(page.getByRole('button',{name:/Juniper Supply · 주문 1/})).toBeVisible();
  const other = await readFile(new URL('../fixtures/reference-new-schema.xlsx',import.meta.url));
  await connect(pair(xlsx('another.xlsx',other)));
  const sheets = page.getByRole('dialog',{name:'시트 연결'});
  await expect(sheets.getByText('현재 프로필 New staging profile')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#beamRawMessage')).toContainText('[MAP-CANCEL]');
  expect(await stored()).toBe(before);
  await page.locator('#beamQuery').fill('Juniper Supply');
  await expect(page.getByRole('button',{name:/Juniper Supply · 주문 1/})).toBeVisible();
  await page.reload();
  const saved = await exportProfiles(page);
  expect(saved).toEqual(JSON.parse(before));
});

test('UX-02 saved Returns mapping reconnects reordered headers and a moved header row', async ({ beam: page }) => {
  await importOriginal(page);
  await page.reload();
  await page.getByRole('button', { name: /Returns/ }).click();
  await chooseWorkbook(page, 'reordered');
  await expectImported(page);

  await enterInspection(page, wholesaleTracking);
  await enterScan(page.locator('#barcode'), wholesaleBarcode);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*7/);
  await expect(page.locator('#lastname')).toHaveText('Canvas tote revised');
  const profiles = await exportProfiles(page);
  expect(Object.values(profiles.profiles).map(profile => profile.name)).toEqual(['reference-original']);
  expect(profiles.profiles[profiles.active].file.raw.headerNames).toMatchObject({
    receipt: 'Intake ID', qty: 'Units planned', barcode: 'Item barcode', returnChannel: 'Segment',
    customerName: 'Recipient',
  });
});

test('UX-03 Escape cancels pending mapping without applying data and a new schema preserves the first profile', async ({ beam: page }) => {
  await importOriginal(page);
  const originalProfiles = await exportProfiles(page);

  await chooseWorkbook(page, 'new-schema');
  const pending = await mapWorkbook(page, 'Fictional Annex', annexMapping);
  await page.keyboard.press('Escape');
  await expect(pending).toBeHidden();
  await expect(page.locator('#beamRawMessage')).toContainText('[MAP-CANCEL]');
  await expect(page.locator('#beamQuery')).toBeFocused();
  await expect(searchStatus(page)).toHaveText('전체 반품 주문 · 1');
  await page.locator('#beamQuery').fill('Juniper Supply');
  await expect(page.getByRole('button', { name: /Juniper Supply · 주문 1/ })).toBeVisible();
  expect(await exportProfiles(page)).toEqual(originalProfiles);

  await chooseWorkbook(page, 'new-schema');
  await mapConfirm(await mapWorkbook(page, 'Fictional Annex', annexMapping)).click();
  await expectImported(page);
  await page.locator('#beamQuery').fill('Gamma Annex');
  await expect(page.getByRole('button', { name: /Gamma Annex · 주문 1/ })).toBeVisible();

  const profiles = await exportProfiles(page);
  expect(profiles.active).not.toBe(originalProfiles.active);
  expect(Object.keys(profiles.profiles)).toHaveLength(2);
  expect(profiles.profiles[originalProfiles.active]).toEqual(originalProfiles.profiles[originalProfiles.active]);
  expect(profiles.profiles[profiles.active]).toMatchObject({
    name: 'reference-new-schema', file: { raw: { sheetName: 'Fictional Annex', headerNames: { receipt: 'Annex key' } } },
  });

  await chooseWorkbook(page, 'reordered');
  const sheets = page.getByRole('dialog', { name: '시트 연결' });
  await sheets.getByRole('button', { name: '다른 프로필 사용' }).click();
  const settings = page.getByRole('dialog', { name: '기준 데이터' });
  const retry = settings.getByRole('button', { name: '이 프로필로 다시 연결: reference-reordered.xlsx' });
  await expect(settings).toBeVisible();

  await chooseReferenceFile(page, settings, {
    name: 'saved-return-profile.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(originalProfiles)),
  });
  await expect(profileImportDialog(page)).toContainText('현재 프로필 목록을 가져온 목록으로 바꿀까요?');
  await confirmProfileImport(page);
  await expect(retry).toBeFocused();
  await expect(settings.locator('#profileShelf .profile-storage-note')).toHaveText('프로필 적용 완료 · 저장된 Excel 시트 1개');
  await retry.click();
  await expectImported(page);
  await page.locator('#beamQuery').fill('Juniper Supply');
  await expect(page.getByRole('button', { name: /Juniper Supply · 주문 1/ })).toBeVisible();
});

test('UX-04 append rejects overlapping orders and replacement reuses the existing inspection work', async ({ beam: page }) => {
  await importOriginal(page);
  await enterInspection(page, wholesaleTracking);
  await enterScan(page.locator('#barcode'), wholesaleBarcode);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');

  await chooseWorkbook(page, 'reordered', 'append');
  await expect(page.locator('#beamRawMessage')).toContainText('[RAW-APPLY]');
  await expect(page.locator('#dialogNotice')).toContainText('기존 오더 키가 겹칩니다.');
  await enterInspection(page, wholesaleTracking);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);

  await chooseWorkbook(page, 'append', 'append');
  await expectImported(page);
  await page.locator('#beamQuery').fill('Alder Goods');
  await expect(page.getByRole('button', { name: /Alder Goods · 주문 1/ })).toBeVisible();
  await enterInspection(page, wholesaleTracking);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);

  await chooseWorkbook(page, 'reordered');
  await expectImported(page);
  await page.locator('#beamQuery').fill('Alder Goods');
  await expect(page.locator('#beamEmptyTitle')).toHaveText('일치하는 반품 주문이 없어요');
  await enterInspection(page, wholesaleTracking);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*7/);
  await expect(page.locator('#scanActivitySection [data-cell-state]')).toHaveCount(1);
});

test('Returns reopens a saved ASN against refreshed quantities, without re-importing the old RAW', async ({ beam: page }) => {
  test.setTimeout(90_000);
  await importOriginal(page);
  await enterInspection(page, wholesaleTracking);
  await enterScan(page.locator('#barcode'), wholesaleBarcode);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');

  await page.reload();
  await chooseWorkbook(page, 'reordered');
  await expectImported(page);
  await expect(page.locator('#beamRecoverDraft')).toBeVisible();
  await page.locator('#beamRecoverDraft').click();
  await expect(page.locator('#barcode')).toBeFocused();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*7/);
  await expect(page.locator('#scanActivitySection [data-cell-state]')).toHaveCount(1);
  await enterScan(page.locator('#barcode'), wholesaleBarcode);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/2\s*\/\s*7/);
});

test('UX-04 a delayed settings close after workbook import preserves search focus', async ({ beam: page }) => {
  await importOriginal(page);
  await page.locator('#dataDialog').evaluate(dialog => {
    // Deliver the native close notification after the fast import rejects.
    dialog.addEventListener('close', event => {
      event.stopImmediatePropagation();
      window.deliverFixtureSettingsClose = () => dialog.dispatchEvent(new Event('close'));
    }, { capture: true, once: true });
  });
  await chooseWorkbook(page, 'reordered', 'append');
  await expect(page.locator('#beamRawMessage')).toContainText('[RAW-APPLY]');
  await expect.poll(() => page.evaluate(() => typeof window.deliverFixtureSettingsClose)).toBe('function');

  const query = page.locator('#beamQuery');
  await expect(query).toBeFocused();
  await page.evaluate(() => window.deliverFixtureSettingsClose());
  await expect(query).toBeFocused();

  const settings = await referenceSettings(page);
  await settings.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
});

test('UX-04 reference fingerprint completion preserves a focused draft in the settings dialog', async ({ beam: page }) => {
  // Hold the result of a real WebCrypto call at the browser API boundary.
  await page.addInitScript(() => {
    const digest = SubtleCrypto.prototype.digest;
    SubtleCrypto.prototype.digest = async function (algorithm, bytes) {
      const result = await digest.call(this, algorithm, bytes);
      if (new TextDecoder().decode(bytes).includes('REF-WHOLESALE') && !window.resumeFixtureFingerprint) {
        await new Promise(resolve => { window.resumeFixtureFingerprint = resolve; });
      }
      return result;
    };
  });
  await page.reload();
  await importOriginal(page);
  await enterInspection(page, wholesaleTracking);
  await enterScan(page.locator('#barcode'), wholesaleBarcode);
  const confirmation = page.locator('#confirmInspection');
  await expect(confirmation).toBeDisabled();
  await expect(page.locator('#confirmHint')).toContainText('기준 데이터 확인을 준비');
  await expect.poll(() => page.evaluate(() => typeof window.resumeFixtureFingerprint)).toBe('function');

  const settings = await referenceSettings(page);
  await settings.getByText('자료별 추가 · 붙여넣기', { exact: true }).click();
  await settings.getByRole('button', { name: '반품 예정 자료 추가' }).click();
  const draft = settings.getByRole('textbox', { name: '또는 데이터 붙여넣기' });
  await draft.fill('Synthetic draft awaiting review');
  await expect(draft).toBeFocused();
  await page.evaluate(() => window.resumeFixtureFingerprint());
  await expect(confirmation).toBeEnabled();
  await expect(settings).toBeVisible();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('Synthetic draft awaiting review');
});

test('UX-05 B2B uses store names and B2C uses customer names and preserves tracking ambiguity', async ({ beam: page }) => {
  await importOriginal(page);
  const query = page.locator('#beamQuery');
  await expect(query).toHaveAccessibleName('매장명 / 반송장번호 / 외부 주문 ID');
  await query.fill('Mina Example');
  await expect(page.locator('#beamEmptyTitle')).toHaveText('일치하는 반품 주문이 없어요');
  await query.fill('Juniper Supply');
  await expect(page.getByRole('button', { name: /Juniper Supply · 주문 1/ })).toBeVisible();
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  await expect(query).toHaveAccessibleName('고객명 / 반송장번호 / 외부 주문 ID');
  await expect(query).toBeFocused();
  await expect(page.locator('#beamEmptyTitle')).toHaveText('일치하는 반품 주문이 없어요');
  await query.fill('Mina Example');
  await expect(page.getByRole('button', { name: /Mina Example.*HOME-RETURN-18/ })).toBeVisible();

  await query.fill('3344556677');
  await query.press('Enter');
  await expect(searchStatus(page)).toContainText('일치하는 번호가 없어요. 고객명으로 검색해 보세요.');
  await query.fill('００３３ ４４５５–６６７７');
  await expect(searchStatus(page)).toHaveText('검색 결과 2건');
  await query.press('Enter');
  await expect(page.getByRole('button', { name: '파일 열기', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Mina Example.*HOME-RETURN-18/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Mira Example · 주문 1/ })).toBeVisible();
  await expect(page.locator('#barcode')).toBeHidden();
});

test('combined import reports an invalid picking refresh without losing the previous carton or scan', async ({beam: page}) => {
  await loadCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
  await page.locator('#beamHomeBack').click();
  const current=page.locator('.beam-home-word[aria-current=true]');
  for(let i=0;i<4&&(await current.getAttribute('id'))!=='beamHomeReturns';i++)await current.press('ArrowRight');
  await expect(current).toHaveAttribute('id','beamHomeReturns');
  await current.press('Enter');

  const settings = await referenceSettings(page);
  await chooseReferenceFile(page,settings,invalidPickingWorkbook());
  const columns=await mapWorkbook(page,'Fictional Annex',annexMapping);
  await mapConfirm(columns).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('출고는 이전 기준 데이터를 사용해요.');
  await page.locator('#beamQuery').fill('Gamma Annex');
  await expect(page.getByRole('button',{name:/Gamma Annex · 주문 1/})).toBeVisible();

  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonSource')).toHaveText('이 작업의 시트에서 읽을 수 없는 값이 있어요. · 이전 기준 파일 사용 중: cartons.xlsx');
  await expect(page.locator('#cartonMapButton')).toBeVisible();
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
});

test('the same invalid picking sheet without a previous source never enables outbound search', async ({beam: page}) => {
  await page.getByRole('button',{name:/Returns/}).click();
  await chooseReferenceFile(page,await referenceSettings(page),invalidPickingWorkbook());
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  await expectImported(page);

  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonSource')).toHaveText('이 작업의 시트에서 읽을 수 없는 값이 있어요.');
  await expect(page.locator('#cartonSearchButton')).toBeDisabled();
  await expect(page.locator('#cartonMapButton')).toBeVisible();
});

test('combined RAW manual carton mapping reads its own SKU pack size and restores completed FULL scans', async ({beam: page}) => {
  const workbook=invalidPickingWorkbook({
    pickingName:'Custom Picking Export',
    picking:[
      ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store','Verification Unit','Units per Case','Case Barcode'],
      ['CASE-ORDER','CASE-CARTON','0001234567890','SKU-A','Fictional article','10','Gamma Annex','CASE','','CASE-10'],
      ['CASE-ORDER','CONFLICT-CARTON','0001234567890','SKU-A','Fictional article','10','Gamma Annex','CASE','1','CASE-5'],
      ['CASE-ORDER','MIXED-CARTON','0001234567890','SKU-A','Fictional article','4','Gamma Annex','CASE','1','CASE-4-A'],
      ['CASE-ORDER','MIXED-CARTON','SKU-B-CODE','SKU-B','Second article','4','Gamma Annex','EACH','',''],
    ],
    catalog:[
      ['Product Barcode','SKU','Product Name','Units per Case'],
      ['0001234567890','SKU-A','Fictional article','10'],
    ],
  });
  async function connect() {
    await page.getByRole('button',{name:/Returns/}).click();
    await chooseReferenceFile(page,await referenceSettings(page),workbook);
  }
  await connect();
  await page.getByRole('combobox',{name:'SKU Master'}).selectOption({label:'Product Catalog'});
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  const catalog=page.getByRole('dialog',{name:'SKU Master · 열 연결'});
  await catalog.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
  for(const [name,label] of [
    ['상품 바코드','A · Product Barcode'],['상품 코드','B · SKU'],['상품명','C · Product Name'],['박스당 수량 (선택)','D · Units per Case'],
  ])await catalog.getByRole('combobox',{name,exact:true}).selectOption({label});
  await mapConfirm(catalog).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');

  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await page.locator('#cartonMapButton').click();
  const dialog=page.locator('#cartonImportDialog');
  await dialog.locator('select').selectOption({label:'Custom Picking Export'});
  await page.locator('#cartonImportApply').click();
  await expect(dialog.locator('.mapping-fields')).toBeVisible();
  await page.locator('#cartonImportApply').click();

  await chooseOutboundCarton(page,'CASE-ORDER','CONFLICT-CARTON');
  await page.setViewportSize({width:390,height:844});
  const scan=page.locator('#cartonScan'),full=page.locator('#cartonScanCase');
  const count=page.locator('#cartonCount'),history=page.locator('#cartonHistory');
  const units=history.getByRole('textbox',{name:'박스당 수량',exact:true});
  const enterUnits=async value=>{await units.fill(value);await units.press('Enter');};
  await expect(scan).toBeEnabled();
  await expect(full).toBeEnabled();
  await expect(page.locator('#cartonScanForm').getByLabel('박스당 수량')).toHaveCount(0);
  await full.click();
  await expect(page.locator('#cartonScanUnitNote')).toContainText('스캔 후 표시');
  await enterScan(scan,'0001234567890');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await history.getByRole('button',{name:'박스당 수량 수정 · SKU-A'}).click();
  await expect(units).toBeFocused();
  await expect(units).toHaveValue('10');
  await enterUnits('0');
  await expect(units).toHaveAttribute('aria-invalid','true');
  await enterUnits('4');
  await expect(scan).toBeFocused();
  await expect(count).toContainText('정상 4 / 전체 예정 10');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +4 EA');
  await enterScan(scan,'CASE-5');
  await enterUnits('5');
  await expect(count).toContainText('정상 9 / 전체 예정 10');
  await history.getByRole('button',{name:'박스당 수량 수정 · SKU-A'}).first().click();
  await enterUnits('5');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await page.locator('#cartonFinish').click();
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton').filter({hasText:'CASE-CARTON'}).click();
  await page.locator('#cartonScanCase').click();
  await enterScan(scan,'SKU-A');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(page.locator('#cartonScanUnitNote')).toContainText('박스당 수량 · 10 EA');
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
  await page.locator('#cartonFinish').click();
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect(page.locator('#cartonFinish')).toBeDisabled();
  await page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js',document.baseURI));
    const completion = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    const recovery = createIndexedRecoveryStore();
    await completion.write({ key: 'sandbox-expired', revision: 'v1', completedAt: '2000-01-01T00:00:00Z' }, null);
    await recovery.write({ key: 'sandbox-unrelated-recovery', revision: 'fixture' }, null);
  });

  await page.reload();
  await connect();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonMapButton')).toBeHidden();
  await chooseOutboundCarton(page,'CASE-ORDER','CASE-CARTON');
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
  await expect(page.locator('#cartonScan')).toBeDisabled();
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="CONFLICT-CARTON"]').click();
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await expect(scan).toBeDisabled();
  await expect(history.getByRole('button',{name:/박스당 수량 수정/})).toHaveCount(0);
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(2);
  const readDatabases = () => page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js',document.baseURI));
    const recovery = createIndexedRecoveryStore();
    const completion = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    return {
      expired: await completion.read('sandbox-expired'),
      saved: await completion.hasDraft(entry => entry.kind !== 'draft-receipt'),
      recovery: (await recovery.read('sandbox-unrelated-recovery'))?.revision,
    };
  });
  expect(await readDatabases()).toEqual({ expired: null, saved: true, recovery: 'fixture' });
  const settingsButton = page.getByRole('button', { name: 'Settings' });
  const launcher = page.getByRole('button', { name: '검수 완료 기록 관리' });
  const completionsDialog = page.getByRole('dialog', { name: '검수 완료 기록' });
  await settingsButton.click();
  await launcher.click();
  await expect(completionsDialog).toContainText('30일');
  await expect(completionsDialog.getByRole('button', { name: '취소' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settingsButton).toBeFocused();
  expect(await readDatabases()).toMatchObject({ saved: true, recovery: 'fixture' });
  await settingsButton.click();
  await launcher.click();
  await completionsDialog.getByRole('button', { name: '이 브라우저 기록 지우기' }).click();
  await expect(completionsDialog).toBeHidden();
  await expect(settingsButton).toBeFocused();
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
  expect(await readDatabases()).toEqual({ expired: null, saved: false, recovery: 'fixture' });
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="MIXED-CARTON"]').click();
  await full.click();
  await enterScan(scan,'0001234567890');
  await history.getByRole('button',{name:'박스당 수량 수정 · SKU-A'}).click();
  await expect(units).toHaveValue('10');
  await enterUnits('4');
  await expect(count).toContainText('정상 4 / 전체 예정 8');
  await enterScan(scan,'SKU-B-CODE');
  await expect(count).toContainText('정상 4 / 전체 예정 8');
  await expect(units).toBeFocused();
  await enterUnits('4');
  await expect(count).toContainText('정상 8 / 전체 예정 8');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +4 EA');
  await expect(history.locator('[data-result]')).toHaveCount(2);
  const boxCount=page.locator('#cartonInnerBoxCount'),each=page.locator('#cartonScanEach');
  await expect(boxCount).toContainText('작은 박스 2개 · FULL 2 + 낱개 묶음 0');
  await each.click();
  await enterScan(scan,'[');
  await expect(boxCount).toContainText('01 열림');
  await expect(full).toBeDisabled();
  await expect(page.locator('#cartonFinish')).toBeDisabled();
  await enterScan(scan,'[');
  await expect(page.locator('#cartonFeedback')).toContainText('이미 열려');
  await enterScan(scan,'SKU-B-CODE');
  await expect(history).toContainText('작은 박스 01');
  await enterScan(scan,']');
  await expect(boxCount).toHaveText('작은 박스 3개 · FULL 2 + 낱개 묶음 1');
  await expect(count).toContainText('정상 8 + 초과 1 / 전체 예정 8');
  await enterScan(scan,'SKU-B-CODE');
  await expect(boxCount).toHaveText('작은 박스 3개 · FULL 2 + 낱개 묶음 1');
  await page.locator('#cartonUndo').click();
  await page.locator('#cartonUndo').click();
  await expect(boxCount).toHaveText('작은 박스 2개 · FULL 2 + 낱개 묶음 0');
  await enterScan(scan,'[');
  await expect(boxCount).toContainText('02 열림');
  await enterScan(scan,']');
  await expect(boxCount).toHaveText('작은 박스 2개 · FULL 2 + 낱개 묶음 0');

});

function invalidPickingWorkbook({pickingName="Picking Results",picking,catalog}={}) {
  const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationship='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheets=[
    ['Fictional Annex', [
      ['Synthetic combined import'],
      ['Annex units','Annex shop','Annex key','Annex code','Annex title','Annex barcode','Annex waybill'],
      ['2','Gamma Annex','ANNEX-1','SKU-A','Fictional article','0001234567890','1234567890'],
    ]],
    [pickingName, picking??[
      ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store'],
      ['NEW-ORDER','NEW-CARTON','0001234567890','SKU-A','Fictional article','not a quantity','Gamma Annex'],
    ]],
  ];
  if(catalog)sheets.push(['Product Catalog',catalog]);
  const sheetXml=rows=>`<worksheet xmlns="${spreadsheet}"><sheetData>${rows.map((values,i)=>
    `<row r="${i+1}">${values.map((value,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`
  ).join('')}</sheetData></worksheet>`;
  return {name:catalog?'synthetic-case-reference.xlsx':'synthetic-partial-refresh.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
    'xl/workbook.xml':`<workbook xmlns="${spreadsheet}" xmlns:r="${relationship}"><sheets>${sheets.map(([name],i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${relationship}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(sheets.map(([,rows],i)=>[`xl/worksheets/sheet${i+1}.xml`,sheetXml(rows)])),
  })};
}
