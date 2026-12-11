import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, test, returnsInspection, openReturnsFixtureOrder, enterScan, loadCartons, chooseOutboundCarton } from './beam-fixture.mjs';

for(const workflow of ['Returns','Outbound']){
 test(workflow+' keeps one inspection layout in both themes and fits the camera inside the phone field',async({beam:page})=>{
  await page.setViewportSize({width:1440,height:1096});
  const returns=workflow==='Returns';
  if(returns)await returnsInspection(page);
  else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  const field=page.locator(returns?'#barcode':'#cartonScan');
  await enterScan(field,returns?'0012345678901':'0001234567890');
  const count=page.locator(returns?'#returnResultsUnits':'#cartonResultsCount');
  const last=page.locator(returns?'#lastScanned':'#cartonLastItem');
  const ledger=page.locator(returns?'#beamTerminal .inspection-workbench':'#cartonInspection .inspection-workbench');
  const tools=page.locator(returns?'#currentAsnActions':'.carton-sheet-tools');
  const recent=ledger.locator(returns?'#scanActivitySection':'#cartonHistoryPanel');
  let desktop;
  for(const theme of ['light','dark']){
   if(theme==='dark')await page.locator('#theme').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(count).toBeHidden();
   await expect(last).toBeVisible();
   await expect(ledger).toBeVisible();
   await openScopeReceipt(page,workflow.toLowerCase());
   const [fieldBox,lastBox,ledgerBox,toolBox]=await Promise.all([field,last,recent,tools].map(x=>x.boundingBox()));
   expect(fieldBox.y).toBeGreaterThan(lastBox.y);
   expect(fieldBox.y+fieldBox.height).toBeGreaterThan(1070);
   await expect(field).toHaveCSS("border-radius","999px");
   await expect(ledger).toHaveCSS("color",theme==="light"?"rgb(23, 23, 23)":"rgb(245, 245, 245)");
   expect(toolBox.y).toBeLessThan(fieldBox.y);
   await closeScopeReceipt(page,workflow.toLowerCase());
   if(returns){
    expect(ledgerBox.x).toBeGreaterThanOrEqual(lastBox.x+lastBox.width);
    expect(ledgerBox.y).toBeLessThan(lastBox.y+lastBox.height);
   }else expect(ledgerBox.y).toBeGreaterThanOrEqual(lastBox.y+lastBox.height-1);
   if(returns){
    if(theme==='dark'){
     await expect(page.locator('#inspectionOrderSurface')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
     await expect(page.locator('#beamTerminal>.inspection-glass-head')).toHaveCSS('background-image','none');
     await expect(recent).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    const sheet=page.locator('#orderTabs .return-active-sheet');
    await expect(sheet.locator('[aria-current=true]')).toBeVisible();
    const sheetTools=sheet.locator('#returnSheetTools');
    await expect(sheet.locator('#activeOrderInfo .scope-info-glyph use')).toHaveAttribute('href','#beam-glyph-info');
    await expect(sheetTools.locator('#receiptBarcode')).toHaveCount(1);
    await expect(sheet.locator('.sheet-progress-percent')).toHaveText('20%');
    await expect(sheet.locator('[aria-current=true]')).toHaveCSS('border-top-width','0px');
    const [tab,buttons]=await Promise.all([sheet.locator('.return-scope-progress').boundingBox(),sheetTools.boundingBox()]);
    expect(tab.x+tab.width).toBeLessThanOrEqual(buttons.x);
    await expect(page.locator('#overviewTrackingLabel')).toHaveText('Tracking no.');
    await expect(page.locator('#overviewTracking')).toBeVisible();
    await expect(page.locator('#orderCoverageTitle')).toHaveClass('beam-sr');
    await expect(page.locator('#reset')).toBeHidden();
    await openScopeReceipt(page);
    await expect(page.locator('#reset')).toBeEnabled();
    const resetColor=await page.locator('#reset').evaluate(node=>{
     const ctx=document.createElement('canvas').getContext('2d');ctx.fillStyle=getComputedStyle(node).color;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data);
    });
    expect(resetColor[0]).toBeGreaterThan(resetColor[1]+30);
    await closeScopeReceipt(page);
   }
   if(desktop)expect(fieldBox).toEqual(desktop);else desktop=fieldBox;
   if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-'+workflow+'-'+theme+'.png',fullPage:true});
  }
  await page.setViewportSize({width:390,height:844});
  const camera=page.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(camera).toBeVisible();
  await expect(camera).toHaveCSS('background-image','none');
  await expect(camera).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const [f,c]=await Promise.all([field,camera].map(x=>x.boundingBox()));
  expect(c.width).toBe(44);expect(c.height).toBe(44);
  expect(c.x).toBeGreaterThan(f.x);expect(c.x+c.width).toBeCloseTo(f.x+f.width,0);
  expect(c.y).toBeCloseTo(f.y,0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-'+workflow+'-phone.png',fullPage:true});
 });
}

test('the latest Cry Later row remains above the bottom dock in the compact desktop console',async({beam:page})=>{
 await page.setViewportSize({width:1440,height:760});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0055-7055');
 for(let i=0;i<16;i++)await enterScan(page.locator('#barcode'),'CLB01704');
 const location=page.locator('#availabilityToggle');if(await location.getAttribute('aria-checked')!=='true')await location.click();
 await page.mouse.move(800,500);
 const row=page.locator('#scanActivity tbody tr').last(),dock=page.locator('#scanform');
 await expect(page.locator('#scanActivity tbody tr')).toHaveCount(15);
 await expect(row.locator('[data-scan-ordinal]')).toHaveText('→16');
 await expect.poll(()=>page.locator('#scanActivityViewport').evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(3);
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.evaluate(()=>window.scrollTo(0,0));
  const [entry,bar]=await Promise.all([row.boundingBox(),dock.boundingBox()]);
  if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-cry-'+theme+'.png'});
  expect(entry.y+entry.height).toBeLessThanOrEqual(bar.y);
  const [folder,rack]=await Promise.all([
   page.locator('#lastScanned').boundingBox(),page.locator('#lastScannedPicking .picking-zone-single').boundingBox(),
  ]);
  const party=await page.locator('#sheetWorkspace>.inspection-party-head').boundingBox();
  expect(folder.y-party.y-party.height).toBeGreaterThanOrEqual(10);
  const shoulder=await page.locator('#lastScanned').evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
  expect(rack.y).toBeCloseTo(folder.y+shoulder,0);
  expect(rack.y+rack.height).toBeCloseTo(folder.y+folder.height,0);
  expect(bar.y+bar.height).toBeCloseTo(753,0);
  for(const selector of ['#barcode','#scanbutton','#undo']){
   const radius=await dock.locator(selector).evaluate(el=>parseFloat(getComputedStyle(el).borderRadius));
   expect(radius).toBeGreaterThanOrEqual(22);
  }
 }
 await expect(page.locator('#reset')).toBeHidden();
 await openScopeReceipt(page);
 const reset=page.locator('#orderInfoPopover .inspection-results-actions #reset');
 await expect(reset).toBeInViewport();
 expect((await reset.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test('Outbound recent status cells clear the fixed dock after ordinary scrolling in either theme',async({beam:page})=>{
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 const scanner=page.locator('#cartonScan');
 for(let scan=0;scan<4;scan++)await enterScan(scanner,'0001234567890');
 await enterScan(scanner,'fictional-unknown');
 const ledger=page.locator('#cartonHistory .compact-activity tbody');
 await expect(ledger.locator('tr')).toHaveCount(5);
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
  const cells=ledger.locator('td:is([data-cell-state=excess],[data-cell-state=unknown])');
  await expect(cells).toHaveCount(2);
  for(const cell of await cells.all()){
   await expect(cell).toBeInViewport({ratio:.9});
   expect(await cell.evaluate(el=>{
    const rect=el.getBoundingClientRect(),dock=document.getElementById('cartonScanForm').getBoundingClientRect();
    return rect.bottom<=dock.top&&el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
   })).toBe(true);
  }
 }
});

for(const workflow of ['Returns','Outbound']){
 test(workflow+' moves the dock without changing the reserved document space',async({beam:page})=>{
  await page.setViewportSize({width:390,height:844});
  const returns=workflow==='Returns';
  if(returns)await returnsInspection(page);
  else{await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  const scanner=page.locator(returns?'#barcode':'#cartonScan');
  const crop=page.locator(returns?'#sheetWorkspace':'#cartonWorkspace');
  const dock=page.locator(returns?'#scanform':'#cartonScanForm');
  await scanner.focus();
  const old=await crop.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height));
  await page.evaluate(()=>{
   Object.defineProperty(window.visualViewport,'height',{configurable:true,get:()=>520});
   window.visualViewport.dispatchEvent(new Event('resize'));
  });
  // The dock applies viewport changes on the next animation frame.
  await expect.poll(async()=>{
   const dockBounds=await dock.boundingBox();
   return dockBounds.y+dockBounds.height;
  }).toBeCloseTo(513,0);
  const reserved=await crop.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height));
  expect(reserved).toBe(old);
  await scanner.blur();
  await expect.poll(()=>crop.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height))).toBe(old);
 });
}

test('Returns scan dock stays at the viewport bottom during animated entry and when reopening a saved inspection',async({beam:page})=>{
 await page.setViewportSize({width:390,height:620});
 await page.emulateMedia({reducedMotion:'no-preference'});
 const form=page.locator('#scanform');
 const root=page.locator('#sheetWorkspace');
 const expectDock=async()=>{
  await expect(form).toHaveCSS('position','fixed');
  const rect=await form.boundingBox();
  expect(rect.y+rect.height).toBeCloseTo(613,0);
 };
 // Freeze the real running transition so even its first frame must keep the dock fixed.
 await page.evaluate(()=>{
  document.querySelector('#sheetWorkspace').addEventListener('animationstart',event=>{
   if(event.target.id!=='sheetWorkspace')return;
   const animation=event.target.getAnimations().find(a=>a.animationName===event.animationName);
   animation.pause();animation.currentTime=30;
  });
 });
 await returnsInspection(page);
 await expect.poll(()=>root.evaluate(e=>e.getAnimations().some(a=>a.playState==='paused'))).toBe(true);
 await expectDock();
 await page.evaluate(()=>window.scrollTo(0,150));
 await expectDock();
 await root.evaluate(e=>e.getAnimations({subtree:true}).forEach(a=>a.finish()));
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').evaluate(e=>e.click())]);
 const saved=await download.path();
 await page.reload();
 await page.locator('#backup').setInputFiles(saved);
 await expect(root).toBeVisible();
 await expectDock();
 await page.locator('#beamBack').click();
 await enterScan(page.locator('#beamQuery'),'1111-2222-3333');
 await expect(root).toBeVisible();
 await expectDock();
});

for(const width of [320,390,1440])test('Returns header actions follow the selected ASN at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:850});
 const item={seller:'Fictional store',sku:'A',barcode:'0012345678901',name:'Field jacket',qty:3,returnChannel:'b2b'};
 const raw=['FIRST','SECOND','THIRD'].map((receipt,i)=>({...item,receipt,external:'ASN-0'+(i+1),returnTracking:'0000-'+(i+1)+'-0101'}));
 await page.locator('#backup').setInputFiles({name:'sheet-tools.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[],receipt:'FIRST',orderTabs:raw.map(r=>r.receipt)}))});
 const sheet=page.locator('#orderTabs .return-active-sheet');
 const barcode=(width<761?page.locator('#returnBarcodeTouchSlot'):sheet).locator('#receiptBarcode'),exceptions=page.locator('.return-waybill-row .count-exceptions');
 await expect(page.locator('#orderTabs [data-order-tab]')).toHaveCount(3);
 for(const id of ['FIRST','SECOND','FIRST']){
  if((await sheet.locator('[aria-current=true]').getAttribute('data-order-tab'))!==id)await page.locator('[data-order-tab='+id+']').click();
  const [anchor,tool]=await Promise.all([(width<761?page.locator('#overviewTracking'):sheet.locator('.return-scope-progress')).boundingBox(),barcode.boundingBox()]);
  if(width<761){await expect(barcode).toBeInViewport();expect(tool.x).toBeGreaterThanOrEqual(anchor.x);expect(Math.abs(tool.y+tool.height/2-anchor.y-anchor.height/2)).toBeLessThan(4);}
  else expect(tool.x-anchor.x-anchor.width).toBeLessThan(10);
  await barcode.click();
  await expect(page.locator('#receiptBarcodeTicket .beam-ticket-pda')).toContainText(id);
  await page.locator('#receiptBarcodeClose').click();
  await expect(barcode).toBeFocused();
 }
 const [waybill,flags]=await Promise.all([page.locator('#overviewTracking').boundingBox(),exceptions.boundingBox()]);
 if(width===1440){expect(flags.x).toBeGreaterThan(waybill.x+waybill.width);expect(flags.y).toBeCloseTo(waybill.y+(waybill.height-flags.height)/2,0);}
 else expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
 await page.locator('#excessDetails').click();
 await expect(page.locator('#productLabelTrigger')).toBeHidden();
 await page.locator('#discrepancyClose').click();
 await page.locator('#missingDetails').click();
 await expect(page.locator('[data-return-label]').first()).toBeVisible();
 await page.screenshot({path:info.outputPath('returns-shortage-actions.png')});
});

test('expanding a long Results list does not shift the scan or recent panels',async({beam:page})=>{
 await page.setViewportSize({width:1440,height:900});
 const raw=Array.from({length:12},(_,i)=>({receipt:'DEMO-001',external:'EX-01',seller:'Fictional store',
  returnTracking:'1111-2222-3333',barcode:'001234567890'+i,sku:'G-'+i,name:'Catalog item '+i,qty:2,returnChannel:'b2b'}));
 await page.locator('#backup').setInputFiles({name:'long-results.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 await enterScan(page.locator('#barcode'),raw[0].barcode);
 const readout=page.locator('#lastScanned'),recent=page.locator('#scanActivitySection');
 await openScopeReceipt(page);
 const panel=page.locator('#results'),heading=panel.locator('summary');
 await expect(panel).toHaveAttribute('open','');
 const [scan,ledger,result]=await Promise.all([readout.boundingBox(),recent.boundingBox(),heading.boundingBox()]);
 expect(ledger.x).toBeGreaterThanOrEqual(scan.x+scan.width);
 expect(ledger.x+ledger.width).toBeLessThanOrEqual(1440);
 expect(result.width).toBeGreaterThan(0);
 await expect(page.locator('#orderInfoPopover #results')).toBeVisible();
 expect(ledger.y).toBeLessThan(scan.y+scan.height);
 await expect(recent).toBeInViewport();
 await heading.click();
 await expect(panel).not.toHaveAttribute('open','');
 await expect.poll(()=>recent.boundingBox()).toEqual(ledger);
 await expect.poll(()=>readout.boundingBox()).toEqual(scan);
 await heading.click();
 await expect(panel).toHaveAttribute('open','');
 await expect.poll(()=>recent.boundingBox()).toEqual(ledger);
 await expect.poll(()=>readout.boundingBox()).toEqual(scan);
 await expect(page.locator('#lastScannedProgress')).toContainText('1 / 2');
});
