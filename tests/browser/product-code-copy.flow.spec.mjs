import { expect } from '@playwright/test';
import { enterScan, openScopeReceipt, returnsInspection, loadCartons, chooseInventoryScope, test } from './beam-fixture.mjs';

// The Playwright clock replaces Event.timeStamp. Keep actual input stamps here.
test.use({fixedInspectionClock:false});

const barcode = '0012345678901';

async function sendScannerKeys(session,code){
 const send=(type,key)=>session.send('Input.dispatchKeyEvent',{
  type,key,code:key==='Enter'?'Enter':`Digit${key}`,
  text:type==='keyDown'&&key!=='Enter'?key:undefined,
  windowsVirtualKeyCode:key==='Enter'?13:key.charCodeAt(0),
 });
 await Promise.all([...code].flatMap(key=>[send('keyDown',key),send('keyUp',key)]));
}

async function watchCopies(page){
 await page.evaluate(()=>{
  window.copyCount=0;
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{window.copyCount++;}}});
 });
 return ()=>page.evaluate(()=>window.copyCount);
}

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
 await page.evaluate(()=>{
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

test('trusted rapid scanner suffix on a focused badge records exactly one scan, not a copy',async ({beam:page})=>{
 const copies=await watchCopies(page);
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),barcode);
 const badge=page.locator('#lastScannedSku');await badge.focus();
 const session=await page.context().newCDPSession(page);
 try {await sendScannerKeys(session,[...barcode,'Enter']);}
 finally {await session.detach();}
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(2);
 await expect(page.locator('#lastScannedProgress')).toHaveText('2 / 3 EA');
 await expect(page.locator('#lastScannedBarcode')).toHaveText(barcode);
 await expect(badge).not.toHaveAttribute('data-copy-feedback',/.+/);
 expect(await copies()).toBe(0);
});

test('interrupted scanner input on a focused badge neither copies nor scans a suffix; deliberate shortcuts still work',async ({beam:page})=>{
 const copies=await watchCopies(page);
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),barcode);
 const badge=page.locator('#lastScannedSku');await badge.focus();
 const session=await page.context().newCDPSession(page);
 try {
  await sendScannerKeys(session,barcode.slice(0,6));
  // Deliberate pause across the actual browser input stream, not a fake event.
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,80)));
  await sendScannerKeys(session,[...barcode.slice(6),'Enter']);
 } finally {await session.detach();}
 await expect(page.locator('#feedback')).toHaveText('스캔 입력란에서 다시 찍어 주세요.');
 await expect(page.locator('#lastScannedProgress')).toHaveText('1 / 3 EA');
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
 await expect(badge).not.toHaveAttribute('data-copy-feedback',/.+/);
 expect(await copies()).toBe(0);
 await badge.press('Enter');await expect.poll(copies).toBe(1);
 await badge.press('Space');await expect.poll(copies).toBe(2);
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
});

test('an already-started badge burst cannot copy when scan admission closes before its Enter',async ({beam:page})=>{
 const copies=await watchCopies(page);
 await returnsInspection(page,{singleOrder:true});
 const input=page.locator('#barcode');await enterScan(input,barcode);
 const badge=page.locator('#lastScannedSku');await badge.focus();
 const session=await page.context().newCDPSession(page);
 try {
  await sendScannerKeys(session,barcode);
  await input.evaluate(field=>{field.disabled=true;});
  await sendScannerKeys(session,['Enter']);
 } finally {await session.detach();}
 await expect(page.locator('#feedback')).toHaveText('스캔 입력란에서 다시 찍어 주세요.');
 await expect(page.locator('#lastScannedProgress')).toHaveText('1 / 3 EA');
 expect(await copies()).toBe(0);
 await badge.press('Enter');await expect.poll(copies).toBe(1);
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

test('discrepancy summaries copy exact SKU and barcode without duplicate text or changing inspection',async({beam:page},info)=>{
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await returnsInspection(page,{singleOrder:true});
 const pane=page.locator('#discrepancyPopover'),scan=page.locator('#barcode'),read=()=>page.evaluate(()=>navigator.clipboard.readText());
 for(const mode of ['missing','excess']){
  if(mode==='excess'){await page.setViewportSize({width:390,height:844});for(let i=0;i<4;i++)await enterScan(scan,barcode);}
  await page.locator('#'+mode+'Details').click();
  const row=pane.locator('.discrepancy-product').first(),sku=row.locator('[data-copy-product-code=sku]'),code=row.locator('[data-copy-product-code=barcode]');
  await expect(sku).toHaveCount(1);await expect(code).toHaveCount(1);
  await expect(row.locator('small')).not.toContainText('SKU-A');await expect(row.locator('small')).not.toContainText(barcode);
  await sku.click();await expect.poll(read).toBe('SKU-A');
  await code.press('Space');await expect.poll(read).toBe(barcode);
  await expect(row.locator('b')).toHaveText(mode==='missing'?'-3':'+1');
  if(mode==='missing')await expect(row.locator('[data-return-label]')).toBeVisible();
  const p=await pane.boundingBox();for(const badge of [sku,code]){const b=await badge.boundingBox();expect(b.x).toBeGreaterThanOrEqual(p.x);expect(b.x+b.width).toBeLessThanOrEqual(p.x+p.width);}
  await page.screenshot({path:info.outputPath('discrepancy-'+mode+'.png')});
  await pane.locator('#discrepancyClose').click();
 }
 await enterScan(scan,'UNKNOWN-000012');
 await page.locator('#outsideDetails').click();
 const row=pane.locator('.discrepancy-product').filter({hasText:'UNKNOWN-000012'});
 await expect(row.locator('[data-copy-product-code=sku]')).toHaveCount(0);
 const unknown=row.locator('[data-copy-product-code=barcode]');await expect(unknown).toHaveCount(1);
 const total=await page.locator('#actual').textContent();
 await unknown.click();await expect.poll(read).toBe('UNKNOWN-000012');
 await expect(page.locator('#actual')).toHaveText(total);
});

test('carton discrepancy summaries reuse exact clipboard badges in the selected locale',async({beam:page})=>{
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await loadCartons(page,'Inventory');await chooseInventoryScope(page,'LOC-1');
 await page.locator('#fileMenuButton').click();await page.locator('#language').click();if(await page.locator('#fileMenuPanel').isVisible())await page.locator('#fileMenuButton').click();
 const pane=page.locator('#cartonDiscrepancyPopover');
 await page.locator('#inventoryExceptions [data-kind=short]').click();
 const row=pane.locator('.discrepancy-product').first(),read=()=>page.evaluate(()=>navigator.clipboard.readText());
 const sku=row.locator('[data-copy-product-code=sku]'),barcode=row.locator('[data-copy-product-code=barcode]');
 await expect(sku).toBeVisible();await expect(barcode).toBeVisible();
 const s=await sku.getAttribute('data-copy-value'),b=await barcode.getAttribute('data-copy-value');
 await sku.click();await expect.poll(read).toBe(s);await expect(sku).toHaveAttribute('data-copy-feedback','Copied');
 await barcode.click();await expect.poll(read).toBe(b);
 await expect(barcode).toHaveAttribute('title', 'Barcode: '+b);
 await expect(row.locator('small')).toHaveCount(0);
 await pane.locator('#cartonDiscrepancyClose').click();
 await enterScan(page.locator('#cartonScan'),'UNVERIFIED-DEMO-999');
 await page.locator('#inventoryExceptions [data-kind=unknown]').click();
 const unknown=pane.locator('.discrepancy-product').filter({hasText:'UNVERIFIED-DEMO-999'});
 await expect(unknown.locator('[data-copy-product-code=sku]')).toHaveCount(0);
 await unknown.locator('[data-copy-product-code=barcode]').click();await expect.poll(read).toBe('UNVERIFIED-DEMO-999');
});
