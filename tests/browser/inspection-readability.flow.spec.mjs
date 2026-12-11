import { expect } from '@playwright/test';
import { openScopeReceipt, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

async function font(locator, pseudo = null) {
  return locator.evaluate((el, type) => {
    const { fontSize, fontFamily, fontWeight } = getComputedStyle(el, type);
    return { size: parseFloat(fontSize), family: fontFamily, weight: fontWeight, color: getComputedStyle(el, type).color };
  }, pseudo);
}

for (const mode of ['returns', 'outbound']) {
  test(mode + ' uses the shared decision text and pairs the Results title with its context', async ({ beam: page }, info) => {
    const isReturn = mode === 'returns';
    if (isReturn) await returnsInspection(page, { singleOrder: true });
    else {
      await loadCartons(page, 'Outbound');
      await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
    }
    const section = page.locator(isReturn ? '#beamTerminal' : '#cartonInspection');
    const scan = section.locator(isReturn ? '#barcode' : '#cartonScan');
    const results = section.locator('.inspection-results-card');
    const ledger = results.locator('tbody');
    const code = isReturn ? '0012345678901' : await ledger.locator('tr .primary-code').first().textContent();
    const expected = Number(await ledger.locator('tr:first-child td[data-comparison-label]').first().textContent());

    const hint = { size: 13, family: expect.stringContaining('Geist'), weight: '500', color: 'rgb(77, 77, 77)' };
    await expect.poll(() => font(scan, '::placeholder')).toEqual(hint);
    for (let n = 0; n <= expected; n++) await enterScan(scan, code);

    for (const [width, height] of [[1440, 900], [390, 844], [320, 760]]) {
      await page.setViewportSize({ width, height });
      await openScopeReceipt(page,mode);
      const header = results.locator('summary').first();
      const grouping = header.locator('.inspection-results-heading');
      const title = grouping.locator('.inspection-results-title');
      const context = grouping.locator('small');
      const chevron = header.locator('.inspection-results-chevron');
      if (width > 760) {
        const [a, b, c] = await Promise.all([title.boundingBox(), context.boundingBox(), chevron.boundingBox()]);
        expect(b.x - a.x - a.width).toBeCloseTo(8, 0);
        expect(Math.abs(a.y + a.height - b.y - b.height)).toBeLessThan(10);
        expect(b.x + b.width).toBeLessThan(c.x);
      } else await expect(context).toBeVisible();

      const units = header.locator('.inspection-results-units');
      await expect(units).toBeInViewport();
      const [number, tail] = await Promise.all([units.boundingBox(), chevron.boundingBox()]);
      expect(number.x + number.width).toBeLessThanOrEqual(tail.x);
      if (isReturn) await expect(header.locator('#orderInfoTitle')).toHaveText('REF-1');

      await expect(results.locator('tr[data-results-delta=over]')).toHaveCount(1);
      const over = results.locator('tr[data-results-delta=over]');
      if (width >= 1201) {
        expect((await font(over.locator('.product-name-inline'))).size).toBeGreaterThanOrEqual(15);
        const recent=section.locator('.inspection-recent-ledger .product-name-inline').first();
        expect((await font(recent)).size).toBeGreaterThanOrEqual(15);
        expect((await font(over.locator('td[data-comparison-label]').first())).size).toBeGreaterThanOrEqual(14);
        expect((await font(section.locator('.inspection-recent-ledger td.sheet-qty').first())).size).toBeGreaterThanOrEqual(14);
      }
      const latest = section.locator('.inspection-recent-ledger .sheet-row').last();
      const [productType, quantityType, clockType] = await Promise.all([
        font(latest.locator('.product-name-inline')),font(latest.locator('.sheet-qty b')),font(isReturn?latest.locator('.sheet-time time'):section.locator('.inspection-sequence-entry:has([aria-current=true]) time')),
      ]);
      expect(quantityType.family).toBe(productType.family);
      expect(clockType.family).toBe(productType.family);
      expect(quantityType.size).toBeGreaterThanOrEqual(13);
      expect(clockType.size).toBeGreaterThanOrEqual(13);
      expect(Number(quantityType.weight)).toBeGreaterThan(Number(clockType.weight));
      const readouts = [over.locator('td[data-comparison-label]').first(), over.locator('.results-delta'),
        over.locator('td:last-child'), page.locator(isReturn?'#returnResultsUnits':'#cartonResultsUnits')];
      for (const readout of readouts) expect((await font(readout)).size).toBeGreaterThanOrEqual(13);
      expect(await font(scan, '::placeholder')).toEqual(hint);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: info.outputPath(mode + '-' + width + '.png'), animations: 'disabled' });
    }
  });
}
