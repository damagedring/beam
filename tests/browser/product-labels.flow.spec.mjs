import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { chooseOutboundCarton, enterScan, openCartons, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

test('Returns prints only the remaining copies of identified product barcodes', async ({ beam: page }, info) => {
  const line = { receipt: 'TEST-1', external: 'REF-1', seller: 'Fictional store', returnTracking: '1111-2222-3333' };
  const raw = [
    { ...line, barcode: '0012345678901', sku: 'SKU-A', name: 'Field jacket', qty: 3 },
    { ...line, barcode: '000124', sku: 'SKU-B', name: 'Field gloves', qty: 1 },
    { ...line, barcode: '', sku: 'SKU-AMBIGUOUS', name: 'Field boots', qty: 2 },
  ];
  const sku = [
    { sku: 'SKU-AMBIGUOUS', barcode: '000441', name: 'Field boots' },
    { sku: 'SKU-AMBIGUOUS', barcode: '000442', name: 'Field boots' },
  ];
  await page.locator('#backup').setInputFiles({ name: 'fictional-work.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, data: { raw, sku, loc: [] }, scans: [] })) });
  await openReturnsFixtureOrder(page);
  const scan = page.locator('#barcode');
  await enterScan(scan, '0012345678901');
  await enterScan(scan, '000124');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*1/);

  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await page.locator('#productLabelTrigger').click();
  const dialog = page.locator('#productLabelDialog');
  await expect(dialog.locator('#productLabelCount')).toHaveText('2장 · 1개 품목');
  await expect(dialog.locator('#productLabelStatus')).toContainText('SKU-AMBIGUOUS × 2');
  await expect(dialog.locator('#productLabelPreview .product-label-barcode')).toHaveText('0012345678901');
  await dialog.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);

  const report = page.locator('#printReport');
  await expect(report).toHaveAttribute('data-paper', 'product-label');
  await expect(report.locator('.product-label-barcode')).toHaveText(['0012345678901', '0012345678901']);
  await expect(report.locator('.product-label-code svg')).toHaveCount(2);
  await expect(report.locator('.product-label-ref')).toHaveText([/SKU-A.*REF-1/, /SKU-A.*REF-1/]);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ path: info.outputPath('returns-labels.pdf'), preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
});

test('unscanned label preview and print follow product name order, not RAW or SKU order', async ({ beam: page }, info) => {
  const line = { receipt: 'TEST-1', external: 'REF-1', seller: 'Fictional store', returnTracking: '1111-2222-3333' };
  const raw = [
    { ...line, barcode: '00991', sku: 'A', name: 'Zebra', qty: 1 },
    { ...line, barcode: '00992', sku: 'B', name: '나비', qty: 1 },
    { ...line, barcode: '00993', sku: 'C', name: 'alpha', qty: 1 },
    { ...line, barcode: '00994', sku: 'D', name: '가방', qty: 2 },
  ];
  await page.locator('#backup').setInputFiles({ name: 'fictional-work.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, data: { raw, sku: [], loc: [] }, scans: [] })) });
  await openReturnsFixtureOrder(page);
  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await page.locator('#productLabelTrigger').click();
  const sample = page.locator('#productLabelPreview .product-label-name');
  await expect(sample).toHaveText('가방');
  await page.locator('#productLabelNext').click();
  await expect(sample).toHaveText('나비');
  await page.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);

  const report = page.locator('#printReport');
  await expect(report.locator('.product-label-name')).toHaveText(['가방', '가방', '나비', 'alpha', 'Zebra']);
  await expect(report.locator('.product-label-barcode')).toHaveText(['00994', '00994', '00992', '00993', '00991']);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ path: info.outputPath('sorted-labels.pdf'), preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
});

test('Cry Later reference import prints piece barcodes even on a full-case outbound line', async ({ beam: page }, info) => {
  const assets = name => fileURLToPath(new URL('../../src/features/examples/' + name, import.meta.url));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#dataLauncher').click();
  const reference = page.getByRole('dialog', { name: '기준 데이터' });
  async function upload(path) {
    const chooser = page.waitForEvent('filechooser');
    await reference.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
    await (await chooser).setFiles(path);
  }
  await upload(assets('cry-later-profile.json'));
  await page.getByRole('dialog',{name:'프로필 가져오기'}).getByRole('button',{name:'불러오기',exact:true}).click();
  await expect(reference.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  await upload(assets('cry-later-demo.xlsx'));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');

  const query = page.locator('#beamQuery');
  await query.fill('000-0018-718');
  await query.press('Enter');
  await page.getByRole('button', { name: '파일 열기', exact: true }).click();
  await page.getByRole('button', { name: '선택한 주문 검수 시작' }).click();
  await enterScan(page.locator('#barcode'), 'CLB01701');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*2/);

  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  const report = page.locator('#printReport');
  const labels = report.locator('.product-label-barcode');
  await page.locator('#productLabelTrigger').click();
  await page.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
  await expect(labels).toHaveText([...Array(4).fill('CLB01703'), ...Array(3).fill('CLB01702'), 'CLB01701']);
  await page.evaluate(() => { window.printRequested = false; window.dispatchEvent(new Event('afterprint')); });
  await page.locator('#productLabelClose').click();

  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');
  await enterScan(page.locator('#cartonScan'), 'CLB00101');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 10');
  await page.locator('#cartonLabelTrigger').click();
  await expect(page.locator('#productLabelCount')).toHaveText('9장 · 1개 품목');
  await page.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
  await expect(labels).toHaveText(Array(9).fill('CLB00101'));
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ path: info.outputPath('cry-later-piece-labels.pdf'), preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
});
