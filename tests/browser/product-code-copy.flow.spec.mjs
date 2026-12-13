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
   await expect(code).toHaveAttribute('data-copy-feedback','복사됨');
   await expect(page.locator('#beamProductCopyStatus')).toHaveText('복사됨');
   await expect(page.locator('#beamNoticeAnnounce')).not.toContainText('복사');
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
 await expect(page.locator('#lastScannedSku')).toHaveAttribute('data-copy-feedback','복사 실패');
 await expect(page.locator('#beamProductCopyStatus')).toContainText('복사하지 못했어요');
 await expect(page.locator('#beamNoticeAnnounce')).not.toContainText('복사');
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

test('scan dock focus uses a surface cue while preserving forced-color focus',async ({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const field=page.locator('#barcode');
 await field.focus();
 await expect(field).toBeFocused();
 const readFocus=()=>field.evaluate(el=>{
  const styles=getComputedStyle(el);
  return {outline:styles.outlineStyle,filter:styles.filter};
 });
 await expect.poll(readFocus).toMatchObject({outline:'none',filter:'brightness(0.91)'});
 await page.emulateMedia({forcedColors:'active'});
 await expect.poll(async()=>(await readFocus()).outline).toBe('solid');
 await enterScan(field,barcode);
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
});
