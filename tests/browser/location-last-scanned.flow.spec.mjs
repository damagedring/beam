import { expect } from '@playwright/test';
import { chooseInventoryScope, enterScan, openCartons, test } from './beam-fixture.mjs';
import { combinedWorkbook } from './reference-fixture.mjs';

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
