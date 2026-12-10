import { expect } from '@playwright/test';
import { openScopeReceipt, enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('Results uses one centered chevron per control and the party tracking ratio',async({beam:page},info)=>{
 await returnsInspection(page);
 await enterScan(page.locator('#barcode'),'0012345678901');
 const panel=page.locator('#results'),heading=panel.locator('summary'),disclosure=heading.locator('svg');
 const filter=panel.locator('#filter'),mark=panel.locator('.inspection-ledger-filter svg');
 for(const width of [1440,390,360,320]){
  await page.setViewportSize({width,height:900});
  await openScopeReceipt(page);
  await expect(disclosure).toBeVisible();
  await expect(mark).toBeVisible();
  const [h,d,f,m]=await Promise.all([heading.boundingBox(),disclosure.boundingBox(),filter.boundingBox(),mark.boundingBox()]);
  const center=box=>box.y+box.height/2;
  expect(Math.abs(center(d)-center(h))).toBeLessThanOrEqual(2);
  expect(Math.abs(center(m)-center(f))).toBeLessThanOrEqual(2);
  expect(Math.abs(center(d)-center(m))).toBeLessThanOrEqual(2);
  expect(d.x+d.width).toBeLessThan(f.x);
  const [title,units]=await Promise.all([heading.locator('.inspection-results-title').boundingBox(),heading.locator('.inspection-results-units').boundingBox()]);
  const overlaps=title.x+title.width>units.x&&units.x+units.width>title.x&&title.y+title.height>units.y&&units.y+units.height>title.y;
  expect(overlaps).toBe(false);
  expect(f.x+f.width-m.x-m.width).toBeGreaterThanOrEqual(7);
  const tracking=locator=>locator.evaluate(el=>{const s=getComputedStyle(el);return parseFloat(s.letterSpacing)/parseFloat(s.fontSize);});
  expect(await tracking(heading.locator('.inspection-results-title'))).toBeCloseTo(await tracking(page.locator('#beamWorkName')),3);
  await expect(heading).toHaveJSProperty('tagName','SUMMARY');
  expect(await heading.evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
  await page.screenshot({path:info.outputPath('results-header-'+width+'.png')});
 }
 await filter.selectOption('ok');
 await expect(filter).toHaveValue('ok');
 await heading.focus();await heading.press('Space');
 await expect(panel).not.toHaveAttribute('open','');
 await expect(filter).toBeHidden();
 await heading.press('Enter');
 await expect(filter).toHaveValue('ok');
});
