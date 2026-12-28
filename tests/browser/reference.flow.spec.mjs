import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { goBeamHome, clickReceiptAction, chooseOutboundCarton, enterScan, loadCartons, openCartons, returnsInspection, test } from './beam-fixture.mjs';
import { annexMapping, chooseReferenceFile, combinedWorkbook, expectImported, mapConfirm, mapWorkbook, referenceSettings } from './reference-fixture.mjs';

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

const wholesaleBarcode = '0012345678901';
const wholesaleTracking = '0011-2233-4455';
const searchStatus = page => page.locator('#beamSearchStatus');
async function chooseWorkbook(page, name, mode = 'replace') {
  const settings = await referenceSettings(page);
  await settings.getByRole('combobox', { name: '예정 자료 적용' }).selectOption(mode);
  const path = fileURLToPath(new URL('../fixtures/reference-' + name + '.xlsx', import.meta.url));
  await chooseReferenceFile(page, settings, path);
}

async function importOriginal(page) {
  await page.locator('#beamCommandBrowse').click();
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
  await expect(page.locator('#orderTabs [aria-current=true]')).toHaveCount(1);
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
  await expect(page.locator('#outboundSearchModes')).toHaveCount(0);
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
  await page.locator('#beamCommandBrowse').click();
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
  await page.locator('#beamCommandBrowse').click();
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
  await page.locator('#beamCommandBrowse').click();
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
  const pairing = page.getByRole('dialog', { name: 'RAW에 사용할 프로필' });
  await pairing.getByRole('combobox', { name: '사용할 프로필' }).selectOption(profiles.active);
  await pairing.getByRole('button', { name: '이 프로필로 연결' }).click();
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
  await expect(profileImportDialog(page)).toContainText('기존 프로필을 유지하고 선택한 프로필을 추가할까요?');
  await confirmProfileImport(page);
  await expect(retry).toBeFocused();
  await expect(settings.locator('#profileShelf .profile-storage-note')).toHaveText('프로필 적용 완료 · 저장된 Excel 시트 1개');
  await retry.click();
  const retryPairing=page.getByRole('dialog',{name:'RAW에 사용할 프로필'});
  if(await retryPairing.isVisible()){
   await retryPairing.getByRole('combobox',{name:'사용할 프로필'}).selectOption(originalProfiles.active);
   await retryPairing.getByRole('button',{name:'이 프로필로 연결'}).click();
  }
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
  // The rejected import stays in the original inspection, rather than routing through search.
  await expect(page.locator('#barcode')).toBeVisible();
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
  await expect(query).toHaveAccessibleName('고객명 / 전화번호 / 반송장번호 / 원송장번호 / 원주문번호 / 외부 주문 ID');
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
  await goBeamHome(page);
  await page.locator('#beamCommandBrowse').click();

  const settings = await referenceSettings(page);
  await chooseReferenceFile(page,settings,combinedWorkbook());
  const columns=await mapWorkbook(page,'Fictional Annex',annexMapping);
  await mapConfirm(columns).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('출고는 이전 기준 데이터를 사용해요.');
  await page.locator('#beamQuery').fill('Gamma Annex');
  await expect(page.getByRole('button',{name:/Gamma Annex · 주문 1/})).toBeVisible();

  await goBeamHome(page);
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonSource')).toHaveText('이 작업의 시트에서 읽을 수 없는 값이 있어요. · 이전 기준 파일 사용 중');
  await expect(page.locator('#cartonMapButton')).toBeVisible();
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
});

test('the same invalid picking sheet without a previous source never enables outbound search', async ({beam: page}) => {
  await page.locator('#beamCommandBrowse').click();
  await chooseReferenceFile(page,await referenceSettings(page),combinedWorkbook());
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  await expectImported(page);

  await goBeamHome(page);
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonSource')).toHaveText('이 작업의 시트에서 읽을 수 없는 값이 있어요.');
  await expect(page.locator('#cartonQuery')).toBeDisabled();
  await expect(page.locator('#cartonMapButton')).toBeVisible();
});

test('combined RAW manual carton mapping reads its own SKU pack size and restores completed FULL scans', async ({beam: page}) => {
  const workbook=combinedWorkbook({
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
    await page.locator('#beamCommandBrowse').click();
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

  await goBeamHome(page);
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
  await expect(page.locator('#cartonScanUnitNote')).toBeHidden();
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
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await leaveFinishedLauncher(page);
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton').filter({hasText:'CASE-CARTON'}).click();
  await page.locator('#cartonScanCase').click();
  await enterScan(scan,'SKU-A');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(page.locator('#cartonScanUnitNote')).toContainText('박스당 수량 · 10 EA');
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
  await clickReceiptAction(page,'#cartonFinish');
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
  await goBeamHome(page);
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
      // Opening a scope can recreate a run pointer; it isn't a completed inspection.
      saved: await completion.hasDraft(entry => ['["inspection-record",','["inspection-summary",']
        .some(prefix=>String(entry.key).startsWith(prefix))),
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
  const pins=page.locator('#cartonHistoryPanel').getByRole('region',{name:'고정된 스캔',exact:true});
  const held=pins.locator('tr[data-sequence-row]:has([data-cell-state=excess])');
  await expect(held).toHaveCount(1);
  const scanId=await held.getAttribute('data-return-scan-event');
  await held.getByRole('button',{name:'박스당 수량 수정 · SKU-A'}).click();
  const pinnedUnits=pins.getByRole('textbox',{name:'박스당 수량',exact:true});
  await expect(pinnedUnits).toHaveValue('10');
  await pinnedUnits.fill('4');await pinnedUnits.press('Enter');
  await expect(pins).toBeHidden();
  await expect(history.locator('[data-return-scan-event="'+scanId+'"]')).toContainText('4EA');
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
  await expect(pins.locator('tr:has([data-cell-state=excess])')).toContainText('작은 박스 01');
  await expect(history).not.toContainText('작은 박스 01');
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

test('UX-02 profile export/edit/reimport updates the same local identity without asking to reconnect unchanged RAW',async({beam:page})=>{
 await importOriginal(page);
 const before=await exportProfiles(page),id=before.active,profile=before.profiles[id];
 expect(profile.lineage).toMatch(/^[0-9a-f-]{36}$/);
 const modified=structuredClone(before);
 modified.profiles[id].physicalGrades=[{code:'QA',condition:'SELLABLE'}];
 const settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,{name:'edited-profile.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(modified))});
 await expect(profileImportDialog(page)).toContainText('같은 프로필을 업데이트할까요?');
 await confirmProfileImport(page);
 await expect(settings.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
 await expect(settings.locator('#retryCombinedWorkbook')).toBeHidden();
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 expect(stored.active).toBe(id);expect(Object.keys(stored.profiles)).toEqual(Object.keys(before.profiles));
 expect(stored.profiles[id].lineage).toBe(profile.lineage);
 expect(stored.profiles[id].physicalGrades).toEqual(modified.profiles[id].physicalGrades);
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('#beamQuery').fill('Juniper Supply');
 await expect(page.getByRole('button',{name:/Juniper Supply · 주문 1/})).toBeVisible();
});
for(const workflow of ['Outbound','Inventory'])test('UX-03 '+workflow+' reload reconnects exact saved sheet and columns without modal',async({beam:page})=>{
 await loadCartons(page,workflow);
 await page.reload();
 await openCartons(page,workflow);
 const dialogs=page.locator('#cartonImportDialog[open]');
 await page.locator('#cartonFile').setInputFiles(fileURLToPath(new URL('../fixtures/cartons.xlsx',import.meta.url)));
 await expect(page.locator('#cartonQuery')).toBeEnabled({timeout:60000});
 await expect(dialogs).toHaveCount(0);
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 expect(stored.profiles[stored.active].cartonMappings[workflow.toLowerCase()].sheet).toBe(workflow+' Carton');
});

test('UX-02 duplicate profile deletion is recoverable and does not remove connected work or resurrect extra copies',async({beam:page})=>{
 await importOriginal(page);
 const before=await exportProfiles(page),id=before.active,profile=before.profiles[id];
 const duplicate={version:1,active:'copy2',profiles:{copy2:{...profile,lineage:'44444444-4444-4444-8444-444444444444'}}};
 const bytes={name:'duplicate.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(duplicate))};
 let settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,bytes);await confirmProfileImport(page);
 await expect(settings.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
 const profileList=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 const copyId=profileList.active;
 expect(copyId).not.toBe(id);expect(profileList.profiles[copyId].name).toContain('(2)');
 if(!await settings.locator('#archiveProfileButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#archiveProfileButton').click();
 const remove=page.getByRole('dialog',{name:'프로필 삭제'});
 await expect(remove).toContainText('나중에 복원');
 await remove.getByRole('button',{name:'삭제',exact:true}).click();
 await expect(settings.locator('.profile-storage-note')).toContainText('목록에서 삭제');
 await expect(settings.locator('#retryCombinedWorkbook')).toBeHidden();
 const archived=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 expect(archived.active).toBe(id);expect(archived.profiles[copyId].archived).toBe(true);
 expect(archived.profiles[copyId].lineage).toBe(duplicate.profiles.copy2.lineage);
 await expect(settings.locator('#archiveProfileButton')).toBeDisabled();
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('#beamQuery').fill('Juniper Supply');
 await expect(page.getByRole('button',{name:/Juniper Supply · 주문 1/})).toBeVisible();
 const exported=await exportProfiles(page);
 expect(Object.keys(exported.profiles)).toEqual([id]);
 settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,bytes);
 await expect(profileImportDialog(page)).toContainText('삭제한 기존 프로필을 복원');
 await confirmProfileImport(page);
 await expect(settings.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
 const restored=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 expect(restored.active).toBe(copyId);expect(restored.profiles[copyId].archived).toBeUndefined();
 expect(Object.keys(restored.profiles)).toHaveLength(2);
 // The dedicated restore action also keeps the original local key without activating another work.
 await settings.locator('#archiveProfileButton').click();
 await page.getByRole('dialog',{name:'프로필 삭제'}).getByRole('button',{name:'삭제',exact:true}).click();
 await expect(settings.locator('.profile-storage-note')).toContainText('목록에서 삭제');
 await settings.locator('#restoreProfileButton').click();
 const restore=page.getByRole('dialog',{name:'삭제한 프로필 복원'});
 await restore.getByRole('button',{name:'복원',exact:true}).click();
 await expect(settings.locator('.profile-storage-note')).toContainText('프로필을 복원했어요');
 const restoredAgain=await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
 expect(restoredAgain.active).toBe(id);
 expect(restoredAgain.profiles[copyId].archived).toBeUndefined();
 expect(Object.keys(restoredAgain.profiles)).toHaveLength(2);
 // Switching back to the connected RAW profile must not let us hide it.
 if(!await settings.locator('#archiveProfileButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#archiveProfileButton').click();
 await expect(settings.locator('.profile-storage-note')).toContainText('현재 RAW와 연결된 프로필은 삭제할 수 없어요');
 await expect(page.getByRole('dialog',{name:'프로필 삭제'})).toBeHidden();
});

test('UX-02 compatible current profile survives byte-identical and reordered RAW without a choice',async({beam:page})=>{
 await importOriginal(page);
 const before=await exportProfiles(page),id=before.active;
 const multiple=structuredClone(before);
 multiple.profiles.another={...structuredClone(before.profiles[id]),name:'Other warehouse',lineage:'55555555-5555-4555-8555-555555555555'};
 let settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,{name:'profiles.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(multiple))});
 await confirmProfileImport(page);
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
 await chooseWorkbook(page,'original');await expectImported(page);
 await chooseWorkbook(page,'reordered');await expectImported(page);
 await expect(page.getByRole('dialog',{name:'RAW에 사용할 프로필'})).toBeHidden();
 const after=await exportProfiles(page);expect(after.active).toBe(id);expect(Object.keys(after.profiles).sort()).toEqual(Object.keys(multiple.profiles).sort());
 await page.locator('#beamQuery').fill('Juniper Supply');
 await expect(page.getByRole('button',{name:/Juniper Supply · 주문 1/})).toBeVisible();
});

async function setRecoveryLanding(page,primary,recovery){
 const settings=await referenceSettings(page);
 if(!await settings.locator('#workPreferencesButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#workPreferencesButton').click();
 const dialog=page.getByRole('dialog',{name:'기본 작업 및 복구 화면'});
 await expect(dialog).toBeVisible();
 await dialog.locator('#profilePrimaryWork').selectOption(primary);
 await dialog.locator('#profileRecoveryLanding').selectOption(recovery);
 await dialog.getByRole('button',{name:'저장',exact:true}).click();
 await expect(dialog).toBeHidden();
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
}
for(const primary of ['returns','outbound','inventory'])test('primary launcher recovery '+primary+' preserves original Returns work and scan identity',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const active=page.locator('#workTabs [aria-current=true]');
 const batch=await active.getAttribute('data-work-tab');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await setRecoveryLanding(page,primary,'primary');
 const exported=await exportProfiles(page);
 expect(exported.profiles[exported.active].workPreferences).toEqual({primary,recovery:'primary'});
 await page.reload();
 await expect(page.locator('[data-command-mode='+primary+']')).toHaveAttribute('aria-current','true');
 await page.locator('#beamRecoverDraft').click();
 await expect(page.locator('body')).toHaveAttribute('data-beam-view','home');
 await expect(page.locator('[data-command-mode='+primary+']')).toHaveAttribute('aria-current','true');
 await expect(page.locator('#beamHomeRecentList .beam-home-recent-row')).toHaveCount(1);
 await page.locator('#beamHomeRecentList .beam-home-recent-row').click();
 await expect(page.locator('#barcode')).toBeEditable();
 await expect(page.locator('#workTabs [aria-current=true]')).toHaveAttribute('data-work-tab',batch);
 await expect(page.locator('#actual')).toHaveText('1');
});
test('ask recovery landing: original or primary with no change to restored work',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const batch=await page.locator('#workTabs [aria-current=true]').getAttribute('data-work-tab');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await setRecoveryLanding(page,'inventory','ask');
 await page.reload();
 await page.locator('#beamRecoverDraft').click();
 const choice=page.getByRole('dialog',{name:'복구 후 이동할 화면'});
 await expect(choice).toBeVisible();
 await choice.getByRole('button',{name:'복구한 작업 계속',exact:true}).click();
 await expect(page.locator('#barcode')).toBeEditable();
 await expect(page.locator('#workTabs [aria-current=true]')).toHaveAttribute('data-work-tab',batch);
 await expect(page.locator('#actual')).toHaveText('1');
 await page.reload();await page.locator('#beamRecoverDraft').click();
 await choice.getByRole('button',{name:'기본 작업 런처 · 재고관리',exact:true}).click();
 await expect(page.locator('body')).toHaveAttribute('data-beam-view','home');
 await expect(page.locator('[data-command-mode=inventory]')).toHaveAttribute('aria-current','true');
 await page.locator('#beamHomeRecentList .beam-home-recent-row').click();
 await expect(page.locator('#workTabs [aria-current=true]')).toHaveAttribute('data-work-tab',batch);
 await expect(page.locator('#actual')).toHaveText('1');
});
test('legacy search trigger stays in top-left on home and work launcher and preserves action',async({beam:page})=>{
 for(const viewport of [{width:390,height:844},{width:1280,height:760}]){
  await page.setViewportSize(viewport);
  const browse=page.locator('#beamCommandBrowse'),bar=page.locator('.beam-command-bar');
  await expect(browse).toBeVisible();
  let b=await browse.boundingBox(),a=await bar.boundingBox();
  expect(b.x).toBeLessThanOrEqual(24);expect(b.y+b.height).toBeLessThanOrEqual(a.y+1);
 }
 await returnsInspection(page,{singleOrder:true});
 await page.locator('#beamBack').click();
 const browse=page.locator('#beamCommandBrowse');
 await expect(browse).toBeVisible();
 const b=await browse.boundingBox(),a=await page.locator('.beam-command-bar').boundingBox();
 expect(b.x).toBeLessThanOrEqual(24);expect(b.y+b.height).toBeLessThanOrEqual(a.y+1);
 await browse.click();await expect(page.locator('#beamQuery')).toBeVisible();
});

test('independent new-work action works without workflow selection on mobile and desktop',async({beam:page},info)=>{
 for(const view of [{width:390,height:844},{width:1280,height:760}]){
  await page.setViewportSize(view);
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   const create=page.locator('#beamCommandNewTask'),bar=page.locator('.beam-command-bar');
   await expect(create).toBeVisible();
   expect(await create.evaluate(el=>!!el.closest('.beam-command-bar'))).toBe(false);
   const b=await create.boundingBox(),a=await bar.boundingBox();
   expect(b.height).toBeGreaterThanOrEqual(44);expect(b.y).toBeGreaterThan(a.y+a.height);
   expect(b.x+b.width).toBeLessThanOrEqual(view.width);
   await page.evaluate(()=>document.fonts.ready);
   const balance=await page.evaluate(()=>{
    const word=document.querySelector('#beamHomeTitle>span'),mark=document.querySelector('#beamHomeTitle .beam-masthead-mark');
    const c=document.createElement('canvas').getContext('2d'),style=getComputedStyle(word);
    c.font=style.fontWeight+' '+style.fontSize+' Geist';const cap=c.measureText('B').actualBoundingBoxAscent;
    return {cap,symbol:mark.getBoundingClientRect().height};
   });
   expect(balance.cap/balance.symbol).toBeGreaterThan(.8);
   expect(balance.cap/balance.symbol).toBeLessThan(1.25);
   await page.screenshot({path:info.outputPath('launcher-'+view.width+'-'+theme+'.png')});
  }
 }
 await page.locator('#beamCommandChoose').click();
 await page.locator('[data-command-mode=outbound]').click();
 await page.locator('#beamCommandNewTask').click();
 await expect(page.locator('#returnAddDialog')).toBeVisible();
});
