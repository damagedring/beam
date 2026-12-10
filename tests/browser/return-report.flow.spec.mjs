import { expect } from '@playwright/test';
import { clickReceiptAction, enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('UX-39 Returns copies the report with one line break between entries', async ({ beam: page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await returnsInspection(page, { singleOrder: true });
  await enterScan(page.locator('#barcode'), '0012345678901');

  const expected = [
    '∙ Field jacket [ 2 EA ] 미입고 (전산 수량보다 -2)',
    '∙ 전체 입고 수량 1EA',
  ].join('\n');
  await expect(page.locator('#directReport')).toBeHidden();
  await clickReceiptAction(page,'#asnShare');
  await expect(page.locator('#asnShareDialog')).toBeVisible();
  await page.locator('#directReport').click();
  await expect(page.locator('#asnShareDialog')).toBeHidden();
  await expect(page.locator('#confirmationText')).toHaveValue(expected);
  await page.locator('#copyConfirmation').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
});
