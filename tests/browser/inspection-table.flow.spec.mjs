import {expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {workbook} from '../../src/export/physical-returns-xlsx.js';
import {chooseInventoryScope,chooseOutboundCarton,enterScan,loadCartons,test,returnsInspection,openReturnsFixtureOrder} from './beam-fixture.mjs';
import {attachReference} from './intake-fixture.mjs';

async function rawFixture(planned=3){
 const mapping={receipt:'업체 ASN',returnTracking:'Waybill / 원본',returnChannel:'채널 원문',sku:'품번 raw',barcode:'BarCode EXACT',name:'제품 이름 original',qty:'Planned Count',seller:'매장 원문'};
 const header=[...Object.values(mapping),'사용자 추가 열','검수 수치','Literal date','Blank'];
 const rows=[
  ['ASN-1','1111-2222-3333','B2B','SKU-A','0001234567890','Product A',String(planned),'Synthetic Store','  Literal A  ','12','2026-01-01',''],
  ['ASN-1','1111-2222-3333','B2B','SKU-D','0001234567891','Duplicate D','1','Synthetic Store','first duplicate','2','2026-02-01',''],
  ['ASN-1','1111-2222-3333','B2B','SKU-D','0001234567891','Duplicate D','1','Synthetic Store','second duplicate','5','2026-03-01',''],
  ['ASN-1','1111-2222-3333','B2B','SKU-B','0001234567892','Product B','3','Synthetic Store','=SAFE','20','2026-03-01','text'],
  ['ASN-OTHER','9999-9999-9999','B2B','SKU-A','0001234567890','Product A','1','Other Store','DO NOT SHOW','99','2026-12-01',''],
 ];
 const profile={version:1,active:'intake-test',profiles:{'intake-test':{name:'Intake fixture',file:{raw:{version:1,kind:'raw',sheetName:'Literal RAW',headerNames:mapping,signature:[...header].sort(),returnChannelReviewed:true,returnChannelValues:{b2b:['B2B'],b2c:['B2C'],exact:true}}},paste:{}}}};
 return {header,profile:{name:'source-profile.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))},file:{name:'literal.xlsX',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await workbook([{name:'Literal RAW',header,rows,numeric:new Set()}]).arrayBuffer())}};
}
const panel=(page,id='beamTerminal')=>page.locator('#'+id+'SourceTable');
async function open(page,id='beamTerminal'){
 const grid=panel(page,id);
 await page.locator('.inspection-table-toggle:visible').click();
 await expect(grid).toBeVisible();await expect(grid.locator('[role=grid]')).not.toHaveAttribute('aria-busy','true');
 return grid;
}
const cell=(grid,row,col)=>grid.locator('[data-row="'+row+'"][data-col="'+col+'"]');
async function openFilter(grid,col){await grid.locator('[data-filter-col="'+col+'"]').click();await expect(grid.locator('.inspection-table-filter')).toBeVisible();return grid.locator('.inspection-table-filter');}
async function columnsPicker(grid){await grid.getByRole('button',{name:/^열 \d+\/\d+$/}).click();const picker=grid.locator('.inspection-table-filter');await expect(picker).toBeVisible();return picker;}
async function showAllColumns(grid){const picker=await columnsPicker(grid);await picker.getByRole('button',{name:'모든 열 표시'}).click();await picker.getByRole('button',{name:'적용',exact:true}).click();}

test.describe('compact source table trigger',()=>{
 const trigger=page=>page.locator('.inspection-table-toggle:visible');
 const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

 async function outboundWithExceptions(page,width,height=844){
  await page.setViewportSize({width,height});
  await loadCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const scan=page.locator('#cartonScan');
  for(const code of ['0001234567890','0001234567890','0001234567890','0001234567890','0999900012345'])await enterScan(scan,code);
 }

 for(const initialWidth of [360,1440])test.describe(`Outbound starting at ${initialWidth}px`,()=>{
  test.use({hasTouch:initialWidth===360,isMobile:initialWidth===360});
  test('compact source table toolbar stays hittable below the wrapped site header',async({beam:page},info)=>{
   await page.evaluate(()=>{
    localStorage.setItem('returns-app-language','en');
    localStorage.setItem('returns-app-theme','dark');
   });
   await page.reload();
   await outboundWithExceptions(page,initialWidth);
   await page.setViewportSize({width:360,height:844});
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   if(initialWidth===360)await trigger(page).tap();else await trigger(page).click();
   const table=panel(page,'cartonInspection');
   const exceptions=table.getByRole('button',{name:/^Exceptions · Actions/});
   const columns=table.getByRole('button',{name:/^Columns \d/});
   await expect(columns).toBeVisible();
   const geometry=[];
   const widths=initialWidth===1440?[360,384,385,390]:[360,390];
   for(const {width,height} of [...widths.map(width=>({width,height:844})),{width:360,height:640}]){
    await page.setViewportSize({width,height});
    for(const position of ['bottom','top']){
     await page.evaluate(at=>window.scrollTo(0,at==='top'?0:document.documentElement.scrollHeight),position);
     await settle(page);
     const result=await table.evaluate(node=>{
      const header=document.querySelector('body > header'),tools=header.querySelector('.toolbar');
      const hit=button=>{
       const r=button.getBoundingClientRect();return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      };
      const buttons=[...node.querySelectorAll('.inspection-table-tabs button:not([hidden])')];
      const headerBottom=Math.max(header.getBoundingClientRect().bottom,tools.getBoundingClientRect().bottom);
      const {top:panelTop,bottom:panelBottom}=node.getBoundingClientRect();
      const dockTop=document.querySelector('#cartonPrimaryActions').getBoundingClientRect().top;
      return {headerBottom,panelTop,panelBottom,dockTop,hits:buttons.map(hit),headerHit:hit(document.querySelector('#theme'))};
     });
     geometry.push({width,height,position,...result});
     const state=`${width}×${height} scrolled to ${position}`;
     expect.soft(result.panelTop-result.headerBottom,state).toBeGreaterThanOrEqual(0);
     expect.soft(result.dockTop-result.panelBottom,state).toBeGreaterThanOrEqual(0);
     expect.soft(result.hits,state).toEqual([true,true,true]);
     expect.soft(result.headerHit,state).toBe(true);
     if(width===360)await page.screenshot({path:info.outputPath(`outbound-open-table-${height}-${position}.png`)});
    }
   }
   await writeFile(info.outputPath('table-geometry.json'),JSON.stringify(geometry,null,2));
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await settle(page);
   const hit=await exceptions.boundingBox();
   if(initialWidth===360)await page.touchscreen.tap(hit.x+hit.width/2,hit.y+hit.height/2);
   else await page.mouse.click(hit.x+hit.width/2,hit.y+hit.height/2);
   await expect.soft(page.locator('html')).toHaveAttribute('data-theme','dark');
   await expect(exceptions).toHaveAttribute('aria-pressed','true');
   const viewport=table.getByRole('grid');
   await viewport.evaluate(node=>{node.scrollTop=node.scrollHeight;});
   expect(await viewport.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
   await columns.click();
   await expect(columns).toHaveAttribute('aria-expanded','true');
   await page.keyboard.press('Escape');
   await expect(columns).toHaveAttribute('aria-expanded','false');
   await page.keyboard.press('Escape');
   await expect(page.locator('#cartonScan')).toBeFocused();
  });

  test('short phone Table shows a complete record at page top and through scroll transitions',async({beam:page},info)=>{
   await page.evaluate(()=>{
    localStorage.setItem('returns-app-language','en');
    localStorage.setItem('returns-app-theme','dark');
   });
   await page.reload();
   await outboundWithExceptions(page,initialWidth,initialWidth===360?740:844);
   await page.setViewportSize({width:360,height:740});
   await page.evaluate(()=>window.scrollTo(0,0));
   const table=panel(page,'cartonInspection'),viewport=table.getByRole('grid');
   async function activate(){
    await settle(page);
    const entry=await trigger(page).boundingBox();
    const x=entry.x+entry.width/2,y=entry.y+entry.height/2;
    expect(await trigger(page).evaluate((button,{x,y})=>button.contains(document.elementFromPoint(x,y)),{x,y})).toBe(true);
    if(initialWidth===360)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
    await expect(table.getByRole('button',{name:'Accepted 3'})).toBeVisible();
   }
   await activate();
   const geometry=[];
   async function record(label,{fullRecord=true}={}){
    await settle(page);
    const state=await table.evaluate(node=>{
     const grid=node.querySelector('[role=grid]'),view=grid.getBoundingClientRect(),panel=node.getBoundingClientRect();
     const head=grid.querySelector('.inspection-table-head').getBoundingClientRect();
     const dockTop=document.querySelector('#cartonPrimaryActions').getBoundingClientRect().top;
     const headerBottom=Math.max(...[...document.querySelectorAll('body > header, body > header > .toolbar, body > header .beam-header-nav')].map(el=>el.getBoundingClientRect().bottom));
     const gridTop=Math.max(panel.top,view.top+grid.clientTop),bottom=Math.min(panel.bottom,view.top+grid.clientTop+grid.clientHeight);
     const top=Math.max(gridTop,head.bottom),headVisible=Math.max(0,Math.min(bottom,head.bottom)-Math.max(gridTop,head.top));
     const rows=[...grid.querySelectorAll('[data-table-row]')].map(row=>{
      const box=row.getBoundingClientRect(),center=row.querySelector('.inspection-table-cell').getBoundingClientRect();
      const visible=Math.max(0,Math.min(box.bottom,bottom)-Math.max(box.top,top));
      return {height:box.height,visible,hit:row.contains(document.elementFromPoint(center.x+center.width/2,box.y+box.height/2))};
     });
     return {height:innerHeight,scrollY,headerBottom,dockTop,panelTop:panel.top,panelBottom:panel.bottom,
      panelScrollTop:node.scrollTop,gridHeight:grid.clientHeight,gridScrollTop:grid.scrollTop,
      headHeight:head.height,headVisible,rows};
    });
    geometry.push({label,...state});
    expect.soft(state.panelTop-state.headerBottom,label).toBeGreaterThanOrEqual(0);
    expect.soft(state.dockTop-state.panelBottom,label).toBeGreaterThanOrEqual(0);
    expect.soft(state.headVisible,label).toBeGreaterThanOrEqual(state.headHeight-.5);
    expect.soft(state.gridHeight,label).toBeGreaterThanOrEqual(state.headHeight+34);
    if(fullRecord)expect.soft(state.rows.some(row=>row.visible>=row.height-.5&&row.hit),label).toBe(true);
    await page.screenshot({path:info.outputPath(`${label}.png`)});
    return state;
   }
   expect((await record('740-direct-open')).scrollY).toBe(0);
   for(const height of [740,640]){
    await page.setViewportSize({width:360,height});
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    expect((await record(`${height}-page-bottom`)).scrollY).toBeGreaterThan(0);
    const partialScroll=height===640?await viewport.evaluate(node=>{
     node.scrollTop=1;return node.scrollTop;
    }):null;
    await page.evaluate(()=>window.scrollTo(0,0));
    const top=await record(`${height}-back-top`,{fullRecord:height!==640});
    expect(top.scrollY).toBe(0);
    if(partialScroll!==null){
     expect(partialScroll).toBe(1);
     expect(top.gridScrollTop).toBe(partialScroll);
    }
    await viewport.evaluate(node=>{node.scrollTop=node.scrollHeight-node.clientHeight;});
    await record(`${height}-grid-bottom`);
   }
   await page.setViewportSize({width:360,height:570});
   await settle(page);
   await table.evaluate(node=>{
    const grid=node.querySelector('[role=grid]');grid.scrollTop=0;
    node.scrollTop+=grid.getBoundingClientRect().top-node.getBoundingClientRect().top;
   });
   expect.soft((await record('570-panel-scroll')).panelScrollTop).toBeGreaterThan(0);
   await page.keyboard.press('Escape');
   await expect(page.locator('#cartonScan')).toBeFocused();
   await page.setViewportSize({width:360,height:640});
   // User scrolling cancels the reading-position restore armed by scanner focus.
   const overview=page.locator('#cartonInspection .carton-overview');
   const readout=await overview.boundingBox(),card=await page.locator('#cartonLastItem').boundingBox();
   const x=(readout.x+card.x)/2,y=card.y+card.height/2;
   expect(await overview.evaluate((node,{x,y})=>document.elementFromPoint(x,y)===node,{x,y})).toBe(true);
   // Keep the emulated mouse from the first tap off the Results hover target.
   await page.mouse.move(x,y);
   if(initialWidth===360){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture',{x,y,yDistance:-150,gestureSourceType:'touch',preventFling:true});
    await cdp.detach();
   }else{
    await page.mouse.wheel(0,150);
   }
   await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(0);
   expect(await page.locator('#outboundScopePopover').isVisible()).toBe(false);
   await activate();
   expect((await record('640-open-after-scroll')).scrollY).toBeGreaterThan(0);
   await page.evaluate(()=>window.scrollTo(0,0));
   expect((await record('640-reopened-back-top')).scrollY).toBe(0);
   await writeFile(info.outputPath('short-table-geometry.json'),JSON.stringify(geometry,null,2));
   await page.keyboard.press('Escape');
   await expect(page.locator('#cartonScan')).toBeFocused();
  });
 });

 for(const workflow of ['Outbound','Inventory','Returns'])test.describe(workflow,()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:840}});
  test('pointer-open Escape returns to the scanner and keeps the inspection visible',async({beam:page},info)=>{
   const returns=workflow==='Returns';
   if(returns)await returnsInspection(page);
   else{
    await loadCartons(page,workflow);
    if(workflow==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
    else await chooseInventoryScope(page,'LOC-1','BOX-1');
   }
   const scan=page.locator(returns?'#barcode':'#cartonScan');
   await enterScan(scan,returns?'0012345678901':'0001234567890');
   const toggle=trigger(page),history=page.locator(returns?'#scanActivityViewport':'#cartonHistory');
   await expect(toggle).toBeVisible();
   const [entry,list]=await Promise.all([toggle.boundingBox(),history.boundingBox()]);
   expect.soft(entry.y+entry.height).toBeLessThanOrEqual(list.y+1);
   let dockTop=null;
   if(!returns){
    const actions=await page.locator('#cartonPrimaryActions').boundingBox();
    dockTop=actions.y;
    expect.soft(dockTop).toBeGreaterThanOrEqual(list.y+list.height-1);
   }
   await writeFile(info.outputPath('trigger-geometry.json'),JSON.stringify({entry,list,dockTop},null,2));
   await page.screenshot({path:info.outputPath('compact-table-trigger.png')});
   await toggle.tap();
   await page.keyboard.press('Escape');
   await expect(panel(page,returns?'beamTerminal':'cartonInspection')).toBeHidden();
   await expect(scan).toBeVisible();
   await expect(scan).toBeFocused();
  });
 });
});

test('actual imported RAW columns and literals, duplicate ambiguity, filters, drag and keyboard selections',async({beam:page,context},info)=>{
 await page.setViewportSize({width:1440,height:900});
 const {header,profile,file}=await rawFixture();
 await attachReference(page,profile,file);
 if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);
 const scanner=page.locator('#barcode');
 for(const code of ['0001234567890','0001234567890','0001234567891','0001234567892','0001234567892'])await enterScan(scanner,code);
 await expect(page.locator('#returnExternalIdentity')).toHaveCount(0);
 const count=await page.locator('#returnInspectionCount').textContent();
 const dockBefore=await page.locator('#scanform').boundingBox();
 await page.screenshot({path:info.outputPath('first-page.png')});
 const grid=await open(page);
 await expect(grid.locator('.inspection-table-column>span')).toHaveText([header[0],header[1],header[3],header[4],header[5],header[6],header[7]]);
 await expect(grid.locator('[data-source-column="8"]')).toHaveCount(0);
 await showAllColumns(grid);
 await expect(grid.locator('.inspection-table-column>span')).toHaveText(header);
 await expect(cell(grid,0,8)).toHaveText('  Literal A  ',{useInnerText:false});
 await expect(cell(grid,2,8)).toHaveAttribute('data-unavailable','');
 await expect(grid).not.toContainText('DO NOT SHOW');
 await expect(grid.locator('.inspection-table-source-note')).toContainText('중복');
 await expect(page.locator('#scanform')).toBeVisible();
 expect((await page.locator('#scanform').boundingBox()).y).toBeCloseTo(dockBefore.y,0);
 await expect(page.locator('#returnInspectionCount')).toHaveText(count);
 await page.screenshot({path:info.outputPath('source-grid-wide.png')});
 let picker=await openFilter(grid,3);
 await picker.locator('.inspection-filter-search').fill('SKU-B');
 await page.screenshot({path:info.outputPath('source-grid-filter.png')});
 await picker.getByRole('button',{name:'검색 결과 해제'}).click();
 await picker.locator('.inspection-filter-search').clear();
 await picker.getByRole('button',{name:'검색 결과 해제'}).click();
 await picker.locator('.inspection-filter-search').fill('SKU-B');
 await picker.getByRole('button',{name:'검색 결과 전체 선택'}).click();
 await picker.getByRole('button',{name:'적용',exact:true}).click();
 await expect(grid.locator('[data-row][data-col="3"]')).toHaveText(['SKU-B','SKU-B']);
 await expect(grid.locator('.inspection-table-footer')).toContainText('2');
 await grid.getByRole('button',{name:'필터 초기화'}).click();
 picker=await openFilter(grid,9);
 await picker.getByRole('combobox',{name:'조건',exact:true}).selectOption('gt');
 await picker.locator('input[aria-label="조건 값"]').fill('12');
 await picker.getByRole('button',{name:'적용',exact:true}).click();
 await expect(grid.locator('[data-row][data-col="3"]')).toHaveText(['SKU-B','SKU-B']);
 await grid.getByRole('button',{name:'필터 초기화'}).click();
 picker=await openFilter(grid,10);
 await picker.getByRole('combobox',{name:'조건',exact:true}).selectOption('before');
 await picker.locator('input[aria-label="조건 값"]').fill('2026-02-01');
 await picker.getByRole('button',{name:'적용',exact:true}).click();
 await expect(grid.locator('[data-row][data-col="3"]')).toHaveText(['SKU-A','SKU-A']);
 await grid.getByRole('button',{name:'필터 초기화'}).click();
 picker=await openFilter(grid,9);
 await picker.getByRole('button',{name:'내림차순 ↓'}).click();
 await expect(grid.locator('[data-row][data-col="9"]')).toHaveText(['20','20','12','12','']);
 await grid.getByRole('button',{name:'필터 초기화'}).click();
 picker=await openFilter(grid,11);
 await picker.getByRole('combobox',{name:'조건',exact:true}).selectOption('blank');
 await picker.getByRole('button',{name:'적용',exact:true}).click();
 await expect(grid.locator('[data-row][data-col="3"]')).toHaveText(['SKU-A','SKU-A']);
 await grid.getByRole('button',{name:'필터 초기화'}).click();
 await cell(grid,0,4).click();
 await grid.locator('[role=grid]').press('Control+Shift+ArrowDown');
 await expect(cell(grid,1,4)).toHaveAttribute('data-selected','');
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await grid.locator('[role=grid]').press('Control+c');
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe("'0001234567890\n'0001234567890");
 await cell(grid,3,8).click();
 await grid.locator('[role=grid]').press('Control+c');
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe("'=SAFE");
 await grid.locator('.inspection-table-viewport').evaluate(e=>e.scrollLeft=0);

 const a=await cell(grid,0,3).boundingBox(),b=await cell(grid,1,4).boundingBox();
 await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:5});await page.mouse.up();
 await expect(cell(grid,1,4)).toHaveAttribute('data-selected','');
 await expect(cell(grid,0,3)).toHaveAttribute('data-selected','');
 const outline=grid.locator('.inspection-table-selection-outline');
 const bounds=await outline.boundingBox(),first=await cell(grid,0,3).boundingBox(),last=await cell(grid,1,4).boundingBox();
 expect(bounds.x).toBeCloseTo(first.x,0);expect(bounds.y).toBeCloseTo(first.y,0);
 expect(bounds.width).toBeCloseTo(last.x+last.width-first.x,0);expect(bounds.height).toBeCloseTo(last.y+last.height-first.y,0);
 await expect(outline).toHaveCSS('border-top-width','2px');
 await page.screenshot({path:info.outputPath('source-grid-select.png')});
 await page.locator('#theme').click();await page.screenshot({path:info.outputPath('source-grid-select-dark.png')});await page.locator('#theme').click();
 await enterScan(scanner,'0001234567890');
 await expect(grid.locator('[role=grid]')).toHaveAttribute('aria-rowcount','7');
 await page.locator('#undo').click();
 await expect(grid.locator('[role=grid]')).toHaveAttribute('aria-rowcount','6');
 await grid.getByRole('button',{name:/예외 · 작업 이력/}).click();
 await expect(grid.locator('.inspection-table-evidence').filter({hasText:'취소'})).toBeVisible();
 await grid.getByRole('button',{name:/최종 유효/}).click();
 await expect(grid.locator('[role=grid]')).toHaveAttribute('aria-rowcount','6');
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();
 await expect(page.locator('#returnInspectionCount')).toHaveText(count);
 await expect(scanner).toBeFocused();
 await page.waitForTimeout(250);await page.mouse.move(720,550);await page.mouse.wheel(0,150);
 await expect(grid).toBeVisible();
 await page.waitForTimeout(250);await grid.locator('.inspection-table-viewport').hover();await page.mouse.wheel(0,-150);
 await expect(grid).toBeHidden();
 await page.setViewportSize({width:390,height:844});
 const phone=await open(page);await expect(phone.locator('.inspection-table-viewport')).toBeVisible();
 await page.screenshot({path:info.outputPath('source-grid-mobile.png')});
 await page.locator('#theme').click();await page.screenshot({path:info.outputPath('source-grid-mobile-dark.png')});
 await expect(page.locator('#scanform')).toBeInViewport();
 await phone.locator('[role=grid]').press('Escape');await expect(phone).toBeHidden();
 const touchToggle=page.locator('.inspection-table-toggle:visible');
 await touchToggle.dispatchEvent('pointerdown',{pointerType:'touch',pointerId:7,clientX:190,clientY:650});
 await touchToggle.dispatchEvent('pointerup',{pointerType:'touch',pointerId:7,clientX:190,clientY:580});
 await expect(phone).toBeVisible();
 await phone.locator('[role=grid]').press('Escape');await expect(phone).toBeHidden();
});

for(const workflow of ['Inventory','Outbound'])test(workflow+' raw source columns and accepted scan evidence survive table navigation',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});
 await loadCartons(page,workflow);
 if(workflow==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');else await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await expect(page.locator('#cartonExternalIdentity')).toHaveCount(0);
 const before=await page.locator('#cartonInspectionCount').textContent();
 const grid=await open(page,'cartonInspection');
 const headers=await grid.locator('.inspection-table-column>span').allTextContents();expect(headers.length).toBeGreaterThan(3);
 await expect(grid.locator('[data-row="0"][data-col]')).toContainText(['0001234567890']);
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();
 await expect(page.locator('#cartonInspectionCount')).toHaveText(before);
 await expect(page.locator('#cartonScan')).toBeFocused();
 await page.screenshot({path:info.outputPath(workflow+'-first-page.png')});
});

test('legacy recovered work without original RAW displays provenance absence and retains actual events',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const grid=await open(page);
 await expect(grid.locator('.inspection-table-source-note')).toContainText('보존된 검수 필드');
 await expect(grid.locator('.inspection-table-column>span')).toContainText(['상품 코드','상품 바코드','상품명','기록 수량','예정 수량']);
 await expect(grid.locator('[data-table-row="0"]')).toContainText('0012345678901');
 await expect(grid.locator('[data-table-row="0"]')).toContainText('Field jacket');
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();
 await expect(page.locator('#returnInspectionCount')).toContainText('1 / 3');
});


test('3000 retained scans use a bounded virtual grid and keyboard range without altering work',async({beam:page,context})=>{
 test.setTimeout(90_000);
 await page.setViewportSize({width:1440,height:900});
 const raw=[{receipt:'ASN-1',barcode:'0001234567890',sku:'SKU-A',name:'Product A',qty:3000,seller:'Synthetic Store',returnTracking:'1111-2222-3333',returnChannel:'b2b'}];
 const scans=Array.from({length:3000},(_,i)=>({id:'SCAN-'+i,batch:'TABLE-3000',receipt:'ASN-1',barcode:'0001234567890',kind:'barcode',qty:1,at:new Date(1700000000000+i).toISOString(),sequence:i+1,scanOutcome:'accepted'}));
 await page.locator('#backup').setInputFiles({name:'synthetic-3000.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans,currentBatch:'TABLE-3000',receipt:'ASN-1',workNumber:1}))});
 const {profile,file}=await rawFixture(3000);
 await attachReference(page,profile,file);
 if(!await page.locator('#barcode').isVisible())await openReturnsFixtureOrder(page);
 const count=await page.locator('#returnInspectionCount').textContent();
 const start=Date.now();const grid=await open(page);await expect(grid.locator('[role=grid]')).toHaveAttribute('aria-rowcount','3001');
 await showAllColumns(grid);
 expect(Date.now()-start).toBeLessThan(5000);
 expect(await grid.locator('.inspection-table-row').count()).toBeLessThan(100);
 await cell(grid,0,4).click();await grid.locator('[role=grid]').press('Control+Shift+ArrowDown');
 await expect(cell(grid,2999,4)).toHaveAttribute('data-selected','');
 const outline=grid.locator('.inspection-table-selection-outline');
 await expect(outline).toHaveCSS('height','102000px'); // actual 3,000-row range, not clipped window

 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await grid.locator('[role=grid]').press('Control+c');
 const clipboard=await page.evaluate(()=>navigator.clipboard.readText());
 expect(clipboard.split('\n')).toHaveLength(3000);
 expect(clipboard.split('\n').every(x=>x==="'0001234567890")).toBe(true);
 const viewport=grid.locator('.inspection-table-viewport');
 await viewport.evaluate(e=>{e.scrollTop=0;e.scrollLeft=0;});
 await grid.locator('[data-grid-row="0"]').click();
 await viewport.evaluate(e=>e.scrollTop=e.scrollHeight);
 await grid.locator('[data-grid-row="2999"]').click({modifiers:['Shift']});
 await expect(grid.locator('.inspection-table-selection-outline')).toHaveCSS('height','102000px');
 const handle=grid.locator('[data-resize-kind="row"][data-resize-index="2999"]'),b=await handle.boundingBox();
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2+6,{steps:4});await page.mouse.up();
 await expect(grid.locator('.inspection-table-body')).toHaveCSS('height','120000px');
 await expect(grid.locator('.inspection-table-selection-outline')).toHaveCSS('height','120000px');
 await viewport.evaluate(e=>e.scrollTop=e.scrollHeight);
 await expect(grid.locator('[data-table-row="2999"]')).toHaveCSS('height','40px');

 expect(await grid.locator('.inspection-table-row').count()).toBeLessThan(100);
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();
 await expect(page.locator('#returnInspectionCount')).toHaveText(count);
});

test('RAW column drag moves in both directions, preserves filter identity and copies visible order',async({beam:page,context})=>{
 await page.setViewportSize({width:1440,height:900});const {header,profile,file}=await rawFixture();
 await attachReference(page,profile,file);if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);
 for(const code of ['0001234567890','0001234567892'])await enterScan(page.locator('#barcode'),code);
 const count=await page.locator('#returnInspectionCount').textContent();
 const grid=await open(page),getHeaders=()=>grid.locator('.inspection-table-column>span').allTextContents();
 await showAllColumns(grid);
 const drag=async(source,target,after)=>{
  const a=await grid.locator('[data-move-column="'+source+'"]').boundingBox(),b=await grid.locator('[data-source-column="'+target+'"]').boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(b.x+b.width*(after?.85:.15),b.y+b.height/2,{steps:10});await page.mouse.up();
 };
 await drag(1,3,true);expect((await getHeaders()).slice(0,5)).toEqual([header[0],header[2],header[3],header[1],header[4]]);
 await drag(1,2,false);expect(await getHeaders()).toEqual(header);
 const filter=await openFilter(grid,3);await filter.locator('.inspection-filter-search').fill('SKU-B');
 await filter.getByRole('button',{name:'검색 결과 해제'}).click();await filter.locator('.inspection-filter-search').clear();await filter.getByRole('button',{name:'검색 결과 해제'}).click();
 await filter.locator('.inspection-filter-search').fill('SKU-B');await filter.getByRole('button',{name:'검색 결과 전체 선택'}).click();await filter.getByRole('button',{name:'적용',exact:true}).click();
 await drag(3,1,false);expect((await getHeaders()).slice(0,4)).toEqual([header[0],header[3],header[1],header[2]]);
 await expect(grid.locator('[data-source-col="3"]')).toHaveText('SKU-B');
 await cell(grid,0,1).click();await context.grantPermissions(['clipboard-read','clipboard-write']);
 await grid.locator('[role=grid]').press('Control+c');await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('SKU-B');
 await grid.locator('[data-move-column="3"]').press('Alt+ArrowRight');
 await expect(grid.locator('[data-source-col="3"]')).toHaveAttribute('data-selected','');
 await expect(grid.locator('.inspection-table-selection-outline')).toHaveCount(1);

 expect((await getHeaders()).slice(0,4)).toEqual([header[0],header[1],header[3],header[2]]);
 await grid.getByRole('button',{name:'열 순서 초기화'}).click();expect(await getHeaders()).toEqual(header);
 await expect(grid.locator('[data-source-col="3"]')).toHaveText('SKU-B');
 const columnMenu=await columnsPicker(grid);await columnMenu.getByRole('checkbox',{name:'품번 raw · 4'}).uncheck();
 await columnMenu.getByRole('button',{name:'적용',exact:true}).click();
 await expect(grid.locator('[data-source-column="3"]')).toHaveCount(0);
 await expect(grid.locator('[role=grid]')).toHaveAttribute('aria-rowcount','3');
 await expect(grid.locator('.inspection-table-detail')).toContainText('숨긴 열의 필터');
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();
 await expect(page.locator('#returnInspectionCount')).toHaveText(count);
});

test('whole rows and columns resize together and double-click auto-fit measured content',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});const {profile,file}=await rawFixture();
 await attachReference(page,profile,file);if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);for(const code of ['0001234567890','0001234567892'])await enterScan(page.locator('#barcode'),code);
 const count=await page.locator('#returnInspectionCount').textContent(),grid=await open(page);await showAllColumns(grid);
 const col=source=>grid.locator('[data-source-column="'+source+'"]'),row=index=>grid.locator('[data-table-row="'+index+'"]');
 const resize=async(kind,index,delta)=>{
  const handle=grid.locator('[data-resize-kind="'+kind+'"][data-resize-index="'+index+'"]'),bounds=await handle.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();
  await page.mouse.move(bounds.x+bounds.width/2+(kind==='column'?delta:0),bounds.y+bounds.height/2+(kind==='row'?delta:0),{steps:8});await page.mouse.up();
 };
 await col(3).locator(':scope>span').click();await col(4).locator(':scope>span').click({modifiers:['Shift']});
 await expect(col(3)).toHaveAttribute('aria-selected','true');await expect(col(4)).toHaveAttribute('aria-selected','true');
 const prior=(await col(3).boundingBox()).width;await resize('column',3,60);
 const manual=(await col(3).boundingBox()).width;expect(manual).toBeCloseTo(prior+60,0);expect((await col(4).boundingBox()).width).toBeCloseTo(manual,0);
 await grid.locator('[data-resize-kind="column"][data-resize-index="3"]').dblclick();
 const fitted=(await col(3).boundingBox()).width;expect((await col(4).boundingBox()).width).toBeCloseTo(fitted,0);expect(fitted).toBeLessThan(manual);
 await grid.locator('[data-grid-row="0"]').click();await grid.locator('[data-grid-row="1"]').click({modifiers:['Shift']});
 await expect(cell(grid,0,0)).toHaveAttribute('data-selected','');await expect(cell(grid,1,0)).toHaveAttribute('data-selected','');
 await resize('row',0,40);
 const height=(await row(0).boundingBox()).height;expect(height).toBe(74);expect((await row(1).boundingBox()).height).toBe(height);
 await page.screenshot({path:info.outputPath('resized-whole-rows.png')});
 await grid.locator('[data-resize-kind="row"][data-resize-index="0"]').dblclick();
 const fitHeight=(await row(0).boundingBox()).height;expect(fitHeight).toBeLessThan(height);expect((await row(1).boundingBox()).height).toBe(fitHeight);
 await grid.locator('[role=grid]').press('Escape');await expect(grid).toBeHidden();await expect(page.locator('#returnInspectionCount')).toHaveText(count);
});
test('common inspection keeps original identity and removes duplicate external header',async({beam:page})=>{
 const {loadReturnsFixture}=await import('./beam-fixture.mjs');await loadReturnsFixture(page);await openReturnsFixtureOrder(page);
 await expect(page.locator('#returnExternalIdentity')).toHaveCount(0);const original=await page.locator('#externalRef').textContent();expect(original).toContain('EX-01');
 await page.locator('#fileMenuButton').click();await page.locator('#language').click();if(await page.locator('#fileMenuPanel').isVisible())await page.locator('#fileMenuButton').click();
 await expect(page.locator('#returnExternalIdentity')).toHaveCount(0);await expect(page.locator('#externalRef')).toContainText('EX-01');
});


test('literal header cells can join a drag selection and copy in current visible order',async({beam:page,context},info)=>{
 await page.setViewportSize({width:1440,height:900});const {header,profile,file}=await rawFixture();
 await attachReference(page,profile,file);if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);for(const code of ['0001234567890','0001234567892'])await enterScan(page.locator('#barcode'),code);
 const grid=await open(page);await showAllColumns(grid);const viewport=grid.locator('[role=grid]');
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 const copy=async expected=>{await viewport.press('Control+c');await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(expected);};
 await grid.getByRole('button',{name:'제목 행 선택'}).click();await copy(header.join('\t'));
 await expect(grid.locator('.inspection-table-header-selection-outline')).toHaveCSS('border-bottom-width','2px');
 await expect(grid.locator('.inspection-table-selection-outline')).toHaveCount(0);
 const head=grid.locator('[data-source-column="3"]>span'),target=cell(grid,1,4);
 await head.scrollIntoViewIfNeeded();const a=await head.boundingBox(),b=await target.boundingBox();
 await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8});await page.mouse.up();
 await copy("품번 raw\tBarCode EXACT\nSKU-A\t'0001234567890\nSKU-B\t'0001234567892");
 const h=grid.locator('.inspection-table-header-selection-outline'),d=grid.locator('.inspection-table-selection-outline');
 await expect(h).toHaveCSS('border-bottom-width','0px');await expect(d).toHaveCSS('border-top-width','0px');
 const hr=await h.boundingBox(),dr=await d.boundingBox();expect(hr.x).toBeCloseTo(dr.x,0);expect(hr.width).toBeCloseTo(dr.width,0);expect(hr.y+hr.height).toBeCloseTo(dr.y,0);
 await page.screenshot({path:info.outputPath('header-and-data-outline.png')});
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(a.x+a.width/2,a.y+a.height/2,{steps:8});await page.mouse.up();
 await copy("품번 raw\tBarCode EXACT\nSKU-A\t'0001234567890\nSKU-B\t'0001234567892");
 await cell(grid,0,4).click();await viewport.press('Shift+ArrowUp');await copy("BarCode EXACT\n'0001234567890");
 await cell(grid,0,4).click();await copy("'0001234567890");
 await grid.locator('[data-source-column="4"]>span').click();await copy("BarCode EXACT\n'0001234567890\n'0001234567892");
 await grid.locator('[data-move-column="4"]').press('Alt+ArrowRight');await copy("BarCode EXACT\n'0001234567890\n'0001234567892");
 await expect(grid.getByRole('button',{name:'검수 화면으로 돌아가기'})).toHaveCSS('clip-path','inset(50%)');
 await viewport.press('Escape');await expect(grid).toBeHidden();
});

test('reverse table gesture is top-only, restores selected view and supports a touch down-pull',async({beam:page,context})=>{
 await page.setViewportSize({width:1440,height:850});const {profile,file}=await rawFixture(30);
 await attachReference(page,profile,file);if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);for(let i=0;i<24;i++)await enterScan(page.locator('#barcode'),'0001234567890');
 const count=await page.locator('#returnInspectionCount').textContent(),grid=await open(page),viewport=grid.locator('[role=grid]');
 await cell(grid,0,3).click();await viewport.press('Shift+ArrowUp');
 await expect(grid.locator('.inspection-table-header-selection-outline')).toBeVisible();
 const picker=await openFilter(grid,3);await picker.locator('.inspection-filter-condition select').selectOption('equals');await picker.locator('input[aria-label="조건 값"]').fill('SKU-A');await picker.getByRole('button',{name:'적용',exact:true}).click();
 await cell(grid,0,3).click();await viewport.press('Shift+ArrowUp');
 await viewport.evaluate(node=>node.scrollTop=node.scrollHeight);await viewport.hover();await page.mouse.wheel(0,-120);await expect(grid).toBeVisible();
 await viewport.evaluate(node=>node.scrollTop=0);await page.waitForTimeout(250);await page.mouse.wheel(120,0);await expect(grid).toBeVisible();
 await page.waitForTimeout(250);await page.mouse.wheel(0,-20);await expect(grid).toBeVisible();await page.mouse.wheel(0,-120);await expect(grid).toBeHidden();
 await expect(page.locator('#barcode')).toBeFocused();const again=await open(page);await expect(again.locator('[data-filter-col="3"]')).toHaveAttribute('data-active','');await expect(again.locator('.inspection-table-header-selection-outline')).toBeVisible();
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);const body=again.locator('.inspection-table-viewport');await body.evaluate(node=>{node.scrollTop=0;node.scrollLeft=0;});
 const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 const bounds=await body.boundingBox(),x=bounds.x+100,y=bounds.y+60;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(const delta of [20,40,65,90])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+delta}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
 await expect(again).toBeHidden();await expect(page.locator('#returnInspectionCount')).toHaveText(count);
});


test('actual browser recovery after RAW import restores safe mapped header labels and retained normalized grid without relinking',async({beam:page,browser})=>{
 const {profile,file}=await rawFixture();await attachReference(page,profile,file);if(!await page.locator('#beamQuery').isVisible())await page.locator('#beamCommandBrowse').click();
 await openReturnsFixtureOrder(page);await enterScan(page.locator('#barcode'),'0001234567890');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 const checkpoint=await page.evaluate(async()=>{const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));return JSON.parse((await createIndexedRecoveryStore().read('v2:returns')).text);});
 const labels={sku:'품번 raw',barcode:'BarCode EXACT',name:'제품 이름 original',qty:'Planned Count'};
 expect(checkpoint.tableHeaders).toEqual(labels);expect(JSON.stringify(checkpoint)).not.toContain('사용자 추가 열');expect(JSON.stringify(checkpoint)).not.toContain('Literal A');
 await page.locator('#fileMenuButton').click();
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
 const {readFile}=await import('node:fs/promises');const saved=JSON.parse(await readFile(await download.path(),'utf8'));expect(saved.tableHeaders).toEqual(labels);

 await page.reload();await expect(page.locator('#beamRecoverDraft')).toBeVisible();await expect(page.locator('#beamRecoveryConnect')).toBeHidden();await page.locator('#beamRecoverDraft').click();
 await expect(page.locator('#barcode')).toBeEnabled();const grid=await open(page);
 const check=async view=>{
  await expect(view.locator('.inspection-table-source-note')).toContainText('보존된 검수 필드');
  const names=await view.locator('.inspection-table-column>span').allTextContents();expect(names).toContain('품번 raw');expect(names).toContain('BarCode EXACT');expect(names).toContain('제품 이름 original');
  expect(names).not.toContain('사용자 추가 열');expect(names).not.toContain('Literal date');
  await expect(view.locator('[data-table-row="0"]')).toContainText('SKU-A');await expect(view.locator('[data-table-row="0"]')).toContainText('0001234567890');await expect(view.locator('[data-table-row="0"]')).toContainText('Product A');await expect(view).not.toContainText('Literal A');
 };
 await check(grid);await grid.locator('[role=grid]').press('Escape');await expect(page.locator('#returnInspectionCount')).toContainText('1 / 8');
 const fresh=await browser.newContext();try{const reader=await fresh.newPage();await reader.goto(page.url());await reader.locator('#backup').setInputFiles(await download.path());await expect(reader.locator('#barcode')).toBeEnabled();await check(await open(reader));}finally{await fresh.close();}
});
