import { expect } from '@playwright/test';
import { test, enterScan } from './beam-fixture.mjs';
import { workbook, attachReference } from './intake-fixture.mjs';
import { BinaryBitmap, HybridBinarizer, RGBLuminanceSource, Code128Reader } from '@zxing/library';

async function readRenderedBarcode(page, svg) {
  const png = await svg.screenshot({ animations: 'disabled' });
  const raster = await page.evaluate(async base64 => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    const gray = [];
    for (let i=0; i<data.length; i+=4) gray.push((data[i]+2*data[i+1]+data[i+2])>>2);
    return { width: image.width, height: image.height, gray };
  }, png.toString('base64'));
  const source = new RGBLuminanceSource(Uint8ClampedArray.from(raster.gray), raster.width, raster.height);
  return new Code128Reader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

for (const width of [320,390,1440]) test('B2C launcher matches search barcode readability at '+width, async ({ beam: page },info) => {
  await page.setViewportSize({width,height:width<=390?844:900});
  const asn = '00001234';
  await attachReference(page, ...workbook('2',false,{asn,waybill:'001234',customer:'Intake Demo'}));
  await page.locator('[data-beam-mode=b2c]').click();
  await page.locator('#beamQuery').fill('Intake Demo');
  const search = page.locator('#beamStage [data-center=true] .beam-ticket-code-plate svg');
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute('aria-label', new RegExp(asn+'$'));
  const searchSize = await search.boundingBox();
  await page.screenshot({path:info.outputPath('search.png')});
  expect(await readRenderedBarcode(page,search)).toBe(asn);
  await page.locator('#beamHomeBack').click();
  const dialog=page.locator('#beamCommand');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-launch-channel=b2c]')).toBeVisible();
  await dialog.locator('[data-launch-channel=b2c]').click();
  await enterScan(dialog.locator('#beamCommandValue'), 'Intake Demo');
  const selected = dialog.locator('#beamCommandMatches [data-center=true]');
  const svg = selected.locator('.beam-ticket-code-plate svg');
  await expect(svg).toBeVisible();
  const size = await svg.boundingBox();
  await page.screenshot({path:info.outputPath('launcher.png')});
  expect(size.height).toBeGreaterThanOrEqual(searchSize.height-1);
  expect(size.width).toBeGreaterThanOrEqual(searchSize.width-1);
  await expect(svg).toBeInViewport({ratio: .99});
  await expect(selected.locator('.beam-paper-top .beam-ticket-code-plate svg')).toHaveCount(1);
  expect(await readRenderedBarcode(page,svg)).toBe(asn);
});

test('paging B2C candidates keeps the full-size barcode bound to the selected order', async ({ beam: page }) => {
  await attachReference(page, ...workbook('2',false,{asn:'00001234',waybill:'001234',customer:'Intake Demo'}));
  await page.locator('#beamHomeBack').click();
  const dialog=page.locator('#beamCommand');
  await expect(dialog.locator('[data-launch-channel=b2c]')).toBeVisible();
  await dialog.locator('[data-launch-channel=b2c]').click();
  await enterScan(dialog.locator('#beamCommandValue'), 'PRODUCT-A');
  const selected=dialog.locator('#beamCommandMatches [data-center=true]');
  const code=selected.locator('.beam-paper-top .beam-ticket-code-plate svg');
  await expect(selected).toHaveAttribute('data-quick','true');
  const previous=await readRenderedBarcode(page,code);
  const candidates=['00001234','RET-103','RET-104'];
  expect(candidates).toContain(previous);
  await dialog.locator('.launcher-reel-pager button').last().click();
  await expect(selected).toHaveAttribute('data-quick','true');
  const next=await readRenderedBarcode(page,code);
  expect(candidates).toContain(next);
  expect(next).not.toBe(previous);
  await expect(dialog.locator('[data-center=false][data-quick=true]')).toHaveCount(0);
  await expect(selected.locator('.beam-ticket-pda-caption b')).toHaveText(next);
  await expect(page.locator('#barcode')).toBeHidden();
});
