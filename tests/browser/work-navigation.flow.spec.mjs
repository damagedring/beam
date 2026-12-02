import { expect } from '@playwright/test';
import { enterScan, loadCartons, openCartons, returnsInspection, test } from './beam-fixture.mjs';

test('the work capsule returns to Outbound search, preserving the query and carton scans', async ({beam: page}) => {
  await loadCartons(page, 'Outbound');
  const nav = page.locator('#beamWorkNav');
  await expect(nav.locator('#beamWorkStatus')).toContainText('Outbound');
  const query = page.locator('#cartonQuery');
  await query.fill('BOX-1');
  await query.press('Enter');
  await page.locator('.outbound-carton[title="BOX-1"]').click();
  const scan = page.locator('#cartonScan');
  await expect(scan).toBeEnabled();
  await enterScan(scan, '0001234567890');
  const back = nav.getByRole('button', {name: '출고 검색으로 돌아가기'});
  await back.press('Enter');
  await expect(query).toHaveValue('BOX-1');
  await expect(back).toBeHidden();
  await expect(nav.locator('#beamWorkStatus')).toContainText('출고');
  await page.locator('.outbound-carton[title="BOX-1"]').click();
  await expect(page.locator('#cartonCount')).toContainText('정상 1');
  await nav.locator('#beamHomeBack').click();
  await expect(page.locator('#beamHome')).toBeVisible();
});

test('Returns uses the same navigation and bilingual order, while narrow Inventory stays legible', async ({beam: page}) => {
  await returnsInspection(page);
  const nav = page.locator('#beamWorkNav');
  await expect(nav.locator('#beamBack')).toContainText('Returns');
  await nav.locator('#beamBack').click();
  await expect(page.locator('#beamQuery')).toBeVisible();
  await expect(nav.locator('#beamWorkStatus')).toContainText('반품');
  await nav.locator('#beamHomeBack').click();
  await openCartons(page, 'Inventory');
  await page.setViewportSize({width:320,height:800});
  await expect(nav.locator('small:visible')).toHaveText('재고관리');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  const label = await nav.locator('#beamWorkStatus').boundingBox();
  expect(label.x + label.width).toBeLessThan(320);
  await page.locator('#fileMenuButton').click();
  await expect(page.locator('#fileMenuPanel #workSidebarToggle')).toBeVisible();
  await page.locator('#language').click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(nav.locator('small:visible')).toHaveCount(0);
  await expect(nav.locator('#beamWorkStatus')).toContainText('Inventory');
});
