import { expect } from '@playwright/test';
import { openScopeReceipt, enterScan, loadCartons, loadReturnsFixture, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

async function checkLayout(page, info, workflow, width) {
  await page.setViewportSize({width, height: 900});
  await openScopeReceipt(page,workflow);
  const result = await page.evaluate(workflow => {
    const selector = workflow === 'returns'
      ? '#returnPrimaryActions :is(#receiptBarcode,#asnShare,#confirmInspection), .return-scope-progress #activeOrderInfo, #barcode'
      : '.carton-sheet-tools button, #outboundScopeInfo, #cartonScan';
    const controls = [...document.querySelectorAll(selector)].map(button => {
      const box = button.getBoundingClientRect();
      return {id: button.id, x: box.x, y: box.y, width: box.width, height: box.height};
    }).filter(box => box.width && box.height);
    return {viewport: innerWidth, document: document.documentElement.scrollWidth, controls};
  }, workflow);
  expect(result.document).toBeLessThanOrEqual(result.viewport);
  expect(result.controls.map(box=>box.id)).toEqual(expect.arrayContaining(
    workflow==='returns'?['activeOrderInfo','receiptBarcode','asnShare','confirmInspection','barcode']:
      ['outboundScopeInfo','cartonLabelTrigger','cartonReport','cartonFinish','cartonScan']
  ));
  for (const [index, first] of result.controls.entries()) {
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.x + first.width).toBeLessThanOrEqual(width);
    for (const second of result.controls.slice(index + 1)) {
      const overlaps = first.x < second.x + second.width && first.x + first.width > second.x &&
        first.y < second.y + second.height && first.y + first.height > second.y;
      expect(overlaps, `${first.id} overlaps ${second.id} at ${width}`).toBe(false);
    }
  }
  await page.screenshot({path: info.outputPath(`${workflow}-${width}.png`), fullPage: true});
}

test('Returns keeps its selected-order controls and scanner in the responsive layout', async ({beam: page}, info) => {
  await loadReturnsFixture(page);
  await openReturnsFixtureOrder(page);
  await enterScan(page.locator('#barcode'), '0012345678901');
  for (const width of [1440, 1280, 720]) await checkLayout(page, info, 'returns', width);
});

test('Outbound keeps carton outputs and scanner in the responsive layout', async ({beam: page}, info) => {
  await loadCartons(page, 'Outbound');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  for (const width of [1440, 1280, 720]) await checkLayout(page, info, 'outbound', width);
});
