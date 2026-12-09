import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

const row = (receipt, seller, returnTracking, returnReceiptStatus, returnChannel = 'b2b') => ({
  receipt, external: receipt, seller, returnTracking, returnReceiptStatus, returnChannel,
  barcode: '0012345678901', sku: 'TEST-SKU', name: 'Test product', qty: 1,
});
const rows = [
  row('P-1', 'Published Store', '1111-2222-3333', 'posted'),
  row('OPEN', 'Open Store', '2222-3333-4444'),
  row('MIXED', 'Incomplete Store', '3333-4444-5555', 'posted'),
  row('MIXED', 'Incomplete Store', '3333-4444-5555'),
  row('P-2', 'B2C Test Customer', '4444-5555-6666', 'posted', 'b2c'),
];

async function loadRows(page, raw = rows) {
  await page.locator('#backup').setInputFiles({
    name: 'synthetic-returns.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, data: { raw, sku: [], loc: [] }, scans: [] })),
  });
  await expect(page.locator('#beamQuery')).toBeVisible();
}

for (const width of [320, 1440]) {
  test(`Return lookup hides posted matches and can reveal them at ${width}px`, async ({ beam: page }) => {
    await page.setViewportSize({width, height: 820});
    await loadRows(page);
    const filter = page.getByRole('checkbox', {name: '입고 완료 포함'});
    await expect(filter).toBeVisible();
    await expect(filter).not.toBeChecked();
    const ids = page.locator('#beamStage .beam-receipt');
    await expect(ids).toHaveCount(2);
    await expect(page.locator('#beamStage .beam-receipt[data-id="MIXED"]')).toHaveCount(1);
    const query = page.locator('#beamQuery');
    await query.fill('1111-2222-3333');
    await query.press('Enter');
    await expect(page.locator('#beamEmptyTitle')).toHaveText('입고 완료된 주문만 있어요');
    await expect(page.locator('#sheetWorkspace')).toBeHidden();
    await filter.check();
    await expect(ids).toHaveCount(1);
    await expect(ids).toHaveAttribute('data-id', 'P-1');
    await page.locator('[data-beam-mode=b2c]').click();
    await expect(filter).not.toBeChecked();
    await page.locator('#physicalReturnsLaunch').click();
    await page.locator('#returnIntakeMode').click();
    await expect(filter).toBeHidden();
  });
}

test('legacy files keep the original results without receipt-status UI', async ({beam: page}) => {
  await loadRows(page, [row('OPEN', 'Open Store', '2222-3333-4444')]);
  await expect(page.getByRole('checkbox', {name: '입고 완료 포함'})).toBeHidden();
  await expect(page.locator('#beamStage .beam-receipt')).toHaveCount(1);
  const query = page.locator('#beamQuery');
  await query.fill('2222-3333-4444');
  await query.press('Enter');
  await expect(page.locator('#barcode')).toBeEnabled();
});
