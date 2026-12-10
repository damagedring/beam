import { expect } from '@playwright/test';
import { clickReceiptAction, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, openCartons, returnsInspection, test } from './beam-fixture.mjs';

test('UX-05/06/08/09/10/11 Returns tracking, scanner routing, frozen verdicts and undo', async ({ beam: page }) => {
  await returnsInspection(page, { singleOrder: true });
  const scan = page.locator('#barcode');
  await expect(scan).toBeFocused();
  await scan.blur();
  await page.keyboard.type('0012345678901');
  await page.keyboard.press('Enter');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  for (let i = 0; i < 3; i++) await enterScan(scan, '0012345678901');
  const activity = page.locator('#scanActivitySection [data-cell-state]');
  await expect(activity).toHaveCount(4);
  await expect(activity.last()).toHaveAttribute('data-cell-state', 'excess');
  for (const item of (await activity.all()).slice(0, 3)) await expect(item).toHaveAttribute('data-cell-state', 'accepted');
  await enterScan(scan, 'not-in-reference');
  await expect(activity.last()).toHaveAttribute('data-cell-state', 'unknown');
  await page.locator('#undo').click();
  await expect(activity).toHaveCount(4);
  await expect(activity.last()).toHaveAttribute('data-cell-state', 'excess');
});

test('UX-15/16 Returns resumes an actual browser checkpoint without reloading RAW', async ({ beam: page }) => {
  await returnsInspection(page);
  await enterScan(page.locator('#barcode'), '0012345678901');
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
  await page.reload();
  await expect(page.locator('#beamRecoveryPanel')).toBeVisible();
  await expect(page.locator('#beamRecoveryConnect')).toBeHidden();
  await expect(page.locator('#beamRecoverDraft')).toBeVisible();
  await page.locator('#beamRecoverDraft').click();
  await expect(page.locator('#barcode')).toBeFocused();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
});

test('UX-17/18/19/21/22 Outbound tracks each carton and uses mapped identity for remaining labels', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await page.locator('#cartonQuery').fill('BOX-1');
  await page.locator('#cartonQuery').press('Enter');
  await expect(page.locator('#cartonInspection')).toBeHidden();
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
  await expect(page.locator('#cartonSheet .inspection-sheet-tab')).toHaveCount(0);
  await expect(page.locator('#availabilityToggle')).toHaveAttribute('aria-checked','true');
  await page.locator('#cartonScan').blur();
  // Feed one keyboard wedge burst within a frame independent of runner load.
  await page.evaluate(()=>{
    const target=document.activeElement;
    for(const key of [...'0001234567890','Enter'])target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  });
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  await expect(page.locator('#cartonLastBrand')).toHaveText('ACME');
  await expect(page.locator('#cartonLastItem .last-scanned-label')).toHaveText('Last Scanned#1');
  await expect(page.locator('#cartonLastItem .last-scanned-heading #cartonLastBrand')).toHaveText('ACME');
  await expect(page.locator('#cartonLast')).toHaveText('Field jacket');
  await clickReceiptAction(page,'#cartonLabelTrigger');
  await expect(page.locator('#productLabelDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cartonLabelTrigger')).toBeFocused();
  await page.locator('#cartonBack').click();
  await expect(page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]')).toBeFocused();
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  await expect(page.locator('#cartonCount')).toContainText('정상 0 / 전체 예정 2');
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
});

test('UX-20 Inventory disallows a second counting method until its first scan is undone', async ({ beam: page }) => {
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  const scan = page.locator('#cartonScan');
  await enterScan(scan, '0001234567890');
  await expect(page.locator('#cartonCount')).toContainText('1 / 5');
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  await expect(scan).toBeDisabled();
  await chooseInventoryScope(page, 'LOC-1');
  await page.locator('#cartonUndo').click();
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  await expect(scan).toBeEnabled();
  await expect(page.locator('#cartonCount')).toContainText('0 / 3');
});

test('the home footer opens About Beam and the landing returns to the separate app', async ({ beam: page }) => {
  await expect(page.locator('#beamHome')).toBeVisible();
  await page.getByRole('link', { name: 'About Beam' }).click();
  await expect(page).toHaveURL(/\/beam\/landing\/$/);
  await page.getByRole('link', { name: 'Open Beam' }).click();
  await expect(page).toHaveURL(/\/beam\/$/);
  await expect(page.locator('#beamHome')).toBeVisible();
});
