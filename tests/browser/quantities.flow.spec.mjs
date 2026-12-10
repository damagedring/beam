import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('UX-27 desktop F2 previews quantities without moving scanner focus', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  const scan = page.locator('#barcode');
  const peek = page.locator('#questPeek');
  const count = peek.locator('.quest-count b');

  await page.keyboard.press('Shift+F2');
  await expect(peek).toBeHidden();
  await page.keyboard.down('F2');
  await expect(peek).toBeVisible();
  await expect(count).toHaveText(/0\s*\/\s*3/);
  await expect(scan).toBeFocused();
  await page.keyboard.up('F2');
  await expect(peek).toBeHidden();
  await expect(scan).toBeFocused();

  await enterScan(scan, '0012345678901');
  await page.keyboard.down('F2');
  await expect(count).toHaveText(/1\s*\/\s*3/);
  await page.keyboard.press('Escape');
  await expect(peek).toBeHidden();
  await expect(scan).toBeFocused();
  await page.keyboard.up('F2');
});

test.describe('touch viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('UX-27 phone ASN capsule pages long live receipts and retains counts on reopen', async ({ beam: page }) => {
    await expect(page.locator('#mobileExpectedQuantities')).toHaveCount(0);
    const trigger = page.locator('#activeOrderInfo');

    const receipt = 'PHONE-ORDER';
    const raw = Array.from({ length: 245 }, (_, index) => {
      const code = String(index + 1).padStart(3, '0');
      return { receipt, seller: 'Fictional store', external: 'P-01',
        barcode: '10' + code, sku: 'P-' + code, name: 'Product ' + code, qty: 3 };
    });
    await page.locator('#backup').setInputFiles({ name: 'phone-work.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, data: { raw, sku: [], loc: [] }, scans: [], receipt })) });

    const dialog = page.locator('#orderInfoPopover');
    const list = page.locator('#orderInfoPopover .inspection-results-scroll');
    const first = list.locator('tbody tr').first();
    const last = list.locator('tbody tr').last();
    await trigger.tap();
    await expect(dialog).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#orderInfoClose')).toBeFocused();
    await expect(first).toContainText('P-001');
    await expect(list.locator('tbody tr')).toHaveCount(200);
    await page.locator('#resultNext').tap();
    await expect(last).toContainText('P-245');
    await expect(list.locator('tbody tr')).toHaveCount(45);
    await page.locator('#resultPrev').tap();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(trigger).toBeFocused();
    await enterScan(page.locator('#barcode'),raw[0].barcode);
    await trigger.tap();
    await expect(first.locator('[data-comparison-label=실물]')).toHaveText('1');
    await page.locator('#orderInfoClose').tap();
    await expect(trigger).toBeFocused();
  });
});
