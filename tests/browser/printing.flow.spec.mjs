import { expect } from '@playwright/test';
import { clickReceiptAction, closeScopeReceipt, openScopeReceipt, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

async function interceptPrint(page) {
  await page.evaluate(() => {
    // Mount and render the actual print target without blocking on the native dialog.
    window.print = () => document.dispatchEvent(new Event('beam-test-print'));
    document.addEventListener('beam-test-print', () => { window.printRequested = true; });
  });
}

test('UX-31 Returns comparison, history and native print retain both identifiers and quantity', async ({ beam: page }, info) => {
  await returnsInspection(page);
  await enterScan(page.locator('#barcode'), '0012345678901');
  await interceptPrint(page);
  const report = page.locator('#printReport');
  const originalTitle = await page.title();
  for (const [action, title] of [['print', 'Return Inspection Report'], ['evidence', 'Return Inspection Scan History']]) {
    await clickReceiptAction(page,'#asnShare');
    await page.locator('#'+action).click();
    await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
    await expect(report.locator('h1')).toHaveText(title);
    await expect(report.locator('.pr-wordmark')).toHaveText('Beam');
    await expect(report.locator('.pr-reference')).toContainText('20 Apr 2026');
    await expect(report.locator('[aria-label="Code 128 · DEMO-001"]')).toHaveCount(1);
    await expect(report.locator('.pr-identity-band .pr-external-value')).toHaveText('EX-01');
    await expect(report.locator('.pr-label-work')).toContainText('B2B');
    if (action === 'print') {
      await expect(report.locator('.pr-checked dd')).toHaveText('1 / 5');
      await expect(report.locator('tfoot td').nth(3)).toHaveText('5');
      await expect(report.locator('tfoot td').nth(4)).toHaveText('1');
    await expect(report.locator('.pr-diff-summary')).toHaveCount(1);
      await page.pdf({ path: info.outputPath('returns.pdf'), preferCSSPageSize: true, printBackground: true });
    } else {
      await expect(report.locator('.pr-checked')).toHaveCount(0);
      await expect(report).toContainText('Retained Scans');
      await expect(report).toContainText('Audit Log');
      await expect(report.locator('td').filter({ hasText: /^0012345678901$/ })).toHaveCount(2);
      await page.pdf({ path: info.outputPath('returns-history.pdf'), preferCSSPageSize: true, printBackground: true });
    }
    await page.evaluate(() => { window.printRequested = false; window.dispatchEvent(new Event('afterprint')); });
    await expect(page).toHaveTitle(originalTitle);
    await expect(report).toBeEmpty();
  }
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(report.locator('h1')).toHaveText('Return Inspection Report');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(report).toBeEmpty();
  await expect(page).toHaveTitle(originalTitle);
});

test('Outbound prints the selected carton on paper even in dark mode', async ({ beam: page }, info) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await interceptPrint(page);
  await page.locator('#cartonReport').click();
  const share=page.locator('#cartonShareDialog');
  await expect(share).toHaveAccessibleName('공유');
  await expect(share).toContainText('OUT-1 · BOX-1');
  await share.getByRole('button',{name:/대조 결과 PDF/}).press('Enter');
  await expect(share).toBeVisible();
  expect(await page.evaluate(() => window.printRequested)).toBeFalsy();
  await share.getByRole('button',{name:'닫기'}).click();
  await expect(page.locator('#cartonReport')).toBeFocused();
  await page.locator('#cartonReport').click();
  await share.getByRole('button',{name:/대조 결과 PDF/}).click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);

  const report = page.locator('#printReport');
  await expect(report.locator('h1')).toHaveText('Outbound Inspection Report');
  await expect(report.locator('.pr-label-party')).not.toBeEmpty();
  await expect(report.locator('.pr-label-work')).toHaveText('Carton: BOX-1');
  await expect(report.locator('.pr-external-value')).toHaveText('EXT-1');
  await expect(report.locator('.pr-checked dd')).toHaveText('1 / 3');
  const barcode = report.locator('[aria-label="Code 128 · OUT-1"]');
  await expect(barcode.locator('g rect').first()).toHaveAttribute('x', '10');
  const edge = await barcode.evaluate(svg => {
    const lastBar = svg.querySelector('g rect:last-child');
    return svg.viewBox.baseVal.width - Number(lastBar.getAttribute('x')) - Number(lastBar.getAttribute('width'));
  });
  expect(edge).toBe(10);

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('html')).toHaveCSS('color-scheme', /^(?:only light|light only)$/);
  await expect(report).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const logo = report.getByRole('img', { name: 'Beam', exact: true });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveCSS('transform', 'none');
  await expect(logo.locator('path')).toHaveCount(2);
  const logoBounds = await logo.boundingBox();
  expect(logoBounds.width / logoBounds.height).toBeCloseTo(4.42, 2);
  const bounds = await barcode.boundingBox();
  expect(bounds.width).toBeCloseTo(44 * 96 / 25.4, 0);
  expect(bounds.height).toBeCloseTo(13 * 96 / 25.4, 0);
  await page.pdf({ path: info.outputPath('outbound.pdf'), preferCSSPageSize: true, printBackground: true });
});

for (const { rows, paper } of [{ rows: 23, paper: 'portrait' }, { rows: 114, paper: 'landscape' }]) {
  test('an inspection report preserves all ' + rows + ' sorted items in ' + paper + ' print', async ({ beam: page }, info) => {
    const portrait = paper === 'portrait';
    const receipt = portrait ? 'RET-1001' : 'R'.repeat(80);
    const external = portrait ? 'EXT-1001' : 'EXT-LONG-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ-9876543210-RETURN-OR-OUTBOUND-REFERENCE-00077';
    const seller = portrait ? '가상 매장 · Sample retail store' : '가상 서울 검수 센터 · North Warehouse and Retail Acceptance Counter · East Wing Operations and Consolidated Delivery Desk';
    const raw = Array.from({ length: rows }, (_, index) => {
      const number = rows - index;
      return {
        receipt, external, seller, barcode: String(number).padStart(12, '0'), sku: 'SKU-' + number,
        name: 'Sample item ' + number + ' · 인쇄 검수용 예제 상품', qty: 2,
      };
    });
    await page.locator('#backup').setInputFiles({
      name: 'synthetic-report.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, receipt, data: { raw, sku: [], loc: [] }, scans: [] })),
    });
    await expect(page.locator('#barcode')).toBeEnabled();
    await enterScan(page.locator('#barcode'), raw.at(-1).barcode);
    await interceptPrint(page);
    await clickReceiptAction(page,'#asnShare');
    await page.locator('#print').click();
    await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);

    const report = page.locator('#printReport');
    await expect(report).toHaveAttribute('data-paper', paper);
    await expect(report.locator('.pr-label-party')).toHaveText(seller);
    await expect(report.locator('.pr-external-value')).toHaveText(external);
    await expect(report.locator('tbody tr')).toHaveCount(rows);
    await expect(report.locator('tbody tr').first()).toContainText('Sample item 1 ·');
    await expect(report.locator('tbody tr').last()).toContainText('Sample item ' + rows + ' ·');
    await expect(report.locator('.pr-checked dd')).toHaveText('1 / ' + 2 * rows);
    await expect(report.locator('tfoot td').nth(3)).toHaveText(String(2 * rows));
    await expect(report.locator('tfoot td').nth(4)).toHaveText('1');
    await expect(report.locator('.pr-diff-summary')).toHaveCount(1);
    await page.emulateMedia({ media: 'print' });
    await expect(report.locator('thead')).toHaveCSS('display', 'table-header-group');
    await expect(report.locator('.pr-identity-band')).toHaveCSS('display', 'grid');
    await expect(report.locator('.pr-label-party')).toHaveCSS('overflow-wrap', 'anywhere');
    const pdf = await page.pdf({
      path: info.outputPath(portrait ? 'returns-a4.pdf' : 'returns-long.pdf'), preferCSSPageSize: true, scale: 1, printBackground: true,
    });
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
    if (portrait) expect(pages).toBe(1);
    else expect(pages).toBeGreaterThan(1);
  });
}

test('UX-32/33 Outbound shipment summary stays separate from scoped, rotated A4 labels', async ({ beam: page }, info) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  await interceptPrint(page);
  const report = page.locator('#printReport');
  if(await page.locator('#beamContextPanel').isHidden())await page.locator('#beamContextToggle').click();
  await page.locator('#cartonDispatch').click();
  await expect(report.locator('h1')).toHaveText('Outbound Shipment Summary');
  await expect(report.locator('.pr-external-value')).toHaveText('EXT-1');
  await expect(report.locator('.pr-dispatch-cartons li')).toHaveText(['BOX-1', 'BOX-2']);
  await page.pdf({ path: info.outputPath('shipment.pdf'), preferCSSPageSize: true });
  await page.evaluate(() => { window.printRequested = false; window.dispatchEvent(new Event('afterprint')); });
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await clickReceiptAction(page,'#cartonLabelTrigger');
  await page.locator('#productLabelRotate').click();
  await expect(page.locator('#productLabelOrientation')).toHaveText('297 × 210 mm');
  await page.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
  await expect(report).toHaveAttribute('data-paper', 'product-label');
  await expect(report.locator('.product-label-barcode')).toHaveText(['0001234567890', '0001234567890']);
  await expect(report.locator('.product-label-ref')).toHaveText([/EXT-1.*BOX-1/, /EXT-1.*BOX-1/]);
  await page.emulateMedia({ media: 'print' });
  const label = report.locator('.product-label').first();
  const { width } = await label.boundingBox();
  expect(width).toBeCloseTo((297 - 20) / 2 * 96 / 25.4, 0);
  const bars = await label.locator('.product-label-code svg').boundingBox();
  expect(bars.width).toBeGreaterThan(0);
  expect(bars.width).toBeLessThan(width);
  await page.pdf({ path: info.outputPath('labels.pdf'), preferCSSPageSize: true });
});

test('UX-32 failed browser print restores the title and permits retry', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const originalTitle = await page.title();
  await page.evaluate(() => { window.print = () => { throw Error('Fixture printer unavailable'); }; });
  if(await page.locator('#beamContextPanel').isHidden())await page.locator('#beamContextToggle').click();
  await page.locator('#cartonDispatch').click();
  await expect(page.locator('#beamNoticeStrip')).toContainText('Fixture printer unavailable');
  await expect(page).toHaveTitle(originalTitle);
  await interceptPrint(page);
  if(await page.locator('#beamContextPanel').isHidden())await page.locator('#beamContextToggle').click();
  await page.locator('#cartonDispatch').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
});

test('balanced return differences omit matching items and retain whole-order progress in the A4 report', async ({ beam: page }, info) => {
  const receipt = 'RET-BALANCED';
  const raw = ['00001', '00002', '00003'].map((barcode, i) => ({
    receipt, seller: 'Cry Later Hannam', external: 'EXT-BALANCED', returnTracking: ['000061288402','0000-6128-8402'][i], barcode, sku: 'SKU-' + i, name: ['Zulu Short', 'Alpha Over', 'Matched Widget'][i], qty: i === 2 ? 1 : 3,
  }));
  await page.locator('#backup').setInputFiles({
    name: 'synthetic-balanced-report.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, receipt, data: { raw, sku: [], loc: [] }, scans: [] })),
  });
  const scanner = page.locator('#barcode');
  await expect(scanner).toBeEnabled();
  for (const barcode of ['00001', '00002', '00001', '00002', '00002', '00002', '00003']) await enterScan(scanner, barcode);
  await interceptPrint(page);
  await clickReceiptAction(page,'#asnShare');
  await page.locator('#print').click();
  await page.emulateMedia({ media: 'print' });
  const report = page.locator('#printReport');
  await expect(report.locator('.pr-return-tracking dd')).toHaveText('0000-6128-8402');
  await expect(report.locator('[aria-label="Code 128 · RET-BALANCED"]')).toHaveCount(1);
  await expect(report.locator('.pr-calendar-grid span').first()).toHaveText('Sun');
  await expect(report.locator('.pr-checked dd')).toHaveText('7 / 7');
  await expect(report.locator('.pr-progress strong')).toHaveText('6 / 7');
  await expect(report.locator('.pr-progress svg text')).toHaveCount(2);
  await expect(report.locator('.pr-progress')).toContainText(/Scan 6 · \d\d:\d\d:\d\d/);
  await expect(report.locator('.pr-items-title')).toContainText('Differences');
  await expect(report.locator('tbody tr')).toHaveText([/Alpha Over/, /Zulu Short/]);
  await expect(report.locator('tfoot')).toContainText('Order Total');
  await expect(report.locator('tbody [data-mark="warning"]')).toHaveCount(2);
  await expect(report.locator('tfoot .pr-number').last()).toHaveText('0');
  await expect(report.locator('.pr-diff-summary dd')).toHaveText(['01', '01']);
  await expect(report.locator('.pr-diff-summary [data-mark="short"]')).toBeVisible();
  await expect(report.locator('.pr-diff-summary [data-mark="over"]')).toBeVisible();
  const pdf = await page.pdf({ path: info.outputPath('returns-balanced.pdf'), preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await clickReceiptAction(page,'#asnShare');
  await page.locator('#evidence').click();
  await expect(report.locator('.pr-return-tracking dd')).toHaveText('0000-6128-8402');
});

for (const { carton, scope, expected } of [
  { carton: '', scope: 'Whole location', expected: 5 },
  { carton: 'BOX-1', scope: 'Carton: BOX-1', expected: 3 },
]) {
  test('UX-31 Inventory prints only the active scope: ' + scope, async ({ beam: page }, info) => {
    await loadCartons(page, 'Inventory');
    const button = page.locator('#cartonReport');
    await expect(button).toBeHidden();
    await chooseInventoryScope(page, 'LOC-1', carton);
    await enterScan(page.locator('#cartonScan'), '0001234567890');
    await expect(page.locator('#cartonInspectionCount')).toContainText('1 / ' + expected);
    await interceptPrint(page);
    await clickReceiptAction(page,'#cartonReport');
    await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);

    const report = page.locator('#printReport');
    await expect(report.locator('h1')).toHaveText('Inventory Inspection Report');
    await expect(report.locator('.pr-label-party')).toHaveText('LOC-1');
    await expect(report.locator('.pr-label-work')).toHaveText(scope);
    await expect(report.locator('.pr-checked dd')).toHaveText('1 / ' + expected);
    await expect(report.locator('.pr-external-value')).toHaveCount(0);
    await expect(report.locator('[aria-label="Code 128 · LOC-1"]')).toHaveCount(1);
    await expect(report.locator('.pr-calendar-selected')).not.toBeEmpty();
    await page.pdf({ path: info.outputPath('inventory.pdf'), preferCSSPageSize: true, printBackground: true });
    await page.evaluate(() => {
      window.dispatchEvent(new Event('afterprint'));
      window.dispatchEvent(new Event('beforeprint'));
    });
    await expect(report.locator('.pr-label-work')).toHaveText(scope);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  });
}

test('Inventory uses the shared inspection surfaces at phone and desktop widths', async ({ beam: page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  const panel = page.locator('#cartonInspection');
  const workbench = panel.locator('.inspection-workbench');
  await expect(panel).toHaveClass(/carton-scan-first/);
  const title=panel.locator('.inspection-party-head').getByRole('heading',{name:'LOC-1',exact:true});
  await expect(title).toBeVisible();
  await expect(title).toHaveAttribute('id','cartonInspectionTitle');
  await expect(panel.locator('.inspection-glass-head')).toBeVisible();
  await expect(panel.locator('.beam-term-bar')).toBeHidden();
  await expect(panel.locator('.inspection-scan-dock')).toHaveCSS('position','fixed');
  await expect(panel.locator('#cartonScan')).toHaveCSS('border-radius','999px');
  await expect(workbench).toHaveCSS('color-scheme','light');
  await expect(page.locator('#inventoryRecentScope #cartonCurrent')).toHaveText('Location 전체');
  await expect(page.locator('#inventoryRecentScope #cartonCurrent')).toBeVisible();
  await expect(page.locator('#cartonSheet .inspection-sheet-tab')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const dock = panel.locator('.inspection-scan-dock');
  const narrow = await dock.boundingBox();
  expect(narrow.x).toBeGreaterThanOrEqual(0);
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(320);
  await page.screenshot({ path: info.outputPath('inventory-phone.png') });
  for(let i=0;i<5;i++)await enterScan(page.locator('#cartonScan'), '0001234567890');
  await page.setViewportSize({ width: 1440, height: 760 });
  await page.locator('#theme').click();
  await expect(panel).not.toHaveClass(/carton-scan-first/);
  await expect(workbench).toHaveCSS('color-scheme','dark');
  await expect(page.locator('#outboundScopePopover')).toBeHidden();
  await expect(panel.locator('#cartonReport')).toBeInViewport();
  await expect(panel.locator('#cartonScanCase')).toBeHidden();
  const history=panel.locator('#cartonHistory tbody tr[data-sequence-row]');
  const pins=panel.getByRole('region',{name:'고정된 스캔',exact:true});
  const excess=pins.locator('tr[data-sequence-row]:has([data-cell-state=excess])');
  await expect(history).toHaveCount(5);
  await expect(history.locator('[data-cell-state=excess]')).toHaveCount(0);
  await expect(excess).toHaveCount(1);
  await expect(pins.getByRole('button',{name:'스캔 6 · 초과'})).toHaveAttribute('aria-controls',await excess.getAttribute('id'));
  await page.evaluate(() => window.scrollTo(0,0));
  const dockTop=(await dock.boundingBox()).y;
  for(const row of [history.last(),excess]){
   const box=await row.boundingBox();
   expect(box.y+box.height).toBeLessThanOrEqual(dockTop);
  }
  await page.screenshot({ path: info.outputPath('inventory-desktop.png') });
});

test('Inventory print does not export an alternate count or outdated scan results', async ({ beam: page }) => {
  await loadCartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  const button = page.locator('#cartonReport');
  const scan = page.locator('#cartonScan');
  await enterScan(scan, '0001234567890');
  await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  await expect(button).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(page.locator('#printReport')).toBeEmpty();

  await chooseInventoryScope(page, 'LOC-1');
  await expect(button).toBeEnabled();
  await interceptPrint(page);
  await page.evaluate(() => {
    Object.defineProperty(document.fonts, 'ready', {
      configurable: true,
      value: new Promise(resolve => { window.releasePrintFonts = resolve; }),
    });
  });
  const originalTitle = await page.title();
  await clickReceiptAction(page,'#cartonReport');
  await expect(page).not.toHaveTitle(originalTitle);
  await closeScopeReceipt(page,'inventory');
  await page.locator('#cartonUndo').click();
  await page.evaluate(() => {
    delete document.fonts.ready;
    window.releasePrintFonts();
  });
  await expect(page).toHaveTitle(originalTitle);
  expect(await page.evaluate(() => window.printRequested)).toBeUndefined();
  await clickReceiptAction(page,'#cartonReport');
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
  await expect(page.locator('#printReport .pr-checked dd')).toHaveText('0 / 5');
});
