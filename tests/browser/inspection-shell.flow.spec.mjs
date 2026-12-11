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
  const recent=page.locator('#scanActivitySection'), title=recent.getByRole('heading',{name:'Recent Input'}), history=recent.locator('#activityExpand');
  const [panel,name,action]=await Promise.all([recent,title,history].map(locator=>locator.boundingBox()));
  expect(name.x).toBeCloseTo(panel.x,0);
  expect(action.x+action.width).toBeCloseTo(panel.x+panel.width,0);
  const target=await page.evaluate(()=>matchMedia('(pointer:coarse)').matches?44:34);
  expect(action.width).toBeGreaterThanOrEqual(target);
  expect(action.height).toBeGreaterThanOrEqual(target);
  await closeScopeReceipt(page);
  await enterScan(scanner, '0012345678901');
  await expect(page.locator('#scanActivity tbody tr')).toHaveCount(1);
  await expect(page.locator('#lastScanned')).toBeVisible();
  await expect(page.locator('#reset')).toBeHidden();
  await page.locator('#undo').click();
  await expect(page.locator('#scanActivity tbody tr.sheet-row')).toHaveCount(0);
});
