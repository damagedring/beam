import { expect } from '@playwright/test';
import { chooseInventoryScope, openScopeReceipt, closeScopeReceipt, enterScan, loadCartons, test } from './beam-fixture.mjs';
import { zip } from '../fixtures/scan-workload.mjs';

test('UX-20 Inventory orders displayed product names across pages and keeps scan order', async ({ beam: page }) => {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const names = ['하늘', '나무', '가방', 'Zebra', ...Array.from({ length: 60 }, (_, i) => 'Alpha ' + (60 - i))];
  const data = [['Location', 'Carton ID', 'Barcode', 'SKU', 'Product Name', 'Brand', 'Quantity'],
    ...names.map((name, i) => ['LOC-01', 'BOX-01', String(1100000000000 + i), 'SKU-' + i,
      i === 63 ? 'Z-Brand · ' + name : name, i === 63 ? 'Z-Brand' : '', '2'])];
  const rows = data.map((fields, i) => `<row r="${i+1}">${fields.map((value, j) =>
    `<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('');
  await loadCartons(page, 'Inventory', { name: 'inventory-sort.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: zip({
      'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Inventory Carton" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}"><sheetData>${rows}</sheetData></worksheet>`,
    }),
  });
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844], [320, 700]]) {
    await page.setViewportSize({ width, height });
    for (const carton of ['', 'BOX-01']) {
      await chooseInventoryScope(page, 'LOC-01', carton);
      const products = page.locator('#cartonRows .product-name-inline');
      await expect(products).toHaveCount(60);
      await expect(products.first()).toHaveText('Alpha 1');
      await expect(products.nth(1)).toHaveText('Alpha 2');
      await expect(products.last()).toHaveText('Alpha 60');
      await openScopeReceipt(page,'inventory');
      const pager = page.locator('#cartonPager');
      const footer = page.locator('#cartonResultsReceipt > .inspection-results-actions');
      await expect(pager).toBeInViewport();
      await expect(footer).toBeInViewport();
      const [pagerBox, footerBox] = await Promise.all([pager.boundingBox(), footer.boundingBox()]);
      expect(pagerBox.y + pagerBox.height).toBeLessThanOrEqual(footerBox.y + 1);
      await page.locator('#cartonNext').click();
      await expect(products).toHaveText(['Zebra', '가방', '나무', '하늘']);
      await page.locator('#cartonPrev').click();
      await expect(products.first()).toHaveText('Alpha 1');
      await closeScopeReceipt(page,'inventory');
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseInventoryScope(page, 'LOC-01', 'BOX-01');
  const scan = page.locator('#cartonScan');
  await enterScan(scan, '1100000000003');
  await enterScan(scan, '1100000000063');
  await expect(page.locator('#cartonCount')).toContainText('2 / 128');
  await expect(page.locator('#cartonResultsUnits')).toHaveText('2 / 128 EA');
  await expect(page.locator('#cartonScanSequence')).toBeVisible();
  await expect(page.locator('#cartonHistory table thead th')).toHaveCount(4);
  await expect(page.locator('#cartonScanSequence time')).toHaveCount(0);
  await expect(page.locator('#cartonHistory table td.sheet-time time')).toHaveCount(2);
  await expect(page.locator('#cartonHistory table .inspection-scan-ordinal')).toHaveCount(0);
  await expect(page.locator('#cartonHistory .inspection-scan-ordinal[aria-current=true]')).toHaveText('2');
  const railToggle=page.locator('#cartonHistoryPanel>summary');
  await railToggle.click();
  await expect(page.locator('#cartonHistory')).toBeHidden();
  await railToggle.press('Enter');
  await expect(page.locator('#cartonHistory')).toBeVisible();
  await page.locator('#cartonHistory .inspection-scan-ordinal[aria-current=true]').press('ArrowUp');
  await expect(page.locator('#cartonLastItem .last-scanned-label')).toHaveText('Last Scanned#1');
  await expect(page.locator('#cartonLast')).toHaveText('Zebra');
  await expect(page.locator('#cartonResultsUnits')).toHaveText('2 / 128 EA');
  await expect(page.locator('#cartonRows tr').first().locator('.sheet-qty')).toHaveText(['2', '1', '-1']);
  await expect(page.locator('#cartonHistory .product-name-inline')).toHaveText(['Zebra', 'Alpha 1']);
});
