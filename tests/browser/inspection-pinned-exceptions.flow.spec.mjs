import {expect} from '@playwright/test';
import {chooseInventoryScope,chooseOutboundCarton,enterScan,loadCartons,openReturnsFixtureOrder,test} from './beam-fixture.mjs';

test('Returns pins unresolved quantities above chronological scans and clears them after undo',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:850});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>{
  const animate=Element.prototype.animate;
  window.scanRoll=[];
  Element.prototype.animate=function(frames,options){
   if(this.classList.contains('inspection-sequence-layout'))window.scanRoll.push(this.id);
   return animate.call(this,frames,options);
  };
 });
 const order={receipt:'ASC-PIN',external:'REF-PIN',seller:'Fictional store',returnChannel:'b2b',returnTracking:'1111-2222-3333'};
 const raw=[
  {...order,sku:'JACKET-A',barcode:'0012345678901',name:'Field jacket / Black',qty:1},
  {...order,sku:'SHIRT-B',barcode:'0012345678902',name:'Crew shirt / White',qty:60},
 ];
 await page.locator('#backup').setInputFiles({name:'pin-fixture.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 const input=page.locator('#barcode'),pins=page.locator('#scanActivitySection .inspection-pinned-exceptions');
 await expect(pins).toBeHidden();
 for(const code of ['0012345678901','0012345678901','UNKNOWN-A'])await enterScan(input,code);
 await expect(pins.locator('[data-sequence-row]')).toHaveCount(2);
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['2','3']);
 await expect(pins.locator('[data-sequence-row]').first()).toContainText('Field jacket');
 await expect(pins.locator('[data-sequence-row]').first().locator('time')).toHaveAttribute('datetime',/T/);
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(1);
 const pinToCard=async()=>Math.abs((await pins.boundingBox()).y-(await page.locator('#lastScanned').boundingBox()).y);
 await expect.poll(pinToCard).toBeLessThanOrEqual(1);
 for(let i=0;i<20;i++)await enterScan(input,'0012345678902');
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#23');
 await expect(page.locator('#scanActivity tbody')).not.toContainText('UNKNOWN-A');
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['2','3']);
 await expect(pins.locator('[data-sequence-row]').last()).toContainText('UNKNOWN-A');
 await pins.getByRole('button',{name:'스캔 2 · 초과'}).click();
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#2');
 expect(await page.evaluate(()=>window.scanRoll)).toContain('scanActivity');
 expect(await page.evaluate(()=>window.scanRoll)).not.toContain('');
 const viewport=page.locator('#scanActivityViewport');
 await expect.poll(pinToCard).toBeLessThanOrEqual(1);
 const pinTop=(await pins.boundingBox()).y;
 await viewport.evaluate(el=>el.scrollTop=0);
 expect((await pins.boundingBox()).y).toBeCloseTo(pinTop,0);
 await page.screenshot({path:info.outputPath('desktop-pins.png')});
 await enterScan(input,'UNKNOWN-A');
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['2','3','24']);
 await expect(pins.locator('[data-sequence-row]').last().locator('.sheet-qty')).toHaveText('1EA');
 await page.locator('#undo').click();
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['2','3']);
 await page.locator('#activityMinimize').click();
 await expect(viewport).toBeHidden();
 await expect(pins).toBeVisible();
});

for(const kind of ['Inventory','Outbound']){
 test(kind+' on a phone pins only the active scope and keeps the count correct',async({beam:page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await loadCartons(page,kind);
  if(kind==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');
  else await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const input=page.locator('#cartonScan'),pins=page.locator('#cartonHistoryPanel .inspection-pinned-exceptions');
  const unknown=pins.locator('tr:has([data-cell-state=unknown])');
  await enterScan(input,'0999900012345');
  await expect(unknown).toContainText('0999900012345');
  await page.locator('#cartonUndo').click();
  await expect(pins).toBeHidden();
  for(let i=0;i<4;i++)await enterScan(input,'0001234567890');
  await expect(pins.locator('tr:has([data-cell-state=excess])')).toContainText('Field jacket');
  await enterScan(input,'0999900012345');
  await enterScan(input,'0999900098765');
  await expect(pins.locator('[data-sequence-row]')).toHaveCount(2);
  await pins.getByRole('button',{name:'다음 고정 스캔'}).click();
  await expect(unknown).toContainText('0999900098765');
  await pins.getByRole('button',{name:'이전 고정 스캔'}).click();
  await expect(unknown).toContainText('0999900012345');
  await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['4','5']);
  await expect(page.locator('#cartonHistory [data-scan-ordinal="6"]')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath('phone-pins.png')});
  const open=page.locator('#cartonActivityExpand');
  await open.click();
  const dialog=page.locator('#activityDialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.sheet-row')).toHaveCount(6);
  await expect(dialog.locator('.sheet-row').last()).toContainText('0999900098765');
  await expect(dialog.locator('#historyScope')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
 });
}

test('blind Returns pins an unknown product without inventing an excess',async({beam:page})=>{
 await page.locator('#backup').setInputFiles({name:'blind-pin-fixture.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw:[{receipt:'BLIND-DEMO',seller:'Fictional shop',
   returnChannel:'b2b',sku:'DEMO-SKU',barcode:'0009999999999',qty:2}],loc:[],sku:[]},scans:[]}))});
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('Fictional shop');
 await page.getByRole('button',{name:'Fictional shop',exact:true}).click();
 await page.locator('#physicalWaybill').fill('0001234567890123');
 await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
 const pins=page.locator('#physicalRecentPanel .inspection-pinned-exceptions');
 await enterScan(page.locator('#physicalScan'),'0009900000001');
 await expect(pins.locator('[data-sequence-row]')).toContainText('0009900000001');
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveAttribute('data-verdict','unknown');
 await page.locator('#physicalActivityExpand').click();
 await expect(page.locator('#activityHistory .sheet-row')).toContainText('0009900000001');
 await page.keyboard.press('Escape');
 await expect(pins.locator('tr:has([data-cell-state=excess])')).toHaveCount(0);
 await page.locator('#physicalUndo').click();
 await expect(pins).toBeHidden();
});
