import { expect } from '@playwright/test';
import { test, returnsInspection } from './beam-fixture.mjs';

for (const width of [320, 390, 1200]) {
  test(`Returns channel controls stay inside the search line at ${width}px`, async ({ beam: page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('#beamHomeReturns').click();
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
    await page.locator('#returnIntakeMode').click();
    await expect(query).toBeHidden();
    await expect(page.locator('#returnIntakeScan')).toBeVisible();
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
  await page.locator('#beamBack').click();
  const edit = page.locator('#beamEditSearch');
  if (await edit.isVisible()) await edit.click();
  await expect(selector).toBeVisible();
  await expect(page.locator('#beamQuery')).toBeVisible();
});
