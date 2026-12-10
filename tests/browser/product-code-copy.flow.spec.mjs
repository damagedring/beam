import { expect } from '@playwright/test';
import { enterScan, openScopeReceipt, returnsInspection, test } from './beam-fixture.mjs';

const barcode = '0012345678901';

for (const mobile of [false, true]) {
 test.describe(mobile ? 'phone' : 'desktop', () => {
  test.use(mobile ? { viewport: { width:390,height:844 }, isMobile:true, hasTouch:true } : {});
  test('copies product identifiers without consuming a scan', async ({beam:page}) => {
   await page.context().grantPermissions(['clipboard-read','clipboard-write']);
   await returnsInspection(page,{singleOrder:true});
   const scan = page.locator('#barcode');
   const sku = page.locator('#lastScannedSku');
   const code = page.locator('#lastScannedBarcode');
   const read = () => page.evaluate(() => navigator.clipboard.readText());
   await expect(code).toBeHidden();
   await enterScan(scan,barcode);
   await scan.focus();
   if(mobile) await code.tap(); else await code.click();
   await expect.poll(read).toBe(barcode);
   if(!mobile) await expect(scan).toBeFocused();
   await expect(page.locator('#beamNoticeAnnounce')).toHaveText('상품 바코드를 복사했어요.');
   await sku.press('Space');
   await expect.poll(read).toBe(await sku.textContent());
   await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
   await openScopeReceipt(page);
   const resultCode=page.locator('.inspection-results-body [data-copy-product-code=barcode]').filter({hasText:barcode}).first();
   if(mobile) await resultCode.tap(); else await resultCode.click();
   await expect.poll(read).toBe(barcode);
   await expect(resultCode).toBeVisible();
  });
 });
}

test('denied clipboard gives feedback and retains the scan',async ({beam:page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new DOMException('Denied','NotAllowedError'))}});
 });
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),barcode);
 await page.locator('#lastScannedSku').click();
 await expect(page.locator('#beamNoticeAnnounce')).toContainText('복사하지 못했어요');
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
});

test('scanner suffix on a focused badge records a scan, not a copy',async ({beam:page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>{ window.copyCount=(window.copyCount||0)+1; }}});
 });
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),barcode);
 await page.locator('#lastScannedSku').focus();
 await page.keyboard.type(barcode);
 await page.keyboard.press('Enter');
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(2);
 expect(await page.evaluate(()=>window.copyCount||0)).toBe(0);
});
