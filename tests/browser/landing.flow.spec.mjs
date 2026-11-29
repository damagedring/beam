import { expect, test } from '@playwright/test';

test('UX-38 the landing scrolls through 35 source portraits and opens Beam', async ({ page }) => {
  const failures = [];
  page.on('requestfailed', request => failures.push(request.url()));
  await page.goto('./');
  await expect(page).toHaveURL(/\/beam\/$/);
  await expect(page.locator('#workSidebarToggle')).toBeAttached();
  await expect(page.locator('[data-records]')).toHaveCount(0);
  await page.goto('landing/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Without Beam');
  const stage = page.locator('.record-stage');
  await expect(stage).toBeInViewport({ ratio: .99 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const deck = page.locator('.record-deck');
  const current = deck.locator('[data-slot="current"]');
  await expect(deck.locator('li')).toHaveCount(35);
  const portraits = await deck.locator('.portrait img').evaluateAll(async images => {
    await Promise.all(images.map(image => image.decode()));
    return images.map(image => ({ src: image.getAttribute('src'), width: image.naturalWidth, height: image.naturalHeight }));
  });
  expect(new Set(portraits.map(({ src }) => src)).size).toBe(35);
  expect(portraits.every(({ width, height }) => width === 512 && height === 640)).toBe(true);
  await expect(page.locator('.fire-cell')).toHaveCount(11);
  await expect(page.locator('.type-wall')).toHaveCount(0);
  await expect(current).toHaveId('record-01');
  await expect(current).toContainText('STILL SHIPPED THE WRONG ITEM.');
  await page.mouse.wheel(0, 610);
  await expect(current).toHaveId('record-02');
  const next = page.getByRole('button', { name: 'Next record' });
  await expect(next.locator('svg')).toHaveCount(1);
  await next.focus();
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveId('record-03');
  await expect(current).toContainText('Workbook found');
  await page.getByRole('button', { name: 'Previous record' }).click();
  await expect(current).toHaveId('record-02');
  await expect.poll(() => current.locator('.portrait img').first().evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.getByRole('link', { name: 'Open Beam' }).last().click();
  await expect(page).toHaveURL(/\/beam\/$/);
  expect(failures).toEqual([]);
});

test('UX-38 mobile untrapped scrolling exits after the final record', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('landing/');
  await expect(page.locator('.record-stage')).toBeInViewport({ ratio: .99 });
  const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sizes[0]).toBe(sizes[1]);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.locator('.record-markers i').last().evaluate(node => node.scrollIntoView());
  await expect(page.locator('[data-slot="current"]')).toHaveId('record-35');
  await expect(page.getByRole('button', { name: 'Next record' })).toBeDisabled();
  await expect(page.locator('.record-controls output')).toHaveText('35 / 35');
  await page.locator('.close').evaluate(node => node.scrollIntoView());
  await expect(page.getByRole('heading', { name: 'Start with the carton in front of you.' })).toBeInViewport();
});


test.describe('touch-screen placards', () => {
test.use({ isMobile: true, hasTouch: true });
test('phone placards fit above the fold with readable charge and case context', async ({ page }, info) => {
  for (const [width,height] of [[390, 690], [320, 568]]) {
    await page.setViewportSize({width,height});
    await page.goto('landing/');
    await expect(page.locator('[data-cube]')).toBeAttached();
    await page.locator('.record-markers i').nth(12).evaluate(node => node.scrollIntoView());
    const card=page.locator('#record-13[data-slot="current"]');
    await expect(card).toBeInViewport({ratio:.99});
    await expect(card.locator('.record-line')).toBeInViewport({ratio:1});
    await expect(card.locator('.record-note')).toBeInViewport({ratio:1});
    expect(parseFloat(await card.locator('.record-line').evaluate(el=>getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    expect(parseFloat(await card.locator('.record-note').evaluate(el=>getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
    const controls=await page.locator('.record-controls').boundingBox();
    const title=await page.locator('.fire-title').boundingBox();
    const cube=await page.locator('.cube-window').boundingBox();
    const placard=await card.boundingBox();
    expect(controls.y).toBeLessThan(24);
    expect(title.y).toBeGreaterThanOrEqual(controls.y+controls.height);
    expect(cube.y).toBeGreaterThanOrEqual(title.y+title.height);
    expect(placard.y).toBeGreaterThanOrEqual(cube.y+cube.height);
    expect(placard.y+placard.height).toBeLessThanOrEqual(height);
    if (width === 390) await page.screenshot({ path: info.outputPath('phone-field-record.png') });
  }
});
});
