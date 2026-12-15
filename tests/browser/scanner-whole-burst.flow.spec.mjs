import {expect} from '@playwright/test';
import {dispatchScannerKeys,trustedScanner} from './scanner-fixture.mjs';
import {chooseInventoryScope,chooseOutboundCarton,enterScan,loadCartons,returnsInspection,test} from './beam-fixture.mjs';

// The Playwright clock replaces Event.timeStamp. Keep actual input stamps here.
test.use({fixedInspectionClock:false});

async function observe(page,delayAtEnter=0){
 await page.evaluate(delay=>{
  const getter=Object.getOwnPropertyDescriptor(Event.prototype,'timeStamp')?.get;
  if(!getter||!getter.toString().includes('[native code]'))throw Error('Scanner timing test requires the actual browser event clock');
  const strokes=[];window.scannerProofStrokes=strokes;
  window.addEventListener('keydown',e=>{
   const at=e.timeStamp;
   // The native event already exists. Delay earlier capture listeners, not
   // the physical/logical stroke. No synthetic replacement or fake timestamp.
   if(e.key==='Enter'&&delay){
    const end=performance.now()+delay;
    while(performance.now()<end){}
   }
   strokes.push({key:e.key,at,handledAt:performance.now(),trusted:e.isTrusted});
  },{capture:true});
 },delayAtEnter);
 return ()=>page.evaluate(()=>window.scannerProofStrokes);
}
const pause=page=>page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,80)));

for(const workflow of ['Returns','Inventory','Outbound']){
 test(workflow+' rejects the whole interrupted hardware-like barcode, then retains the exact rescan',async({beam:page})=>{
  const returns=workflow==='Returns';
  const code=returns?'0012345678901':'0001234567890';
  if(returns)await returnsInspection(page,{singleOrder:true});
  else{
   await loadCartons(page,workflow);
   if(workflow==='Inventory')await chooseInventoryScope(page,'LOC-1');
   else await chooseOutboundCarton(page,'OUT-1','BOX-1');
  }
  // Carton selection paints before its persisted completion has been read.
  // Begin the packet only after scanning is enabled and then blur it on purpose.
  await expect(page.locator(returns?'#barcode':'#cartonScan')).toBeEnabled();
  const entries=page.locator(returns?'#scanActivitySection [data-sequence-row]':'#cartonHistoryPanel [data-sequence-row]');
  await expect(entries).toHaveCount(0);
  await page.evaluate(()=>document.activeElement.blur());
  expect(await page.evaluate(()=>document.activeElement===document.body)).toBe(true);
  const strokes=await observe(page),session=await page.context().newCDPSession(page);
  try{
   await dispatchScannerKeys(session,code.slice(0,6));
   await pause(page);
   await dispatchScannerKeys(session,[...code.slice(6),'Enter']);
  }finally{await session.detach();}
  const observed=await strokes();
  expect(observed.map(stroke=>stroke.key)).toEqual([...code,'Enter']);
  expect(observed.every(stroke=>stroke.trusted)).toBe(true);
  expect(observed[6].at-observed[5].at).toBeGreaterThan(45);
  expect(observed[6].at-observed[5].at).toBeLessThan(1_000);
  await expect(entries).toHaveCount(0);
  await expect(page.locator(returns?'#feedback':'#cartonFeedback')).toHaveText('스캔 입력란에서 다시 찍어 주세요.');
  await trustedScanner(page,code);
  await expect(entries).toHaveCount(1);
  if(returns)await expect(page.locator('#lastScannedBarcode')).toHaveText(code);
  else await expect(entries.first()).toHaveAttribute('data-result','accepted');
 });

 test(workflow+' accepts a genuinely fast source cadence despite a late dispatch pause, never its tail',async({beam:page})=>{
  const returns=workflow==='Returns';
  const code=returns?'0012345678901':'0001234567890';
  if(returns)await returnsInspection(page,{singleOrder:true});
  else{
   await loadCartons(page,workflow);
   if(workflow==='Inventory')await chooseInventoryScope(page,'LOC-1');
   else await chooseOutboundCarton(page,'OUT-1','BOX-1');
  }
  // Carton selection paints before its persisted completion has been read.
  // Begin the packet only after scanning is enabled and then blur it on purpose.
  await expect(page.locator(returns?'#barcode':'#cartonScan')).toBeEnabled();
  await page.evaluate(()=>document.activeElement.blur());
  expect(await page.evaluate(()=>document.activeElement===document.body)).toBe(true);
  const strokes=await observe(page,160),session=await page.context().newCDPSession(page);
  try{await dispatchScannerKeys(session,[...code,'Enter']);}finally{await session.detach();}
  const observed=await strokes();
  expect(observed.map(stroke=>stroke.key)).toEqual([...code,'Enter']);
  expect(observed.every(stroke=>stroke.trusted)).toBe(true);
  expect(observed.at(-1).handledAt-observed.at(-2).handledAt).toBeGreaterThan(110);
  expect(observed.at(-1).at-observed.at(-2).at).toBeLessThanOrEqual(110);
  expect(observed.at(-1).at-observed.at(-2).at).toBeGreaterThanOrEqual(0);
  const entries=page.locator(returns?'#scanActivitySection [data-sequence-row]':'#cartonHistoryPanel [data-sequence-row]');
  await expect(entries).toHaveCount(1);
  if(returns)await expect(page.locator('#lastScannedBarcode')).toHaveText(code);
  else await expect(entries.first()).toHaveAttribute('data-result','accepted');
 });
}

test('a routed prefix never submits its tail through a newly focused dedicated editable scan field',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const field=page.locator('#barcode'),rows=page.locator('#scanActivitySection [data-sequence-row]');
 const value='0012345678901';
 await field.fill('operator draft');
 await page.evaluate(()=>document.activeElement.blur());
 // Start outside the field while it is empty and then preserve what the
 // worker focuses/chooses during the transition, not a stale prior value.
 await field.evaluate(node=>{node.value='';});
 const session=await page.context().newCDPSession(page);
 try{
  await dispatchScannerKeys(session,value.slice(0,6));
  await field.evaluate(node=>{node.value='operator draft';node.focus();node.setSelectionRange(0,node.value.length);});
  await dispatchScannerKeys(session,[...value.slice(6),'Enter']);
 }finally{await session.detach();}
 await expect(rows).toHaveCount(0);
 await expect(field).toHaveValue('operator draft');
 expect(await field.evaluate(node=>[node.selectionStart,node.selectionEnd])).toEqual([0,14]);
 await expect(page.locator('#feedback')).toHaveText('스캔 입력란에서 다시 찍어 주세요.');
 await enterScan(field,value);
 await expect(rows).toHaveCount(1);
 await expect(page.locator('#lastScannedBarcode')).toHaveText(value);
});

test('late Carton barcode Enter cannot copy a badge, while the next bare Enter still copies',async({beam:page})=>{
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 const code='0001234567890';
 await enterScan(page.locator('#cartonScan'),code);
 const badge=page.locator('#cartonLastSku');
 await badge.focus();
 await page.evaluate(()=>{
  window.cartonProofCopies=0;
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{window.cartonProofCopies++;}}});
 });
 const session=await page.context().newCDPSession(page),strokes=await observe(page);
 try{
  await dispatchScannerKeys(session,code);
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,150)));
  await dispatchScannerKeys(session,['Enter']);
 }finally{await session.detach();}
 const observed=await strokes();expect(observed.at(-1).at-observed.at(-2).at).toBeGreaterThan(110);
 await expect(page.locator('#cartonFeedback')).toHaveText('스캔 입력란에서 다시 찍어 주세요.');
 expect(await page.evaluate(()=>window.cartonProofCopies)).toBe(0);
 await expect(page.locator('#cartonHistoryPanel [data-sequence-row]')).toHaveCount(1);
 await badge.press('Enter');
 await expect.poll(()=>page.evaluate(()=>window.cartonProofCopies)).toBe(1);
});

test('trusted half-packet is cancelled across actual document route ownership before reaching the new scope',async({beam:page})=>{
 await page.evaluate(async()=>{
  const frame=document.createElement('iframe');frame.title='Exact router boundary proof';
  document.body.append(frame);
  const child=frame.contentDocument,childWindow=frame.contentWindow;
  const module=await import(new URL('platform/inspection-input.js',document.baseURI).href);
  let current='returns';window.routerProof=[];
  const route=label=>({root:child.body,visible:()=>current===label,canScan:()=>current===label,
   scope:()=>label==='returns'?'ORIGINAL-ASN':'NEW-CARTON',back:()=>false,
   scan:value=>window.routerProof.push([label,'scan',value]),
   rejectedScan:()=>window.routerProof.push([label,'refused'])});
  const input=module.createInspectionInput(child,childWindow);
  input.bindCartons(route('carton'));input.bindReturns(route('returns'));
  child.body.tabIndex=-1;child.body.focus();window.moveProofScope=()=>{current='carton';};
 });
 const code='0012345678901',session=await page.context().newCDPSession(page);
 try{
  await dispatchScannerKeys(session,code.slice(0,6));
  await page.evaluate(()=>window.moveProofScope());
  await dispatchScannerKeys(session,['Shift',...code.slice(6),'Enter']);
  expect(await page.evaluate(()=>window.routerProof)).toEqual([['carton','refused']]);
  await dispatchScannerKeys(session,[...code,'Enter']);
  expect(await page.evaluate(()=>window.routerProof)).toEqual([['carton','refused'],['carton','scan',code]]);
 }finally{await session.detach();}
});

test('a complete trusted Returns frame still scans once on a focused badge after delayed delivery',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const code='0012345678901';
 await enterScan(page.locator('#barcode'),code);
 const badge=page.locator('#lastScannedSku');
 await badge.focus();
 await page.evaluate(()=>{
  window.delayedBadgeCopies=0;
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{window.delayedBadgeCopies++;}}});
 });
 const strokes=await observe(page,280),session=await page.context().newCDPSession(page);
 try{await dispatchScannerKeys(session,[...code,'Enter']);}finally{await session.detach();}
 const observed=await strokes();
 expect(observed.at(-1).handledAt-observed.at(-2).handledAt).toBeGreaterThan(250);
 expect(observed.at(-1).at-observed.at(-2).at).toBeLessThanOrEqual(110);
 await expect(page.locator('#scanActivitySection [data-sequence-row]')).toHaveCount(2);
 await expect(page.locator('#lastScannedBarcode')).toHaveText(code);
 expect(await page.evaluate(()=>window.delayedBadgeCopies)).toBe(0);
});

test('no interrupted wedge can overwrite a FULL quantity editor on Enter or blur, but manual correction still works',async({beam:page})=>{
 const {combinedWorkbook}=await import('./reference-fixture.mjs');
 const workbook=combinedWorkbook({pickingName:'Outbound Carton',picking:[
  ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store','Verification Unit','Units per Case','Case Barcode'],
  ['OUT-SAFE','BOX-1','0001234567890','SKU-A','Fictional article','10','Gamma Annex','CASE','10','CASE-TEN'],
 ]});
 await loadCartons(page,'Outbound',workbook);
 await chooseOutboundCarton(page,'OUT-SAFE','BOX-1');
 await page.locator('#cartonScanCase').click();
 await enterScan(page.locator('#cartonScan'),'CASE-TEN');
 const count=page.locator('#cartonCount'),units=page.locator('.case-edit-input');
 const edit=page.locator('#cartonHistory').getByRole('button',{name:/박스당 수량 수정/});
 await expect(count).toContainText('정상 10 / 전체 예정 10');
 const code='00123456789',session=await page.context().newCDPSession(page);
 try {
  await page.evaluate(()=>document.activeElement.blur());
  await dispatchScannerKeys(session,code.slice(0,6));
  await edit.evaluate(node=>node.click());
  await expect(units).toBeFocused();
  await dispatchScannerKeys(session,[...code.slice(6),'Enter']);
  await expect(units).toHaveValue('10');
  await expect(page.locator('#cartonFeedback')).toHaveText('수정란에는 수량만 입력하세요.');
  await expect(count).toContainText('정상 10 / 전체 예정 10');

  await units.selectText();
  await dispatchScannerKeys(session,code.slice(0,6));
  await pause(page);
  await dispatchScannerKeys(session,[...code.slice(6),'Enter']);
  await expect(units).toHaveValue('10');
  await expect(count).toContainText('정상 10 / 전체 예정 10');

  await units.selectText();
  await dispatchScannerKeys(session,code);
  await units.blur();
  await expect(units).toHaveCount(0);
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await edit.click();
  await enterScan(units,'4');
  await expect(count).toContainText('정상 4 / 전체 예정 10');
 } finally {await session.detach();}
});
