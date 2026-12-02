import { expect } from '@playwright/test';
import { enterScan, loadCartons, openCartons, returnsInspection, test } from './beam-fixture.mjs';

test('the work capsule returns to Outbound search, preserving the query and carton scans', async ({beam: page}) => {
  await loadCartons(page, 'Outbound');
  const nav = page.locator('#beamWorkNav');
  await expect(nav.locator('#beamWorkStatus')).toContainText('Outbound');
  const query = page.locator('#cartonQuery');
  await query.fill('BOX-1');
  await query.press('Enter');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="BOX-1"]').click();
  const scan = page.locator('#cartonScan');
  await expect(scan).toBeEnabled();
  await enterScan(scan, '0001234567890');
  const back = nav.getByRole('button', {name: '출고 검색으로 돌아가기'});
  await back.press('Enter');
  await expect(query).toHaveValue('BOX-1');
  await expect(back).toBeHidden();
  await expect(nav.locator('#beamWorkStatus')).toContainText('출고');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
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

test.describe('circular mobile header controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('Location, theme and Settings retain their actions and 44 px targets', async ({beam: page}) => {
    await openCartons(page, 'Inventory');
    const location = page.getByRole('switch', {name: 'Location'});
    const theme = page.locator('#theme');
    const settings = page.getByRole('button', {name: 'Settings', exact: true});
    for (const width of [320, 390]) {
      await page.setViewportSize({width,height:844});
      for (const control of [location, theme, settings]) {
        expect(await control.boundingBox()).toMatchObject({width:44,height:44});
        await expect(control).toHaveCSS('border-top-left-radius','50%');
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    }
    const nav = await page.locator('#beamWorkNav').boundingBox();
    expect(Math.abs((await theme.boundingBox()).y-nav.y)).toBeLessThan(1);
    if (await location.getAttribute('aria-checked') === 'true') await location.tap();
    await expect(location.locator('.loc-eye-open')).toHaveCSS('display','none');
    await location.tap();
    await expect(location).toHaveAttribute('aria-checked','true');
    await expect(location).toHaveCSS('background-color','rgb(25, 25, 25)');
    await expect(location.locator('.loc-eye-closed')).toHaveCSS('display','none');
    await theme.tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await expect(theme.locator('.beam-theme-night')).toHaveCSS('display','none');
    await expect(location).toHaveCSS('background-color','rgb(238, 238, 238)');
    await settings.tap();
    await expect(page.locator('#fileMenuPanel')).toBeVisible();
    await expect(settings).toHaveAttribute('aria-expanded','true');
    await settings.press('Escape');
    await expect(page.locator('#fileMenuPanel')).toBeHidden();
  });
});
