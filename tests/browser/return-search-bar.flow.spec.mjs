import { expect } from '@playwright/test';
import { openLegacyReturnsSearch, goBeamHome, test, returnsInspection } from './beam-fixture.mjs';

for (const width of [320, 390, 1200]) {
  test(`Returns channel controls stay inside the search line at ${width}px`, async ({ beam: page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('#beamCommandBrowse').click();
    const bar = page.locator('.beam-return-search-bar');
    const b2b = bar.getByRole('button', { name: 'B2B', exact: true });
    const b2c = bar.getByRole('button', { name: 'B2C', exact: true });
    const query = bar.locator('#beamQuery');
    await expect(page.locator('body > header [data-beam-mode]')).toHaveCount(0);
    await expect(b2b).toHaveAttribute('aria-pressed', 'true');
    const [icon, toggle, field] = await Promise.all([
      bar.locator('.beam-return-search-icon').boundingBox(), b2c.boundingBox(), query.boundingBox(),
    ]);
    expect(toggle.x + toggle.width).toBeLessThan(icon.x);
    expect(icon.x).toBeGreaterThan(field.x);
    expect(icon.x + icon.width).toBeLessThan(field.x + field.width);
    await expect(bar).toHaveCSS('clip-path', 'none');
    expect(await page.locator('#beamWorkStatus').evaluate(element => getComputedStyle(element, '::before').content)).toBe('none');
    expect(toggle.x + toggle.width).toBeLessThan(field.x);
    expect(field.x + field.width).toBeLessThanOrEqual(width);
    expect(field.width).toBeGreaterThan(110);
    expect(toggle.height).toBeGreaterThanOrEqual(44);
    await b2c.click();
    await expect(query).toHaveAttribute('placeholder', /고객명/);
    await expect(b2c).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#physicalReturnsLaunch').click();
    await page.locator('#returnIntakeMode').click();
    await expect(query).toBeHidden();
    await expect(page.locator('#returnIntakeScan')).toBeVisible();
    await expect(bar).toBeHidden();
    const back = page.locator('#beamWorkNav').getByRole('button', { name: '반품 주문 검색으로 돌아가기' });
    await expect(back).toBeVisible();
    await expect(page.locator('#returnIntake button#returnLookupMode')).toHaveCount(0);
    const target = await back.boundingBox();
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.x + target.width).toBeLessThanOrEqual(width);
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(back).toBeHidden();
    await expect(b2c).toHaveAttribute('aria-pressed', 'true');
    await b2b.click();
    await expect(query).toBeVisible();
    await expect(query).toHaveAttribute('placeholder', /매장명/);
    await expect(page.locator('#returnIntakeMode')).toBeHidden();
  });
}

test('Returns inspection back and Edit search restore the inline channel controls', async ({ beam: page }) => {
  await returnsInspection(page);
  const selector = page.locator('#beamReturnChannels');
  await expect(selector).toBeHidden();
  await openLegacyReturnsSearch(page);
  const edit = page.locator('#beamEditSearch');
  if (await edit.isVisible()) await edit.click();
  await expect(selector).toBeVisible();
  await expect(page.locator('#beamQuery')).toBeVisible();
});

for (const width of [320, 390, 1440]) {
  test(`both search channels share one return add menu at ${width}px`, async ({ beam: page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('#beamCommandBrowse').click();
    const fab = page.locator('#physicalReturnsLaunch');
    const menu = page.locator('#returnAddDialog');
    const query = page.locator('#beamQuery');
    for (const channel of ['B2B', 'B2C']) {
      const selected = page.getByRole('button', { name: channel, exact: true });
      if (channel === 'B2C') await selected.click();
      await query.fill('sample');
      await expect(fab).toBeVisible();
      await expect(page.locator('#returnIntakeMode')).toBeHidden();
      await fab.click();
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('heading')).toBeFocused();
      // The scanner's trailing Enter must neither start nor dismiss work.
      await page.keyboard.type('900300997199');
      await page.keyboard.press('Enter');
      await expect(menu).toBeVisible();
      await expect(page.locator('#returnIntake')).toBeHidden();
      await expect(page.locator('#physicalReturns')).toBeHidden();
      await expect(menu.getByRole('button', { name: /ASN 없이 검수/ })).toBeVisible();
      await expect(menu.getByRole('button', { name: /입고내역 기록/ })).toBeVisible();
      const bounds = await menu.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      if (channel === 'B2C') await page.screenshot({ path: info.outputPath('add-menu.png') });
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(fab).toBeFocused();
      await fab.click();
      await page.locator('#returnIntakeMode').click();
      await expect(menu).toBeHidden();
      await expect(page.locator('#returnIntakeScan')).toBeVisible();
      await expect(page.locator('.beam-return-search-bar')).toBeHidden();
      await page.locator('#beamWorkNav #beamBack').click();
      await expect(query).toHaveValue('sample');
      await expect(query).toBeFocused();
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      await fab.click();
      await page.locator('#physicalReturnsChoose').click();
      await expect(menu).toBeHidden();
      await expect(page.locator('#physicalReturns')).toBeVisible();
      await page.locator('#physicalClose').click();
      await expect(fab).toBeFocused();
    }
  });
}

test('Home remains available from the Beam logo and the Intake back capsule restores the same query', async ({ beam: page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#beamCommandBrowse').click();
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('#settingsClose').click();
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const query = page.locator('#beamQuery');
  const nav = page.locator('#beamWorkNav');
  const back = nav.getByRole('button', { name: 'Back to return order search' });
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  await query.fill('CL-OC-0031');
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#returnIntakeMode').click();
  await expect(back).toBeVisible();
  await goBeamHome(page);
  await expect(page.locator('#beamHome')).toBeVisible();
  await expect(back).toBeHidden();
  await page.locator('#beamCommandBrowse').click();
  await expect(page.locator('#returnIntakeScan')).toBeVisible();
  await expect(back).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath('intake-nav-dark.png') });
  await back.click();
  await expect(query).toHaveValue('CL-OC-0031');
  await expect(page.getByRole('button', { name: 'B2C', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(back).toBeHidden();
});

for(const width of [390,1440]){
 test(`global New work shares the return add choices at ${width}px`,async({beam:page})=>{
  await page.setViewportSize({width,height:844});
  const launch=page.locator('#beamHomeCommand'),chooser=page.locator('#returnAddDialog');
  const newWork=page.locator('#beamCommandNewTask');
  const open=async()=>{await launch.click();await newWork.click();};
  await open();
  await expect(chooser.getByRole('heading')).toBeFocused();
  await expect(chooser.getByRole('button',{name:/ASN 없이 검수/})).toBeVisible();
  await expect(chooser.getByRole('button',{name:/입고내역 기록/})).toBeVisible();
  await page.keyboard.type('0012345678901');
  await page.keyboard.press('Enter');
  await expect(chooser).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chooser).toBeHidden();
  await expect(newWork).toBeFocused();
  await open();
  await chooser.locator('#physicalReturnsChoose').click();
  await expect(page.locator('#physicalStore')).toBeFocused();
  await expect(page.locator('#physicalSetupWorker')).toHaveCount(0);
  await page.locator('#physicalClose').click();
  await expect(newWork).toBeFocused();
  await open();
  await chooser.locator('#returnIntakeMode').click();
  await expect(chooser).toBeHidden();
  await expect(page.locator('#returnIntakeScan')).toBeFocused();
  await page.locator('#beamWorkNav #beamBack').click();
  await expect(page.locator('#beamQuery')).toBeFocused();
 });
}
