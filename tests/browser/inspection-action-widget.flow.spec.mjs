import { expect } from '@playwright/test';
import { openLegacyReturnsSearch, goBeamHome, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

const fill=node=>node.evaluate(e=>getComputedStyle(e).backgroundColor);
const glyph=node=>node.evaluate(e=>getComputedStyle(e).getPropertyValue('--inspection-signal-ring').trim());
const center=box=>box.y+box.height/2;

for(const width of [390,1440]){
 test('Returns shares quiet and detected signal states at '+width,async({beam:page},info)=>{
  await page.setViewportSize({width,height:900});
  const raw=[{receipt:'UI-ASN',external:'UI-01',seller:'Demo store',returnTracking:'1111-2222-3333',returnChannel:'b2b',
   barcode:'0012345678901',sku:'UI-SKU',name:'Training item',qty:2}];
  await page.locator('#backup').setInputFiles({name:'widget-demo.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
  await openReturnsFixtureOrder(page);
  const cap=page.locator('#returnExceptionStack'), widget=page.locator('#returnPrimaryActions');
  const short=cap.locator('[data-kind=short] svg'),over=cap.locator('[data-kind=excess] svg');
  const unknown=cap.locator('[data-kind=unknown] svg'),scan=page.locator('#barcode');
  await expect(widget).toBeVisible();
  await expect(page.locator('#inventoryExceptions')).toBeHidden();
  await cap.locator('button').first().click({trial:true});
  const quiet=await fill(cap);
  expect(quiet).toBe(await fill(widget));
  expect(await glyph(short)).toBe(await glyph(unknown));
  const capBox=await cap.boundingBox();
  const identity=await page.locator(width>760?'#beamWorkNav':'#beamWorkName').boundingBox();
  expect(center(capBox)).toBeCloseTo(center(identity),0);
  if(width>760)expect(capBox.x+capBox.width/2).toBeCloseTo(width/2,0);
  else expect(capBox.x).toBeGreaterThanOrEqual(identity.x+identity.width);
  await enterScan(scan,'0012345678901');
  await expect(cap).toHaveAttribute('data-scan-started','');
  expect(await fill(cap)).not.toBe(quiet);
  expect(await glyph(short)).not.toBe(await glyph(unknown));
  await enterScan(scan,'0012345678901');
  expect(await fill(cap)).toBe(quiet);
  const quantity=widget.locator('#returnInspectionCount');
  await expect(quantity).toHaveText('2 / 2 EA');
  await expect(widget).not.toHaveAttribute('data-quantity-excess');
  await enterScan(scan,'0012345678901');
  expect(await glyph(over)).not.toBe(await glyph(unknown));
  await expect(quantity).toHaveText('2 + 초과 1 / 2 EA');
  await expect(quantity).toHaveAttribute('aria-label','정상 확인 2 EA, 초과 1 EA, 예정 2 EA');
  await expect(widget).toHaveAttribute('data-quantity-excess','');
  expect(await fill(widget)).not.toBe(quiet);
  const buttons=await Promise.all(['#receiptBarcode','#asnShare','#confirmInspection'].map(id=>widget.locator(id).boundingBox()));
  expect(buttons.every(Boolean)).toBe(true);
  expect(buttons[0].x).toBeLessThan(buttons[1].x);
  expect(buttons[1].x).toBeLessThan(buttons[2].x);
  await page.screenshot({path:info.outputPath('returns-widget.png')});
  await openLegacyReturnsSearch(page);
  await expect(page.locator('#beamSearch')).toBeVisible();
  await expect(page.locator('#inspectionSignalSlot')).toBeHidden();
  await expect(cap).toBeHidden();
 });
}
for(const mode of ['Inventory','Outbound']){
 test(mode+' reuses quiet signals and action material',async({beam:page},info)=>{
  await page.setViewportSize({width:1440,height:900});
  await loadCartons(page,mode);
  if(mode==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');
  else await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const cap=page.locator('#inventoryExceptions'),widget=page.locator('#cartonPrimaryActions');
  await expect(cap).toBeVisible();
  const quiet=await fill(cap);
  expect(quiet).toBe(await fill(widget));
  const nav=await page.locator('#beamWorkNav').boundingBox(), box=await cap.boundingBox();
  expect(center(box)).toBeCloseTo(center(nav),0);
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  expect(await fill(cap)).not.toBe(quiet);
  await page.screenshot({path:info.outputPath('carton-widget.png')});
 });
}

test('desktop shows only the active inspection capsule, never one on Home or search', async ({beam:page})=>{
 await page.setViewportSize({width:1440,height:900});
 const slot=page.locator('#inspectionSignalSlot');
 const returns=page.locator('#returnExceptionStack'),carton=page.locator('#inventoryExceptions');
 await expect(page.locator('#beamHome')).toBeVisible();
 await expect(slot).toBeHidden();
 await loadCartons(page,'Outbound');
 await expect(slot).toBeHidden();
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await expect(carton).toBeVisible();
 await expect(returns).toBeHidden();
 await page.locator('#cartonBack').click();
 await expect(slot).toBeHidden();
 await goBeamHome(page);
 await expect(page.locator('#beamHome')).toBeVisible();
 await expect(slot).toBeHidden();
});

for(const width of [320,1440]){
 test('ASN tabs keep the active ID on one line and shrink inactive labels at '+width,async({beam:page},info)=>{
  await page.setViewportSize({width,height:900});
  const names=['CL-RET-DEMO-HANNAM','CL-RET-FICTIONAL-STORE-WITH-A-LONG-EXTERNAL-ID'];
  const raw=names.map((external,i)=>({receipt:'ASN-'+i,external,seller:'Test store',returnChannel:'b2b',
   returnTracking:i===0?'1111-2222-3333':'2222-3333-4444',barcode:'0012345678901',sku:'ITEM',name:'Demo item',qty:2}));
  await page.locator('#backup').setInputFiles({name:'compact-rail.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({version:1,receipt:'ASN-0',currentBatch:'rail-demo',searchMode:'b2b',store:'Test store',orderTabs:['ASN-0','ASN-1'],
    data:{raw,sku:[],loc:[]},scans:[]}))});
  await expect(page.locator('#sheetWorkspace')).toBeVisible();
  const active=page.locator('#returnActiveAsn'), inactive=page.locator('#orderTabs > button');
  const scan=page.locator('#barcode');
  for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
  await expect(active.locator('.sheet-progress-percent')).toHaveText('150%');
  await expect(page.locator('#returnProgressMarkers button')).toBeVisible();
  const label=active.locator('.order-key'),other=inactive.locator('.order-key');
  await expect(label).toHaveText(names[0]);
  await expect(other).toHaveText(names[1]);
  await expect(label).toHaveCSS('white-space','nowrap');
  await expect(inactive.locator('.sheet-progress-percent')).toHaveCount(0);
  const [pill,small,hit]=await Promise.all([page.locator('.return-scope-progress').boundingBox(),other.boundingBox(),inactive.boundingBox()]);
  expect(pill.height).toBeLessThanOrEqual(46);
  expect(small.height).toBeLessThan(pill.height);
  expect(small.width).toBeLessThan(pill.width);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({path:info.outputPath('asn-rail.png')});
  await inactive.click();
  await expect(active.locator('.order-key')).toHaveText(names[1]);
  await expect(active.locator('.sheet-progress-percent')).toHaveText('0%');
  await expect(page.locator('#actual')).toHaveText('0');
  await expect(inactive.locator('.order-key')).toHaveText(names[0]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 });
}

test('the active ASN capsule opens Results without a label and the separate counter does not',async({beam:page})=>{
 await page.setViewportSize({width:1440,height:900});
 const raw=[{receipt:'R-1',external:'VIEW-1',seller:'Test store',returnChannel:'b2b',returnTracking:'1111-2222-3333',barcode:'0012345678901',sku:'ITEM',name:'Demo item',qty:2}];
 await page.locator('#backup').setInputFiles({name:'results-target.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 const widget=page.locator('#returnPrimaryActions'),trigger=page.locator('.return-scope-progress #activeOrderInfo');
 const qty=widget.locator('#returnInspectionCount'),pane=page.locator('#orderInfoPopover');
 const row=widget.locator('.inspection-action-progress');
 await qty.hover();await expect(pane).toBeHidden();
 await qty.click();await expect(pane).toBeHidden();
 await row.hover({position:{x:6,y:(await row.boundingBox()).height-2}});await expect(pane).toBeHidden();
 const capsule=page.locator('.return-scope-progress');
 const [t,w]=await Promise.all([trigger.boundingBox(),capsule.boundingBox()]);
 expect(t.width).toBeCloseTo(w.width,0);
 await expect(trigger).toHaveText('');
 await expect(trigger).toHaveCSS('background-image','none');
 await trigger.hover();await expect(pane).toHaveAttribute('data-preview','true');
 await qty.hover();await expect(pane).toBeHidden();
 await trigger.press('Enter');await expect(pane).toHaveAttribute('data-preview','false');
 await page.keyboard.press('Escape');await expect(pane).toBeHidden();await expect(trigger).toBeFocused();
});
