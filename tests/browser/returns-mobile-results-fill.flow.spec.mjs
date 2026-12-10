import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, enterScan, returnsInspection, test } from './beam-fixture.mjs';

const clear = 'rgba(0, 0, 0, 0)';
const fill = row => row.evaluate(element => {
  const { dataset: { resultsDelta } } = element;
  const sample = document.createElement('span');
  sample.style.backgroundColor = resultsDelta === 'short'
    ? 'var(--inspection-short-fill,var(--shortage-bg))'
    : 'var(--return-overage-bg)';
  element.cells[1].append(sample);
  const color = getComputedStyle(sample).backgroundColor;
  sample.remove();
  return color;
});
const paints = row => row.locator('td').evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor));

test('mobile Returns Results paints one surface for each shortage and excess', async ({ beam: page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await returnsInspection(page);
  const scan = page.locator('#barcode');
  for (let i = 0; i < 4; i++) await enterScan(scan, '0012345678901');
  await enterScan(scan, '0099999999999');

  const results = page.locator('#results');
  await openScopeReceipt(page);
  if (!(await results.evaluate(element => element.open))) await results.locator(':scope > summary').click();
  const over = results.locator('tr[data-results-delta=over]:not([data-store-unregistered])');
  const short = results.locator('tr[data-results-delta=short]');
  const unregistered = results.locator('tr[data-store-unregistered]');
  await expect(over.locator('.results-delta')).toHaveText('+1');
  await expect(short.locator('.results-delta')).toHaveText('-2');
  await expect(unregistered.locator('.store-unregistered-mark')).toHaveText('?');

  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {await closeScopeReceipt(page);await page.locator('#theme').click();await openScopeReceipt(page);}
    for (const row of [over, short]) {
      const signal = await fill(row);
      expect(signal).not.toBe(clear);
      await expect(row).toHaveCSS('background-color', signal);
      expect(await paints(row)).toEqual(Array(6).fill(clear));
      await expect(row.locator('.results-delta')).toHaveCSS('background-color', clear);
      await row.locator('td:visible').first().hover();
      expect(await paints(row)).toEqual(Array(6).fill(clear));
    }
    await expect(unregistered.locator('.results-delta')).not.toHaveCSS('background-color', clear);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.mouse.move(0, 0);
  await expect(short).toHaveCSS('background-color', clear);
  expect((await paints(short))[4]).toBe(await fill(short));
});
