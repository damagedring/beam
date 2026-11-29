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
  await expect(current).toContainText('no scan time');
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


test('the cube settles on the numbered model after an in-between scroll without moving the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 690 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('landing/');
  await expect(page.locator('[data-cube]')).toBeAttached();
  const canvas = page.locator('.cube-viewport'), markers = page.locator('.record-markers i');
  const screenshot = async () => {
    const clip = await canvas.boundingBox();
    expect(clip).not.toBeNull();
    return page.screenshot({ clip, timeout: 5000 });
  };
  for (const [index, fraction] of [[23, -0.39], [22, 0.37]]) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await markers.nth(index).evaluate(node => node.scrollIntoView({ behavior: 'instant' }));
    await expect(page.locator('.record-controls output')).toHaveText((index + 1) + ' / 35');
    const crisp = await screenshot();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Approach the marker from the adjacent position, then stop partway through its turn.
    await markers.nth(index + Math.sign(fraction)).evaluate(node => node.scrollIntoView({ behavior: 'instant' }));
    const y = await markers.nth(index).evaluate((node, amount) => Math.round(
      scrollY + node.getBoundingClientRect().top + node.offsetHeight * amount
    ), fraction);
    await page.evaluate(top => scrollTo({ top, behavior: 'instant' }), y);
    await expect(page.locator('.record-controls output')).toHaveText((index + 1) + ' / 35');
    await expect.poll(async () => (await screenshot()).equals(crisp)).toBe(true);
    expect(await page.evaluate(() => scrollY)).toBe(y);
  }
});

test('desktop arrows work before focusing a control, and release at the deck boundaries', async ({ page }) => {
  await page.goto('landing/');
  await expect(page.locator('[data-cube]')).toBeAttached();
  const current = page.locator('.record[data-slot="current"]');
  await expect(current).toHaveId('record-01');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveId('record-02');
  await page.keyboard.press('ArrowDown');
  await expect(current).toHaveId('record-03');
  await page.keyboard.press('ArrowLeft');
  await expect(current).toHaveId('record-02');
  await page.keyboard.press('ArrowUp');
  await expect(current).toHaveId('record-01');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  });
  await expect(current).toHaveId('record-04');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.record-markers i').last().evaluate(node => node.scrollIntoView({ behavior: 'instant' }));
  await expect(current).toHaveId('record-35');
  const end = await page.evaluate(() => scrollY);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(end);
  await expect(current).toHaveId('record-35');
  await page.locator('.close').evaluate(node => node.scrollIntoView({ behavior: 'instant' }));
  await page.keyboard.press('ArrowLeft');
  await expect(current).toHaveId('record-35');
});

test('the cube follows a held scroll, lands on the exact pose, and stops redrawing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 690 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const proto = WebGLRenderingContext.prototype;
    const matrix = proto.uniformMatrix3fv;
    window.cubeDraws = [];
    proto.uniformMatrix3fv = function (location, transpose, values) {
      window.cubeDraws.push({ at: performance.now(), values: Array.from(values) });
      return matrix.call(this, location, transpose, values);
    };
  });
  await page.goto('landing/');
  const stage = page.locator('.record-stage');
  await expect(page.locator('[data-cube]')).toBeAttached();
  await expect.poll(() => page.evaluate(() => window.cubeDraws.at(-1)?.values)).toEqual([1,0,0,0,1,0,0,0,1]);
  await stage.dispatchEvent('touchstart');
  await page.locator('.record-markers i').first().evaluate(node =>
    scrollTo({ top: Math.round(scrollY + node.getBoundingClientRect().top + node.offsetHeight * .66), behavior: 'instant' })
  );
  await expect(page.locator('.record-controls output')).toHaveText('02 / 35');
  const resting = [0,0,-1,0,1,0,1,0,0];
  const between = await page.evaluate(() => window.cubeDraws.at(-1).values);
  expect(between.some(value => Math.abs(value) > 0.01 && Math.abs(value) < .99)).toBe(true);
  await page.evaluate(() => document.dispatchEvent(new Event('scrollend')));
  expect(await page.evaluate(() => window.cubeDraws.at(-1).values)).toEqual(between);
  const y = await page.evaluate(() => scrollY);
  await page.evaluate(() => {
    window.releasedAt = performance.now();
    const end = new Event('touchend');
    Object.defineProperty(end, 'touches', { value: [] });
    dispatchEvent(end);
    document.dispatchEvent(new Event('scrollend'));
  });
  await expect.poll(() => page.evaluate(() => window.cubeDraws.at(-1).values)).toEqual(resting);
  const landed = await page.evaluate(() => ({ draws: window.cubeDraws.length, elapsed: window.cubeDraws.at(-1).at - window.releasedAt }));
  expect(landed.elapsed).toBeLessThan(450);
  await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); });
  expect(await page.evaluate(() => window.cubeDraws.length)).toBe(landed.draws);
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test('grounded case copy stays readable across all 35 records on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('landing/');
  await expect(page.locator('[data-cube]')).toBeAttached();
  const current = page.locator('.record[data-slot="current"]');
  const markers = page.locator('.record-markers i');
  await expect(current).toContainText('destination stores');
  expect(await page.locator('.record-note').allTextContents()).not.toEqual(expect.arrayContaining([expect.stringMatching(/\b(?:TRY-\d|CL-SHIP|CTN 21|Cry Later)/)]));
  for (let i=0; i<35; i++) {
    await markers.nth(i).evaluate(node => node.scrollIntoView({ behavior: 'instant' }));
    await expect(current).toHaveId('record-'+String(i+1).padStart(2,'0'));
    await expect(current.locator('.record-note')).toBeInViewport({ ratio: 1 });
    if (i===9) await expect(current).toContainText("sent the wrong customer's order number");
    if (i===12) await expect(current).toContainText('multiple return orders');
    if (i===18) await expect(current).toContainText('went pallet to pallet looking for labeled cartons');
    if (i===19) await expect(current).toContainText('The new cases held eight');
    if (i===20) await expect(current).toContainText('open every carton or scan everything again');
    if (i===32) {
      await expect(current).toContainText('The label fell off');
      await expect(current).toContainText("logistics provider's rep");
      await expect(current).toContainText('my desk');
    }
  }
  await expect(current).toContainText('the shortage as an overage');
});
