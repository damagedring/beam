import { json } from 'node:stream/consumers';
import { devices, expect } from '@playwright/test';
import { enterScan, test } from './beam-fixture.mjs';

async function openInspection(page) {
  const data = {
    version: 1, receipt: 'ORDER-1', scans: [],
    data: { raw: [{ receipt: 'ORDER-1', seller: 'Fictional store', barcode: '0012345678901', sku: 'SKU-A', name: 'Example jacket', qty: 2 }], sku: [], loc: [] },
  };
  await page.locator('#backup').setInputFiles({
    name: 'synthetic-return.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  const scan = page.locator('#barcode');
  await expect(scan).toBeEnabled();
  return scan;
}

async function expectWorkDownload(download) {
  const work = await json(await download.createReadStream());
  expect(work.receipt).toBe('ORDER-1');
  expect(work.scans).toEqual([expect.objectContaining({ barcode: '0012345678901', qty: 1, scanOutcome: 'accepted' })]);
}

function measureWorkspace(page) {
  return page.evaluate(() => ['body > header','#sheetWorkspace','#beamHome','#beamSearch'].map(selector => {
    const {top, height}=document.querySelector(selector).getBoundingClientRect();
    return { top, height: selector === 'body > header' ? height : 0 };
  }));
}

test('UX-42 Dirty work stays out of the header and saves from unfiled work', async ({ beam: page }) => {
  const folders = page.locator('#workFolderDialog'), button = folders.locator('#beamSaveHint');
  const toggle = page.locator('#workSidebarToggle');
  await expect(page.locator('body > header #beamSaveHint')).toHaveCount(0);
  await expect(toggle).toBeHidden();
  await expect(folders).toBeHidden();
  const scan = await openInspection(page);
  const before = await measureWorkspace(page);
  await enterScan(scan, '0012345678901');
  await expect(button).toBeHidden();
  expect(await measureWorkspace(page)).toEqual(before);
  await page.locator('#receiptBarcode').click();
  await expect(page.locator('#receiptBarcodeDialog')).toBeVisible();
  await page.locator('#receiptBarcodeClose').click();
  await page.locator('#fileMenuButton').click();
  await toggle.click();
  await expect(button).toBeVisible();
  await button.focus();
  const download = page.waitForEvent('download');
  await button.press('Enter');
  await expectWorkDownload(await download);
  await expect(button).toBeHidden();
  await expect(folders.locator('h2')).toBeFocused();
  await folders.getByRole('button',{name:'닫기',exact:true}).click();
  await expect(page.locator('#fileMenuButton')).toBeFocused();
});

test.describe('narrow touch unfiled work save', () => {
  test.use({ isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent, viewport: { width: 390, height: 760 } });

  test('UX-42 Save is tappable inside unfiled work at narrow widths and clears on download', async ({ beam: page }) => {
    const scan = await openInspection(page);
    await enterScan(scan, '0012345678901');
    const folders = page.locator('#workFolderDialog'), button = folders.locator('#beamSaveHint');
    await expect(button).toBeHidden();
    await page.locator('#fileMenuButton').tap();
    await page.locator('#workSidebarToggle').tap();
    await expect(button).toBeVisible();
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await expect(button).toBeInViewport();
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    const download = page.waitForEvent('download');
    await button.tap();
    await expectWorkDownload(await download);
    await expect(button).toBeHidden();
  });
});
