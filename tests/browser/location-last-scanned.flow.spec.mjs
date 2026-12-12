import { expect } from '@playwright/test';
import { clickReceiptAction, chooseInventoryScope, enterScan, openCartons, test } from './beam-fixture.mjs';
import { annexMapping, chooseReferenceFile, combinedWorkbook, expectImported, mapConfirm, mapWorkbook, referenceSettings } from './reference-fixture.mjs';

const location = 'A-27-REPLENISHMENT-ANNEX';
const barcode = '0012345678901';
const sku = 'SKU-SYNTHETIC-RAIN-JACKET-SEASON-MIDNIGHT-GRID-XXL';
const brand = 'Warehouse Goods Studio';
const name = 'Cloudshell Rain Jacket / Midnight Grid / Reversible Shell, Extra Long';
const workbook = combinedWorkbook({ inventory: [
  ['Location', 'Carton ID', 'Barcode', 'SKU', 'Product Name', 'Brand', 'Quantity'],
  [location, 'BOX-DEMO-0001000003', barcode, sku, name, brand, 3],
] });

async function expectCanvasBehindCards(page) {
  const backing = page.locator('#cartonSheet');
  const head = page.locator('#cartonInspection > .inspection-glass-head');
  await expect(backing).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(backing).toHaveCSS('box-shadow', 'none');
  await expect(head).toHaveCSS('background-image', 'none');
}

async function loadLocationWorkbook(page) {
  await openCartons(page, 'Inventory');
  await page.locator('#cartonFile').setInputFiles(workbook);
  const dialog = page.locator('#cartonImportDialog');
  await dialog.locator('select').selectOption({ label: 'Inventory Cartons' });
  await page.locator('#cartonImportApply').click();
  await expect(dialog.locator('.mapping-fields')).toBeVisible();
  await page.locator('#cartonImportApply').click();
}

test.describe('touch Location layout', () => {
test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });

test('UX-49 Location keeps long Last Scanned identifiers clear of the brand and product', async ({ beam: page }, info) => {
  await loadLocationWorkbook(page);
  await chooseInventoryScope(page, location);

  const scan = page.locator('#cartonScan');
  await enterScan(scan, barcode);
  await scan.blur();
  await expect(page.locator('#cartonLast')).toHaveText(name);
  await expect(page.locator('#cartonLastBrand')).toHaveText(brand);
  await expect(page.locator('#cartonLastSku')).toHaveText(sku);
  await expect(page.locator('#cartonLastQuantity')).toHaveText('1 / 3 EA');

  const disjoint = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x ||
    a.y + a.height <= b.y || b.y + b.height <= a.y;
  for (const width of [393, 320]) {
    await page.setViewportSize({ width, height: 852 });
    for (const theme of ['light', 'dark']) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectCanvasBehindCards(page);
      const box = selector => page.locator(selector).boundingBox();
      const [badge, ...children] = await Promise.all([
        '#cartonLastBrand', '#cartonLastSku', '#cartonLastBarcode',
        '#cartonLast', '#cartonLastProgress',
      ].map(box));
      await page.screenshot({ path: info.outputPath('location-' + width + '-' + theme + '.png') });
      for (const child of children) expect(disjoint(badge, child)).toBe(true);
      const [meta,product]=await Promise.all([box('#cartonLastCode'),box('#cartonLast')]);
      expect(meta.x).toBeGreaterThanOrEqual(product.x - 1);
      expect(disjoint(meta, product)).toBe(true);
      expect(product.y).toBeGreaterThanOrEqual(meta.y+meta.height);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await page.locator('#theme').tap();
    }
  }
  await page.locator('#cartonUndo').tap();
  await expect(page.locator('#cartonResultsCount')).toContainText('0 / 3');
});
});

for (const scope of ['', 'BOX-DEMO-0001000003']) {
  test('UX-49 desktop Location readout does not shrink to half a nested column: '+(scope||'whole location'), async ({ beam: page }, info) => {
    await loadLocationWorkbook(page);
    await chooseInventoryScope(page, location, scope);
    const card = page.locator('#cartonLastItem');
    const head = page.locator('#cartonInspection .inspection-glass-head');
    const field = page.locator('#cartonScan');
    await expect(card.getByText('아직 스캔한 상품이 없어요.',{exact:true})).toBeVisible();
    for (const width of [1120, 1280, 1440, 1024]) {
      await page.setViewportSize({width,height:width===1440?900:760});
      if (width === 1120) await enterScan(field, barcode);
      await expect(card).toContainText(name);
      const [active, column] = await Promise.all([card.boundingBox(),head.boundingBox()]);
      await page.screenshot({path:info.outputPath('inspection-'+width+'.png')});
      expect(active.width).toBeGreaterThanOrEqual(Math.min(350,column.width-64));
      expect(active.x+active.width).toBeLessThanOrEqual(column.x+column.width+1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
    }
    await expectCanvasBehindCards(page);
    await page.locator('#theme').click();
    await expectCanvasBehindCards(page);
    await page.screenshot({ path: info.outputPath('inspection-desktop-dark.png') });
    await expect(page.locator('#cartonResultsCount')).toContainText('1 / 3');
    await page.locator('#cartonUndo').click();
    await expect(page.locator('#cartonResultsCount')).toContainText('0 / 3');
    await expect(card.getByText('아직 스캔한 상품이 없어요.',{exact:true})).toBeVisible();
  });
}

test('Location badges and SKU pack counter stay correct when products are scanned out of order', async ({ beam: page }, info) => {
  const a = { sku: 'PACK-A', barcode: '0001001', name: 'Pack A', unitsPerCase: 'in10' };
  const b = { sku: 'PACK-B', barcode: '0002001', name: 'Pack B', unitsPerCase: 'A10/B12' };
  const source = combinedWorkbook({
    catalog: [
      ['Product Barcode', 'SKU', 'Product Name', 'Units per Case'],
      [a.barcode, a.sku, a.name, a.unitsPerCase],
      [b.barcode, b.sku, b.name, b.unitsPerCase],
    ],
    inventory: [
      ['Location', 'Carton ID', 'Barcode', 'SKU', 'Product Name', 'Quantity'],
      ['MIXED-A', 'BOX-MIXED', a.barcode, a.sku, a.name, 73],
      ['MIXED-A', 'BOX-MIXED', b.barcode, b.sku, b.name, 42],
      ['BARCODE-ONLY', 'BOX-ONLY', a.barcode, '', a.name, 12],
    ],
  });
  await page.getByRole('button',{name:/Returns/}).click();
  await chooseReferenceFile(page, await referenceSettings(page), source);
  await page.getByRole('combobox',{name:'SKU Master'}).selectOption({label:'Product Catalog'});
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  const catalog = page.getByRole('dialog',{name:'SKU Master · 열 연결'});
  await catalog.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
  for (const [label, value] of [
    ['상품 바코드','A · Product Barcode'], ['상품 코드','B · SKU'], ['상품명','C · Product Name'],
  ]) await catalog.getByRole('combobox',{name:label,exact:true}).selectOption({label:value});
  await expect(catalog.getByRole('combobox',{name:'박스당 수량 (선택)',exact:true})).toHaveValue('3');
  await mapConfirm(catalog).click();
  await expectImported(page);
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Inventory');
  await chooseInventoryScope(page, 'MIXED-A');
  const pack = page.locator('#inventoryPackReadout');
  const scan = page.locator('#cartonScan');
  const badge = id => page.locator('#inventory' + id + 'Count');
  await expect(badge('Short')).toHaveText('115');
  await expect(badge('Over')).toHaveText('0');
  await expect(badge('Unknown')).toHaveText('0');
  await expect(pack).toBeHidden();

  const paste = async (code, count) => {
    await clickReceiptAction(page,'#cartonPasteScans');
    await page.locator('#inventoryScanPasteInput').fill(Array(count).fill(code).join('\n'));
    await page.locator('#inventoryScanPasteApply').click();
  };
  await paste(a.barcode, 10);
  await expect(pack).toHaveText('1박스 분량 + 낱개 0/10');
  await paste(b.barcode, 42);
  await expect(page.locator('#cartonLast')).toHaveText(b.name);
  await expect(pack).toBeHidden();
  await enterScan(scan, a.sku);
  await expect(page.locator('#cartonLastQuantity')).toHaveText('11 / 73 EA');
  await expect(pack).toHaveText('1박스 분량 + 낱개 1/10');
  await expect(badge('Short')).toHaveText('62');
  await expect(page.locator('#cartonHistory .inspection-scan-ordinal').last()).toHaveText(/53/);
  await page.screenshot({ path: info.outputPath('location-pack-counter.png') });

  await enterScan(scan, b.barcode);
  await expect(badge('Over')).toHaveText('1');
  await expect(badge('Short')).toHaveText('62');
  await expect(pack).toBeHidden();
  await enterScan(scan, '0009999');
  await expect(badge('Unknown')).toHaveText('1');
  await expect(badge('Over')).toHaveText('1');
  await expect(pack).toBeHidden();
  await page.locator('#cartonUndo').click();
  await expect(badge('Unknown')).toHaveText('0');
  await page.locator('#cartonUndo').click();
  await expect(badge('Over')).toHaveText('0');
  await expect(pack).toHaveText('1박스 분량 + 낱개 1/10');
  await paste(a.barcode, 62);
  await expect(page.locator('#cartonLastQuantity')).toHaveText('73 / 73 EA');
  await expect(pack).toHaveText('7박스 분량 + 낱개 3/10');
  await expect(badge('Short')).toHaveText('0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#theme').click();
  for (const el of [pack, page.locator('#inventoryExceptions')]) {
    await expect(el).toBeVisible();
    const box = await el.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await page.screenshot({ path: info.outputPath('location-pack-counter-mobile.png') });
  await chooseInventoryScope(page, 'BARCODE-ONLY', 'BOX-ONLY');
  await enterScan(scan, a.barcode);
  await expect(pack).toHaveText('0박스 분량 + 낱개 1/10');
});
