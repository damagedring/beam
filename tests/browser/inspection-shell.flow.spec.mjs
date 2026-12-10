import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, enterScan, returnsInspection, test } from './beam-fixture.mjs';

for (const width of [390, 1440]) test('ASN shell collapses the inactive strip at ' + width, async ({ beam: page }) => {
  await page.setViewportSize({ width, height: 900 });
  await returnsInspection(page, { singleOrder: true });
  const shell = page.locator('#inspectionOrderSurface');
  const strip = shell.locator('#orderWorkspace');
  const scanner = page.locator('#barcode');
  await expect(page.locator('#newreceipt')).toBeHidden();
  await expect(strip).toHaveCSS('height', '0px');
  await expect(shell).toHaveCSS('box-shadow', 'none');
  await openScopeReceipt(page);
  await expect(page.locator('#results > summary')).toHaveCSS('padding-left', '16px');
  await expect(page.locator('#scanActivitySection .scan-activity-head')).toHaveCSS('padding-left', width===390?'16px':'20px');
  await closeScopeReceipt(page);
  await enterScan(scanner, '0012345678901');
  await expect(page.locator('#scanActivity tbody tr')).toHaveCount(1);
  await expect(page.locator('#lastScanned')).toBeVisible();
  await expect(page.locator('#reset')).toBeEnabled();
  await page.locator('#undo').click();
  await expect(page.locator('#scanActivity tbody tr.sheet-row')).toHaveCount(0);
});
