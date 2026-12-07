import { expect } from '@playwright/test';
import { test, returnsInspection, loadReturnsFixture, loadCartons, chooseInventoryScope, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.use({isMobile:true,hasTouch:true,viewport:{width:402,height:860}});

async function openInspection(page, workflow){
 if(workflow==='returns'){
  await returnsInspection(page);
  return {field:'#barcode',root:'#beamTerminal',space:'#sheetWorkspace',code:'0012345678901',finish:'#confirmInspection'};
 }
 if(workflow==='blind'){
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();
  return {field:'#physicalScan',root:'#physicalActive',space:'#physicalActive',code:'0012345678901',finish:'#physicalFinish'};
 }
 const outbound=workflow==='outbound';
 await loadCartons(page,outbound?'Outbound':'Inventory');
 if(outbound)await chooseOutboundCarton(page,'OUT-1','BOX-1');
 else await chooseInventoryScope(page,'LOC-1',workflow==='inventory carton'?'BOX-1':'');
 const code=await page.locator('#cartonRows .primary-code').first().textContent();
 return {field:'#cartonScan',root:'#cartonInspection',space:'#cartonWorkspace',code,finish:'#cartonFinish'};
}

async function keyboardMetrics(page, height){
 // Chromium does not open a native iOS keyboard. Exercise the browser resize contract separately.
 await page.evaluate(height=>{
  Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>height??innerHeight});
  visualViewport.dispatchEvent(new Event('resize'));
 },height);
}

for(const workflow of ['returns','blind','outbound','inventory','inventory carton']){
 test('Last Scanned stays visible without product data before scan and after Undo: '+workflow,async({beam:page},info)=>{
  const scope=await openInspection(page,workflow);
  const field=page.locator(scope.field);
  const card=page.locator(scope.root).locator('.scan-folder');
  const empty=card.getByText('아직 스캔한 상품이 없어요.',{exact:true});
  const expectEmpty=async()=>{
   await expect(card).toBeVisible();
   await expect(card.getByText('Last Scanned',{exact:true})).toBeVisible();
   await expect(empty).toBeVisible();
   await expect(card.locator('.scan-product-identity')).toBeHidden();
   await expect(card.locator(':is(.last-scanned-progress-group,.physical-last-quantity)')).toBeHidden();
   await expect(card).not.toHaveAttribute('title',/\S/);
  };
  await expectEmpty();
  if(workflow==='inventory'||workflow==='returns'){
   await page.screenshot({path:info.outputPath('empty-mobile.png')});
   await page.setViewportSize({width:1280,height:900});
   await expectEmpty();
   await page.screenshot({path:info.outputPath('empty-desktop.png')});
   await page.setViewportSize({width:402,height:860});
  }
  await enterScan(field,scope.code);
  await expect(empty).toBeHidden();
  await expect(card.locator('.scan-product-identity')).toBeVisible();
  await page.locator(workflow==='returns'?'#undo':workflow==='blind'?'#physicalUndo':'#cartonUndo').click();
  await expectEmpty();
 });
 test('shared mobile inspection density and keyboard '+workflow,async({beam:page},info)=>{
  const scope=await openInspection(page,workflow), root=page.locator(scope.root), field=page.locator(scope.field);
  const scan=root.locator('.scan-folder'), dock=root.locator('.inspection-scan-dock');
  for(let i=0;i<5;i++)await enterScan(field,scope.code);
  await expect(root.locator('.inspection-recent-ledger .sheet-row')).toHaveCount(5);
  const codeRow=scan.locator(':is(.last-scanned-codes,.carton-last-code)');
  expect((await codeRow.boundingBox()).y).toBeLessThan((await scan.locator('.scan-product-identity').boundingBox()).y);
  const rows=root.locator('.inspection-recent-ledger .sheet-row');
  await expect(rows.first().locator('.sheet-time')).toBeVisible();
  await expect.poll(async()=>Math.ceil((await rows.first().boundingBox()).height)).toBeLessThanOrEqual(68);
  await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:info.outputPath('recent.png')});
  await root.getByRole('button',{name:'Results',exact:true}).click();
  const finish=page.locator(scope.finish);
  await expect(finish).toBeInViewport();
  await page.screenshot({path:info.outputPath('results.png')});
  const anchor=await scan.boundingBox();
  const scrollBefore=await page.evaluate(()=>scrollY);
  await field.focus();
  await keyboardMetrics(page,438);
  await expect(page.locator(scope.space)).toHaveAttribute('data-scan-keyboard','');
  await expect(field).toBeFocused();
  await expect.poll(async()=>{
   const fixed=await dock.boundingBox();
   return fixed.y+fixed.height<=438;
  }).toBe(true);
  await page.waitForTimeout(230);
  expect(await page.evaluate(()=>scrollY)).toBe(scrollBefore);
  expect((await scan.boundingBox()).y).toBeCloseTo(anchor.y,0);
  await page.screenshot({path:info.outputPath('keyboard.png')});
  await keyboardMetrics(page,null);
  await expect(page.locator(scope.space)).not.toHaveAttribute('data-scan-keyboard','');
  await expect(field).toBeFocused();
 });
}

test('long ASN scope stays in place during a late viewport pan',async({beam:page},info)=>{
 const raw=[{receipt:'HANNAM-1',external:'CL-RET-DEMO-HANNAM',seller:'Cry Later 한남',returnTracking:'0003-0099-7099',
  barcode:'CLB01301',sku:'US013-MNG-PRO63',brand:'Urban Slophistication',name:'Cloudshell Case / Midnight Grid / Pro 6.3-inch',qty:1}];
 await page.locator('#backup').setInputFiles({name:'compact-scope.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[],receipt:'HANNAM-1'}))});
 const field=page.locator('#barcode'),scope=page.locator('#activeOrderInfo'),party=page.locator('#beamWorkName'),band=page.locator('#lastScannedProgressGroup');
 await expect(field).toBeEnabled();
 await enterScan(field,raw[0].barcode);
 await enterScan(field,raw[0].barcode);
 await expect(band).toContainText('2 / 1 EA');
 await expect(scope).toContainText(raw[0].external);
 const [capsule,identifier,percent,infoGlyph]=await Promise.all([
  scope.boundingBox(),scope.locator('.order-key').boundingBox(),
  scope.locator('.sheet-progress-percent').boundingBox(),scope.locator('.scope-info-glyph').boundingBox(),
 ]);
 expect(identifier.width).toBeGreaterThan(32);
 expect(identifier.x+identifier.width).toBeLessThanOrEqual(percent.x);
 expect(percent.x+percent.width).toBeLessThanOrEqual(infoGlyph.x);
 expect(infoGlyph.x+infoGlyph.width).toBeLessThan(capsule.x+capsule.width);
 expect(capsule.height).toBeGreaterThanOrEqual(44);
 await field.blur();
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
 const center=box=>box.y+box.height/2;
 expect(Math.abs(center(await scope.boundingBox())-center(await party.boundingBox()))).toBeLessThan(8);
 const closed=await page.locator('.beam-inspect-identity.inspection-party-head').boundingBox();
 await page.screenshot({path:info.outputPath('long-asn-closed.png')});
 const initial=await page.evaluate(()=>scrollY);
 const initialBand=await band.boundingBox();
 await expect(page.locator('#scanActivity')).toBeInViewport();
 await expect(band).toBeInViewport();
 await field.tap();
 // The keyboard and Safari chrome can report several intermediate heights.
 for(const height of [655,490,395]){
  await keyboardMetrics(page,height);
  expect(await page.evaluate(()=>scrollY)).toBe(initial);
 }
 await keyboardMetrics(page,365);
 await expect(page.locator('#sheetWorkspace')).toHaveAttribute('data-scan-keyboard','');
 await page.evaluate(()=>{
  Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>18});
  visualViewport.dispatchEvent(new Event('scroll'));
 });
 await expect.poll(async()=>{
  const dock=await page.locator('#scanform').boundingBox();
  return dock.y+dock.height;
 }).toBeCloseTo(365+18-7,0);
 await page.waitForTimeout(230);
 expect(await page.evaluate(()=>scrollY)).toBe(initial);
 expect((await band.boundingBox()).y).toBeCloseTo(initialBand.y,0);
 await expect(field).toBeFocused();
 const opened=await page.locator('.beam-inspect-identity.inspection-party-head').boundingBox();
 expect(opened.height).toBeCloseTo(closed.height,0);
 const nav=await page.locator('body>header').boundingBox(),store=await party.boundingBox();
 expect(store.y+store.height).toBeGreaterThan(nav.y+nav.height+8);
 await page.screenshot({path:info.outputPath('long-asn-keyboard.png')});
 await keyboardMetrics(page,null);
 await expect(page.locator('#sheetWorkspace')).not.toHaveAttribute('data-scan-keyboard','');
 expect(await page.evaluate(()=>scrollY)).toBe(initial);
});

test('programmatic focus from farther down does not jump back to Last Scanned',async({beam:page})=>{
 await returnsInspection(page);
 const field=page.locator('#barcode');
 await enterScan(field,'0012345678901');
 await page.evaluate(()=>{
  const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
  const card=document.querySelector('#lastScanned');
  window.scrollTo(0,card.getBoundingClientRect().bottom+scrollY+15);
  document.activeElement.blur();
 });
 const before=await page.evaluate(()=>scrollY);
 await field.evaluate(el=>el.focus({preventScroll:true}));
 await keyboardMetrics(page,365);
 await expect(page.locator('#sheetWorkspace')).toHaveAttribute('data-scan-keyboard','');
 await page.waitForTimeout(230);
 expect(await page.evaluate(()=>scrollY)).toBe(before);
 await expect(field).toBeFocused();
});

test('a touch focus restores the exact reading position if Safari scrolls the document',async({beam:page},info)=>{
 await returnsInspection(page);
 const field=page.locator('#barcode'),card=page.locator('#lastScanned');
 await enterScan(field,'0012345678901');
 await field.blur();
 await page.evaluate(()=>{
  const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
  window.scrollTo(0,90);
  window.scanFocusPreventedScroll=[];
  const scan=document.querySelector('#barcode'),focus=scan.focus.bind(scan);
  scan.focus=options=>{window.scanFocusPreventedScroll.push(options?.preventScroll===true);focus(options);};
  scan.addEventListener('focus',()=>{window.scrollTo(0,380);},{once:true});
 });
 await field.tap();
 await expect(field).toBeFocused();
 expect(await page.evaluate(()=>window.scanFocusPreventedScroll)).toContain(true);
 await keyboardMetrics(page,410);
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(90);
 await page.screenshot({path:info.outputPath('after-safari-pan.png')});
 await field.fill('0012345678901');
 await field.press('Enter');
 await expect(card).toContainText('2 /');
});


for(const panel of ['Recent Input','Results']){
 test('touching the scan field from '+panel+' returns focus to Last Scanned after the keyboard settles',async({beam:page},info)=>{
  await returnsInspection(page);
  const field=page.locator('#barcode'),card=page.locator('#lastScanned');
  await enterScan(field,'0012345678901');
  await field.blur();
  if(panel==='Results')await page.getByRole('button',{name:'Results',exact:true}).click();
  const position=await page.evaluate(()=>{
   const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
   const ledger=document.querySelector('#beamTerminal .inspection-ledger-deck');
   const header=document.querySelector('body>header');
   return Math.ceil(ledger.getBoundingClientRect().top+scrollY-header.getBoundingClientRect().bottom+8);
  });
  if(panel==='Recent Input'){
   // Chromium's touch simulator does not move this nested layout consistently.
   // Reproduce touchmove and its document scroll together; field.tap below is a real tap.
   await page.evaluate(position=>{
    const origin=document.querySelector('#lastScanned');
    const touch=(type,y)=>origin.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:[
     new Touch({identifier:1,target:origin,clientX:55,clientY:y})
    ]}));
    touch('touchstart',420);
    touch('touchmove',175);
    window.scrollTo(0,position);
    origin.dispatchEvent(new TouchEvent('touchend',{bubbles:true}));
   },position);
  }else{
   await page.mouse.move(55,345);
   await page.mouse.wheel(0,position);
  }
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThanOrEqual(position-3);
  await page.evaluate(()=>{
   window.dockFocusJumps=[];
   const scrollTo=window.scrollTo.bind(window);
   window.scrollTo=(...args)=>{window.dockFocusJumps.push(args[0]);scrollTo(...args);};
  });
  await field.tap();
  await expect(field).toBeFocused();
  expect(await page.evaluate(()=>window.dockFocusJumps)).toEqual([]);
  await keyboardMetrics(page,590);
  expect(await page.evaluate(()=>window.dockFocusJumps)).toEqual([]);
  await keyboardMetrics(page,410);
  await expect.poll(async()=>{
   const [scan,dock,header]=await Promise.all([card.boundingBox(),page.locator('#scanform').boundingBox(),page.locator('body>header').boundingBox()]);
   return scan.y>=header.y+header.height-2&&scan.y+scan.height<=dock.y;
  }).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.dockFocusJumps.length)).toBe(1);
  await page.screenshot({path:info.outputPath('ledger-to-scan-focus.png')});
  await field.fill('0012345678901');
  await field.press('Enter');
  await expect(card).toContainText('2 /');
 });
}


test('a browser-only page scroll does not count as deliberately entering the ledger',async({beam:page})=>{
 await returnsInspection(page);
 const field=page.locator('#barcode');
 await enterScan(field,'0012345678901');
 await field.blur();
 const previous=await page.evaluate(()=>{
  const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
  const ledger=document.querySelector('#beamTerminal .inspection-ledger-deck');
  window.scrollTo(0,ledger.getBoundingClientRect().top+scrollY);
  return scrollY;
 });
 await field.tap();
 await keyboardMetrics(page,410);
 await expect(page.locator('#sheetWorkspace')).toHaveAttribute('data-scan-keyboard','');
 await page.waitForTimeout(230);
 expect(await page.evaluate(()=>scrollY)).toBe(previous);
});

test('keyboard keeps Last Scanned anchored if content above it grows during the focus transition',async({beam:page},info)=>{
 await returnsInspection(page);
 const field=page.locator('#barcode'),card=page.locator('#lastScanned');
 await enterScan(field,'0012345678901');
 await field.blur();
 const before=await page.evaluate(()=>{
  const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
  window.scrollTo(0,0);
  const node=document.querySelector('#lastScanned'),header=document.querySelector('body>header');
  document.querySelector('#barcode').addEventListener('focus',()=>{
   const update=document.createElement('div');update.style.height='80px';node.before(update);
   window.scrollTo(0,350);
  },{once:true});
  return node.getBoundingClientRect().top-header.getBoundingClientRect().bottom;
 });
 await field.tap();
 await keyboardMetrics(page,465);
 await expect.poll(()=>card.evaluate(node=>node.getBoundingClientRect().top-document.querySelector('body>header').getBoundingClientRect().bottom)).toBeCloseTo(before,0);
 expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(40);
 await page.screenshot({path:info.outputPath('reading-anchor-keyboard.png')});
 const anchored=await page.evaluate(()=>scrollY);
 // iOS can reopen the keyboard without firing focus again when the field remains active.
 await keyboardMetrics(page,null);
 await expect(page.locator('#sheetWorkspace')).not.toHaveAttribute('data-scan-keyboard','');
 await field.tap();
 await keyboardMetrics(page,465);
 await expect(page.locator('#sheetWorkspace')).toHaveAttribute('data-scan-keyboard','');
 await page.waitForTimeout(220);
 expect(await page.evaluate(()=>scrollY)).toBe(anchored);
 await expect(field).toBeFocused();
});

test('keyboard preserves a visible Recent Input row, not a stale scroll number',async({beam:page})=>{
 await returnsInspection(page);
 const field=page.locator('#barcode'),row=page.locator('#scanActivity .sheet-row').first();
 for(let i=0;i<4;i++)await enterScan(field,'0012345678901');
 await field.blur();
 const before=await row.evaluate(node=>{
  const tail=document.createElement('div');tail.style.height='1000px';document.body.append(tail);
  const header=document.querySelector('body>header'),edge=header.getBoundingClientRect().bottom;
  // Make the row the first readable content, without marking this as a user gesture.
  window.scrollTo(0,node.getBoundingClientRect().top+scrollY-edge-2);
  document.querySelector('#barcode').addEventListener('focus',()=>{
   const section=document.querySelector('#scanActivitySection');
   const update=document.createElement('div');update.style.height='50px';section.before(update);
  },{once:true});
  return node.getBoundingClientRect().top-header.getBoundingClientRect().bottom;
 });
 await field.tap();
 await keyboardMetrics(page,420);
 await expect.poll(()=>row.evaluate(node=>node.getBoundingClientRect().top-document.querySelector('body>header').getBoundingClientRect().bottom)).toBeCloseTo(before,0);
 await expect(field).toBeFocused();
});

for(const workflow of ['returns','blind','outbound','inventory','inventory carton']){
 test('shared inspection grid keeps its product and count rails: '+workflow,async({beam:page},info)=>{
  await page.setViewportSize({width:320,height:844});
  const scope=await openInspection(page,workflow);
  const root=page.locator(scope.root),field=page.locator(scope.field);
  for(let i=0;i<3;i++)await enterScan(field,scope.code);
  await field.blur();
  const recent=root.locator('.inspection-recent-ledger');
  const recentGeometry=await recent.evaluate(el=>{
   const x=node=>node.getBoundingClientRect().left;
   const rows=[...el.querySelectorAll('tbody .sheet-row')];
   const panel=el.closest('.inspection-glass-ledger');
   const header=panel.querySelector('#scanActivityTitle,summary>span');
   return {title:x(header), products:rows.map(row=>x(row.querySelector('.inspection-product-identity'))),
    right:rows.map(row=>row.querySelector('.sheet-qty').getBoundingClientRect().right),
    size:parseFloat(getComputedStyle(rows[0].querySelector('.product-name-inline')).fontSize)};
  });
  expect(recentGeometry.size).toBeGreaterThanOrEqual(13);
  for(const left of recentGeometry.products)expect(Math.abs(left-recentGeometry.title)).toBeLessThanOrEqual(4);
  expect(new Set(recentGeometry.right).size).toBe(1);
  await root.getByRole('button',{name:'Results',exact:true}).click();
  const card=root.locator('.inspection-results-card');
  const geometry=await card.evaluate(el=>{
   const title=el.querySelector('.inspection-results-title').getBoundingClientRect().left;
   const product=el.querySelector('.inspection-product-identity,.physical-product-identity')?.getBoundingClientRect().left;
   const finish=el.querySelector('.inspection-results-actions button:not([hidden])').getBoundingClientRect();
   const rails=[...el.querySelectorAll('.comparison-ledger tbody tr:has(.inspection-product-identity)')]
    .map(row=>[2,3,4].map(i=>row.cells[i].getBoundingClientRect().right).join(','));
   return {title,product,finish:finish.left,height:finish.height,rails};
  });
  expect(geometry.product).toBeDefined();
  expect(Math.abs(geometry.product-geometry.title)).toBeLessThanOrEqual(4);
  expect(Math.abs(geometry.finish-geometry.title)).toBeLessThanOrEqual(4);
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(new Set(geometry.rails).size).toBeLessThanOrEqual(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  await page.screenshot({path:info.outputPath('grid-results.png'),animations:'disabled'});
 });
}
