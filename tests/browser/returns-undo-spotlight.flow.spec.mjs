import {expect} from '@playwright/test';
import {enterScan, returnsInspection, test} from './beam-fixture.mjs';

for(const [width, height] of [[1440,900],[390,844]])test('undo emphasizes discrepancy symbols without a top notice at '+width,async({beam:page})=>{
 await page.setViewportSize({width,height});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await returnsInspection(page,{singleOrder:true});
 const barcode=page.locator('#barcode');
 await enterScan(barcode,'0012345678901');
 await enterScan(barcode,'0012345678901');
 const strip=page.locator('#beamNoticeStrip');
 await expect(strip).toBeHidden();
 const observed=await page.evaluate(()=>{
  const undo=document.getElementById('undo'),dock=document.getElementById('scanform');
  const y=dock.getBoundingClientRect().y;
  undo.click();
  return {
   active:document.getElementById('beamTerminal').hasAttribute('data-undo-spotlight'),
   symbols:getComputedStyle(document.querySelector('#returnExceptionStack .inspection-signals')).filter,
   context:getComputedStyle(document.getElementById('scanReadout')).filter,
   y,dockY:dock.getBoundingClientRect().y,
  };
 });
 expect(observed).toMatchObject({active:true,symbols:'none',context:'blur(1.25px)'});
 expect(observed.dockY).toBeCloseTo(observed.y,1);
 await expect(page.locator('.inspection-undo-announcement')).toHaveText('입력 취소 · 1 EA');
 await expect(page.locator('#actual')).toHaveText('1');
 await expect(page.locator('#beamTerminal')).not.toHaveAttribute('data-undo-spotlight', '');
 await expect(strip).toBeHidden();
 await expect(barcode).toBeFocused();
});

test('undo leaves the console unblurred in reduced motion',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const filter=await page.evaluate(()=>{
  document.getElementById('undo').click();
  return getComputedStyle(document.getElementById('scanReadout')).filter;
 });
 expect(filter).toBe('none');
 await expect(page.locator('.inspection-undo-announcement')).toHaveText('입력 취소 · 1 EA');
});
