import { expect } from '@playwright/test';
import { test, returnsInspection, loadCartons, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.describe('inspection context on touch', () => {
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 test('shows the store and order scope before opening the detail and swipes live order comparisons', async ({beam:page})=>{
  await returnsInspection(page);
  const nav=page.locator('#beamContextToggle'), context=page.locator('#beamContextPanel');
  await expect(page.locator('#beamWorkName')).toBeVisible();
  await expect(page.locator('.inspection-party-pair #orderTabs [aria-current=true]')).toBeVisible();
  await nav.tap();
  await expect(context).toContainText('오더 전체 검수');
  await nav.press('Escape');
  await expect(context).toBeHidden();
  await expect(nav).toBeFocused();
  await enterScan(page.locator('#barcode'),'0012345678901');
  const reel=page.locator('#results .comparison-swipe');
  // The scroll viewport is local; rows retain their reconciled quantities and statuses.
  const row=reel.locator('tbody tr').first();
  await expect(row).toHaveCSS('scroll-snap-align','start');
  await expect(reel).toHaveCSS('scroll-snap-type','x mandatory');
  await expect(row.locator('[data-comparison-label=실물]')).toBeVisible();
  await expect(reel.locator('tbody tr')).toHaveCount(2);
  await reel.evaluate(element=>element.scrollBy(320,0));
  await expect.poll(()=>reel.evaluate(element=>element.scrollLeft)).toBeGreaterThan(200);
  await expect(page.locator('#scanActivity .sheet-row').first()).toHaveCSS('display','grid');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 });
 test('opens outbound order totals without hiding the current store or changing box scan counts',async({beam:page})=>{
  await loadCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const nav=page.locator('#beamContextToggle');
  await expect(page.locator('#cartonInspectionTitle')).toBeVisible();
  await expect(page.locator('.inspection-party-pair #cartonScopeCapsule')).toBeVisible();
  await nav.tap();
  await expect(page.locator('#outboundOrderQuantity')).toBeVisible();
  await nav.press('Escape');
  await expect(nav).toBeFocused();
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await expect(page.locator('#cartonLastItem')).toBeVisible();
  await expect(page.locator('#cartonWorkspace')).toHaveAttribute('data-stage','inspection');
 });
});
