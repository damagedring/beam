import { expect } from '@playwright/test';
import { clickReceiptAction, chooseInventoryScope, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const dialogOf = page => page.locator('#beamActionConfirmation');
const accept = dialog => dialog.getByRole('button', { name: '확인', exact: true });
const cancel = dialog => dialog.getByRole('button', { name: '취소', exact: true });

async function wedge(page, value) {
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
}

test('Returns reset stays in fullscreen and scanner Enter and Space cannot confirm even after focus moves', async ({ beam: page }, info) => {
  await returnsInspection(page, { singleOrder: true });
  const barcode = page.locator('#barcode');
  const progress = page.locator('#lastScannedProgress');
  await enterScan(barcode, '0012345678901');
  await expect(progress).toHaveText(/1\s*\/\s*3/);
  // Use a trusted click to grant transient activation for the Fullscreen API.
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.id = 'fullscreen-test';
    button.textContent = 'Enter fullscreen';
    button.style.cssText = 'position:fixed;z-index:9999;bottom:0;left:0';
    button.onclick = () => document.documentElement.requestFullscreen();
    document.body.append(button);
  });
  await page.locator('#fullscreen-test').click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);

  const dialog = dialogOf(page);
  await clickReceiptAction(page,'#reset');
  await expect(cancel(dialog)).toBeFocused();
  await wedge(page, '0012345678901');
  await expect(cancel(dialog)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(accept(dialog)).toBeFocused();
  await wedge(page, 'CASE 0012345678901');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Space');
  await expect(dialog).toBeVisible();
  await expect(progress).toHaveText(/1\s*\/\s*3/);
  await dialog.screenshot({ path: info.outputPath('fullscreen-confirmation.png') });
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);

  await cancel(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(progress).toHaveText(/1\s*\/\s*3/);
  await expect(page.locator('#reset')).toBeFocused();
  await clickReceiptAction(page,'#reset');
  await page.keyboard.press('Tab');
  await expect(accept(dialog)).toHaveAttribute('aria-keyshortcuts', 'Control+Enter');
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeHidden();
  await expect(progress).not.toHaveText(/1\s*\/\s*3/);
  await expect(page.locator('#orderInfoPopover')).toBeHidden();
  await expect(barcode).toBeFocused();
});

test('Inventory difference completion requires deliberate confirmation after scanning', async ({ beam: page }) => {
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await clickReceiptAction(page,'#cartonFinish');
  const dialog = dialogOf(page);
  await expect(cancel(dialog)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(accept(dialog)).toBeFocused();
  await wedge(page, '0001234567890');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  await accept(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#cartonFeedback')).toHaveText('실물 확인 완료 · 차이 처리 필요');
});
