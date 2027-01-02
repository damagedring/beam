import { expect } from '@playwright/test';
import { openLegacyReturnsSearch, openScopeReceipt, closeScopeReceipt, test, returnsInspection, openReturnsFixtureOrder, enterScan, loadCartons, chooseOutboundCarton } from './beam-fixture.mjs';

for(const workflow of ['Returns','Outbound']){
 const mobileCamera=workflow==='Returns'?'keeps the phone camera below the scanner':'fits the camera inside the phone field';
 test(workflow+' keeps one inspection layout in both themes and '+mobileCamera,async({beam:page})=>{
  await page.setViewportSize({width:1440,height:1096});
  const returns=workflow==='Returns';
  if(returns)await returnsInspection(page);
  else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  const field=page.locator(returns?'#barcode':'#cartonScan');
  await enterScan(field,returns?'0012345678901':'0001234567890');
  const count=page.locator(returns?'#returnResultsUnits':'#cartonInspectionCount');
  const last=page.locator(returns?'#lastScanned':'#cartonLastItem');
  const ledger=page.locator(returns?'#beamTerminal .inspection-workbench':'#cartonInspection .inspection-workbench');
  const tools=page.locator(returns?'#currentAsnActions':'.carton-sheet-tools');
  const recent=ledger.locator(returns?'#scanActivitySection':'#cartonHistoryPanel');
  let desktop;
  for(const theme of ['light','dark']){
   if(theme==='dark')await page.locator('#theme').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
   if(returns)await expect(count).toBeHidden();else await expect(count).toBeVisible();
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
    const [viewport,actions]=await Promise.all(['#scanActivityViewport','#returnPrimaryActions'].map(s=>page.locator(s).boundingBox()));
    expect(actions.y).toBeGreaterThanOrEqual(viewport.y+viewport.height);
   }else expect(ledgerBox.x).toBeGreaterThanOrEqual(lastBox.x+lastBox.width);
   if(returns){
    if(theme==='dark'){
     await expect(page.locator('#inspectionOrderSurface')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
     await expect(page.locator('#beamTerminal>.inspection-glass-head')).toHaveCSS('background-image','none');
     await expect(recent).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    const sheet=page.locator('#orderTabs .return-active-sheet');
    await expect(sheet.locator('[aria-current=true]')).toBeVisible();
    const sheetTools=page.locator('#returnPrimaryActions #returnSheetTools');
    const disclosure=sheet.locator('.return-scope-progress #activeOrderInfo');
    await expect(disclosure).toBeVisible();
    await expect(disclosure).toHaveText('');
    await expect(disclosure).toHaveAttribute('aria-controls','orderInfoPopover');
    await expect(disclosure).toHaveAttribute('aria-expanded','false');
    await expect(page.locator('#returnPrimaryActions #activeOrderInfo')).toHaveCount(0);
    await expect(sheetTools.locator('#receiptBarcode')).toHaveCount(1);
    await expect(sheet.locator('.sheet-progress-percent')).toHaveText('20%');
    await expect(sheet.locator('[aria-current=true]')).toHaveCSS('border-top-width','0px');
    const [tab,buttons]=await Promise.all([sheet.locator('.return-scope-progress').boundingBox(),sheetTools.boundingBox()]);
    expect(tab.y+tab.height).toBeLessThanOrEqual(buttons.y);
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
  if(returns){
   const [entry,scan,actions]=await Promise.all(['#scanform .entry-toggle','#scanbutton','#returnPrimaryActions'].map(selector=>page.locator(selector).boundingBox()));
   expect(c.y).toBeGreaterThanOrEqual(f.y+f.height);
   expect(c.y).toBeCloseTo(scan.y,0);
   expect(c.x).toBeGreaterThanOrEqual(entry.x+entry.width);
   expect(c.x+c.width).toBeLessThan(scan.x);
   expect(actions.y+actions.height).toBeLessThanOrEqual(f.y);
   await expect(camera).toBeInViewport({ratio:1});
   await expect(camera).toBeEnabled();
   expect(await camera.evaluate(button=>{
    const {x,y,width,height}=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x+width/2,y+height/2));
   })).toBe(true);
  }else{
   expect(c.x).toBeGreaterThan(f.x);expect(c.x+c.width).toBeCloseTo(f.x+f.width,0);
   expect(c.y).toBeCloseTo(f.y,0);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-'+workflow+'-phone.png',fullPage:true});
 });
}

test('all six Cry Later scans remain above the bottom dock in the compact desktop console',async({beam:page})=>{
 await page.setViewportSize({width:1440,height:760});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0055-7055');
 for(let i=0;i<6;i++)await enterScan(page.locator('#barcode'),'CLB01704');
 const location=page.locator('#availabilityToggle');if(await location.getAttribute('aria-checked')!=='true')await location.click();
 await page.mouse.move(800,500);
 const row=page.locator('#scanActivity tbody tr').last(),dock=page.locator('#scanform');
 const pins=page.getByRole('region',{name:'고정된 스캔',exact:true});
 const exception=pins.locator('tbody tr');
 await expect(page.locator('#scanActivity tbody tr')).toHaveCount(5);
 await expect(exception).toHaveCount(1);
 await expect(exception).toContainText('CLB01704');
 await expect(pins.getByRole('button',{name:'스캔 6 · 초과',exact:true})).toBeVisible();
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.evaluate(()=>window.scrollTo(0,0));
  const [entry,pinned,bar]=await Promise.all([row.boundingBox(),exception.boundingBox(),dock.boundingBox()]);
  if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-cry-'+theme+'.png'});
  expect(entry.y+entry.height).toBeLessThanOrEqual(bar.y);
  expect(pinned.y+pinned.height).toBeLessThanOrEqual(entry.y);
  const [folder,rack]=await Promise.all([
   page.locator('#lastScanned').boundingBox(),page.locator('#lastScannedPicking .picking-zone-single').boundingBox(),
  ]);
  const party=await page.locator('#sheetWorkspace .inspection-party-head').boundingBox();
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
 const pins=page.getByRole('region',{name:'고정된 스캔',exact:true});
 await expect(ledger.locator('tr')).toHaveCount(3);
 await expect(pins.locator('tbody tr')).toHaveCount(2);
 await expect(pins.locator('.inspection-scan-ordinal')).toHaveText(['4','5']);
 await expect(pins.locator('tbody tr').last()).toContainText('fictional-unknown');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
  const cells=pins.locator('td:is([data-cell-state=excess],[data-cell-state=unknown])');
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
 await openLegacyReturnsSearch(page);
 await enterScan(page.locator('#beamQuery'),'1111-2222-3333');
 await expect(root).toBeVisible();
 await expectDock();
});

for(const [width,height] of [[320,850],[390,850],[1024,600],[1024,850],[1180,850],[1201,850],[1440,850]])test('Returns footer actions and capsule Results follow the selected ASN at '+width+'×'+height,async({beam:page},info)=>{
 await page.setViewportSize({width,height});
 const item={seller:'Fictional store',sku:'A',barcode:'0012345678901',name:'Field jacket',qty:3,returnChannel:'b2b'};
 const raw=['FIRST','SECOND','THIRD'].map((receipt,i)=>({...item,receipt,external:'ASN-0'+(i+1),returnTracking:'0000-'+(i+1)+'-0101'}));
 await page.locator('#backup').setInputFiles({name:'sheet-tools.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[],receipt:'FIRST',orderTabs:raw.map(r=>r.receipt)}))});
 const sheet=page.locator('#orderTabs .return-active-sheet');
 const barcode=page.locator('#returnPrimaryActions #receiptBarcode');
 await expect(barcode).toHaveCount(1);
 const stableBarcode=await barcode.elementHandle();
 if(width>=761){
  const footer=page.locator('#returnLedgerFooter');
  await expect(footer).toHaveCSS('position','fixed');
  const [action,scanner]=await Promise.all([footer.boundingBox(),page.locator('#scanform').boundingBox()]);
  expect(action.x).toBeGreaterThan(width/2);
  expect(action.y+action.height).toBeGreaterThan(height-120);
  expect(width>=1061?action.x>=scanner.x+scanner.width-1:action.y+action.height<=scanner.y+1).toBe(true);
  if(width<1061){
   await enterScan(page.locator('#barcode'),'0012345678901');
   await expect.poll(async()=>{
    const recent=await page.locator('#scanActivityViewport').boundingBox();
    return !!recent&&(recent.y+recent.height<=action.y||recent.x+recent.width<=action.x);
   }).toBe(true);
  }
 }

 const results=sheet.locator('.return-scope-progress #activeOrderInfo');
 await expect(results).toBeVisible();
 await expect(results).toHaveAttribute('aria-controls','orderInfoPopover');
 await expect(page.locator('[data-results-receipt]')).toHaveCount(1);
 await expect(page.locator('#orderTabs [data-order-tab]')).toHaveCount(3);
 for(const id of ['FIRST','SECOND','FIRST']){
  if((await sheet.locator('[aria-current=true]').getAttribute('data-order-tab'))!==id)await page.locator('[data-order-tab='+id+']').click();
  const [ledgerActions,tool,share,finish]=await Promise.all(['#returnPrimaryActions','#receiptBarcode','#asnShare','#confirmInspection'].map(selector=>page.locator(selector).boundingBox()));
  expect(tool.x+tool.width).toBeLessThanOrEqual(share.x+1);
  expect(share.x+share.width).toBeLessThanOrEqual(finish.x+1);
  expect(tool.x).toBeGreaterThanOrEqual(ledgerActions.x);
  expect(tool.x+tool.width).toBeLessThanOrEqual(width+1);
  expect(await barcode.evaluate((node,original)=>node===original,stableBarcode)).toBe(true);
  await barcode.click();
  await expect(page.locator('#receiptBarcodeTicket .beam-ticket-pda')).toContainText(id);
  await page.locator('#receiptBarcodeClose').click();
  await expect(barcode).toBeFocused();
  await results.press('Enter');
  await expect(page.locator('#orderInfoPopover')).toHaveAttribute('data-receipt',id);
  await page.keyboard.press('Escape');
  await expect(results).toBeFocused();
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
 await page.locator('#returnPrimaryActions').screenshot({path:info.outputPath('returns-footer-actions.png')});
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
 const party=await page.locator('#beamWorkName').boundingBox();
 expect(scan.x).toBeCloseTo(party.x,0);
 expect(scan.x+scan.width).toBeLessThanOrEqual(ledger.x);
 expect(result.width).toBeGreaterThan(0);
 await expect(page.locator('#orderInfoPopover #results')).toBeVisible();
 const [entries,actions]=await Promise.all(['#scanActivityViewport','#returnPrimaryActions'].map(s=>page.locator(s).boundingBox()));
 expect(actions.y).toBeGreaterThanOrEqual(entries.y+entries.height);
 await expect(recent).toBeInViewport();
 await heading.click();
 await expect(panel).not.toHaveAttribute('open','');
 expect((await recent.boundingBox()).y).toBeCloseTo(ledger.y,0);
 await heading.click();
 await expect(panel).toHaveAttribute('open','');
 expect((await recent.boundingBox()).y).toBeCloseTo(ledger.y,0);
 await expect(page.locator('#lastScannedProgress')).toContainText('1 / 2');
 expect(await readout.boundingBox()).toEqual(scan);
});

test('Hannam mixed-ASN notice preserves the selected product, aligned header and scan dock', async ({beam:page})=>{
 await page.setViewportSize({width:1440,height:760});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0099-7099');
 const field=page.locator('#barcode'),dock=page.locator('#scanform');
 await expect(field).toBeVisible();
 const before=await dock.boundingBox();
 await enterScan(field,'CLB01301');
 for(let i=0;i<3;i++)await enterScan(field,'CLB00201');
 await expect(page.locator('#returnMixNotice')).toBeVisible();
 const product=page.locator('#scanActivity tbody tr').last().locator('.sheet-name');
 await expect(product).toBeVisible();
 const title=product.locator('.product-name-inline');
 await expect(title).toHaveText('Ink Garden Open Collar Shirt / Blue / 2');
 await expect(title).toBeInViewport({ratio:1});
 expect(await title.evaluate(el=>{
  const row=el.closest('tr').getBoundingClientRect();
  const range=document.createRange();
  range.selectNodeContents(el);
  return [...range.getClientRects()].every(rect=>rect.top>=row.top&&rect.bottom<=row.bottom+.5);
 })).toBe(true);
 const [entries,actions]=await Promise.all(['#scanActivityViewport','#returnPrimaryActions'].map(s=>page.locator(s).boundingBox()));
 expect(actions.y).toBeGreaterThanOrEqual(entries.y+entries.height);
 expect(await dock.boundingBox()).toEqual(before);
});
