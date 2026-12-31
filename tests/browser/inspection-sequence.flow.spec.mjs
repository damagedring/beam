import { expect } from '@playwright/test';
import { chooseInventoryScope, enterScan, loadCartons, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

test('Returns scan rail aligns with recent rows, reviews by event on phone and desktop, and preserves Results',async({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0001-7001');
 const input=page.locator('#barcode'), reset=page.locator('#reset');
 await expect(input).toBeEnabled();
 for(let i=0;i<15;i++)await enterScan(input,'CLB01501');
 await enterScan(input,'VERIFY-UNKNOWN');
 const list=page.locator('#scanActivity table'), rail=page.locator('#returnScanSequence');
 const numbers=rail.locator('.inspection-scan-ordinal'), current=rail.locator('[aria-current=true]');
 const heading=page.locator('#lastScanned .last-scanned-label'), counts=page.locator('#returnResultsUnits');
 const pinned=page.getByRole('region',{name:'고정된 스캔',exact:true});
 const pinnedNext=pinned.getByRole('button',{name:'다음 고정 스캔'});
 const pinnedPrev=pinned.getByRole('button',{name:'이전 고정 스캔'});
 const overall=page.getByRole('region',{name:'오더 전체 진행',exact:true});
 await expect(counts).toHaveText('7 + 초과 8 / 145 EA');
 await expect(counts).toHaveAttribute('aria-label','정상 확인 7 EA, 초과 8 EA, 예정 145 EA');
 await expect(overall.getByRole('button',{name:'초과 스캔 8건'})).toBeVisible();
 await expect(list.locator('thead th')).toHaveCount(4);
 await expect(list.locator('thead th').first()).toHaveText('제품명');
 await expect(list.locator('.inspection-scan-ordinal')).toHaveCount(0);
 await expect(heading).toHaveText('Last Scanned#16');

 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});
  const desktop=width===1440;
  await expect(page.locator('#scanActivityTitle')).toBeHidden();
  await expect(list).toHaveAttribute('aria-label',desktop?'최근 입력 18건':'최근 입력 5건');
  // Excess/unknown occupy their real pinned rows, never duplicate slots in the
  // rolling band. Normal rows still stay available after a burst of exceptions.
  await expect(numbers).toHaveText(desktop?['1','2','3','4','5','6','7']:['3','4','5','6','7']);
  await expect(list.locator('td.sheet-time time')).toHaveCount(desktop?7:5);
  for(let i=0;i<4&&await pinnedPrev.isEnabled();i++)await pinnedPrev.click();
  await expect(pinned.locator('[data-scan-ordinal]')).toHaveText(desktop?['8','9','10']:['8','9']);
  for(let i=0;i<4&&await pinnedNext.isEnabled();i++)await pinnedNext.click();
  const latest=pinned.getByRole('button',{name:'스캔 16 · 미확인'});
  await expect(latest).toBeVisible();
  const row=pinned.locator('[data-sequence-row]').filter({has:page.locator('[data-cell-state=unknown]')});
  await expect(row).toHaveAttribute('id',await latest.getAttribute('aria-controls'));
  const event=await row.getAttribute('data-return-scan-event');
  await expect(list.locator('[data-return-scan-event="'+event+'"]')).toHaveCount(0);
  const time=row.locator('.sheet-time time');
  expect((await time.boundingBox()).x).toBeGreaterThan((await row.locator('.sheet-name').boundingBox()).x);
  await expect(time).toHaveAttribute('datetime',/^\d{4}-\d{2}-\d{2}/);
  const verdictOffset=await row.locator('.sheet-status').evaluate(cell=>{
   const mark=cell.querySelector('.status-symbol').getBoundingClientRect(),slot=cell.getBoundingClientRect();
   return Math.abs(mark.x+mark.width/2-slot.x-slot.width/2);
  });
  expect.soft(verdictOffset,'unverified verdict shares the status track center').toBeLessThanOrEqual(1);
  const line=await latest.evaluate(b=>{const row=document.getElementById(b.getAttribute('aria-controls')).getBoundingClientRect(),n=b.getBoundingClientRect();return {delta:Math.abs(row.top+row.height/2-n.top-n.height/2),lane:n.right<=row.left};});
  expect(line.lane).toBe(true);
  expect(line.delta).toBeLessThan(2);
  await expect(reset).toBeHidden();
  await page.screenshot({path:info.outputPath('returns-'+width+'.png')});
 }
 const accepted=rail.locator('[data-scan-ordinal="7"]');
 await accepted.click();
 await expect(heading).toHaveText('Last Scanned#7');
 await expect(page.locator('#lastScannedProgress')).toHaveText('1 EA');
 await expect(counts).toHaveText('7 + 초과 8 / 145 EA');
 await accepted.press('ArrowUp');
 await expect(current).toHaveText('6');
 await current.press('End');
 await expect(current).toHaveText('7');
 const markers=page.locator('#beamTerminal .inspection-ordinal-marker:visible');
 await expect.soft(markers).toHaveCount(1);
 await pinnedPrev.click();
 const pinnedReview=pinned.locator('[data-scan-ordinal="14"]');
 await pinnedReview.click();
 await expect(heading).toHaveText('Last Scanned#14');
 await expect.soft(markers).toHaveCount(1);
 await pinnedReview.press('End');
 await expect(heading).toHaveText('Last Scanned#15');
 await expect.soft(markers).toHaveCount(1);
 await expect(current).toHaveText('7');
 await page.locator('#activityMinimize').click();
 await expect(list).toBeHidden();
 await page.locator('#activityMinimize').click();
 await expect(list).toBeVisible();
 await enterScan(input,'CLB01502');
 await expect(current).toHaveText('17');
 await expect(heading).toHaveText('Last Scanned#17');
});

test.describe('touch inspection rail',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 test('Inventory keeps ordinal hit targets separate and centers the excess mark',async({beam:page},info)=>{
  await loadCartons(page,'Inventory');
  await chooseInventoryScope(page,'LOC-1','BOX-1');
  const input=page.locator('#cartonScan');
  for(const code of ['0001234567890','0001234567890','0001234567890','0001234567890','0999900012345'])await enterScan(input,code);
  const ordinals=page.locator('#cartonInspection .inspection-scan-ordinal:visible');
  await expect(ordinals).toHaveCount(5);
  const rects=await ordinals.evaluateAll(nodes=>nodes.map(el=>{
   const box=el.getBoundingClientRect();return {top:box.top,bottom:box.bottom,height:box.height};
  }).sort((a,b)=>a.top-b.top));
  for(const [i,box] of rects.entries()){
   expect.soft(box.height).toBeGreaterThanOrEqual(44);
   if(i>0)expect.soft(box.top-rects[i-1].bottom).toBeGreaterThanOrEqual(-0.1);
  }
  const excess=page.locator('#cartonInspection tr[data-sequence-row] .sheet-status[data-cell-state=excess]').first();
  const offset=await excess.evaluate(cell=>{
   const icon=cell.querySelector('svg').getBoundingClientRect(),slot=cell.getBoundingClientRect();
   return {x:Math.abs(icon.x+icon.width/2-slot.x-slot.width/2),y:Math.abs(icon.y+icon.height/2-slot.y-slot.height/2)};
  });
  expect.soft(offset.x).toBeLessThanOrEqual(1);
  expect.soft(offset.y).toBeLessThanOrEqual(1);
  await ordinals.filter({hasText:/^4$/}).tap();
  await expect(page.locator('#cartonLastItem .last-scanned-ordinal')).toHaveText('#4');
  await page.screenshot({path:info.outputPath('inventory-touch-rail.png')});
 });
});

test('desktop Returns shows 18 distinct recent scans and scrolls inside the ledger while the phone stays compact',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:1000});
 const item={receipt:'DENSE-1',seller:'Fictional store',returnChannel:'b2b',returnTracking:'1111-2222-3333',qty:40};
 const raw=[
  {...item,sku:'FIELD-BLK',barcode:'0012345678901',name:'Field Jacket / Black / 2',brand:'Cry Later'},
  {...item,sku:'FAN-CBN',barcode:'0087654321098',name:'Fan Pleated Top / Carbon / 4',brand:'Cry Later'},
 ];
 await page.locator('#backup').setInputFiles({name:'fictional-long-work.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 const input=page.locator('#barcode'),rail=page.locator('#returnScanSequence'),current=rail.locator('[aria-current=true]');
 const dock=page.locator('#scanform'),readout=page.locator('#lastScanned'),ledger=page.locator('#scanActivityViewport');
 const [readoutBefore,dockBefore]=await Promise.all([readout.boundingBox(),dock.boundingBox()]);
 for(let i=0;i<24;i++)await enterScan(input,raw[i%2].barcode);
 const rows=ledger.locator('tbody [data-return-scan-event]');
 await expect(rows).toHaveCount(18);
 expect(await rows.evaluateAll(items=>new Set(items.map(row=>row.dataset.returnScanEvent)).size)).toBe(18);
 await expect(rail.locator('button').first()).toHaveText('7');
 await expect(rail.locator('button').last()).toHaveText('24');
 await expect(current).toHaveText('24');
 const fullyVisible=()=>ledger.evaluate(view=>{
  const zone=view.getBoundingClientRect();
  return [...view.querySelectorAll('[data-return-scan-event]')].filter(node=>{
   const row=node.getBoundingClientRect();
   return row.top>=zone.top-1&&row.bottom<=Math.min(zone.bottom,window.innerHeight)+1;
  }).length;
 });
 await expect.poll(fullyVisible).toBeGreaterThanOrEqual(15);
 expect((await readout.boundingBox()).y).toBeCloseTo(readoutBefore.y,0);
 expect((await dock.boundingBox()).y).toBeCloseTo(dockBefore.y,0);
 await page.screenshot({path:info.outputPath('returns-desktop-dense.png')});
 await page.setViewportSize({width:1440,height:900});
 await expect.poll(fullyVisible).toBeGreaterThanOrEqual(15);
 await page.setViewportSize({width:1440,height:650});
 await expect.poll(()=>ledger.evaluate(node=>node.scrollHeight-node.clientHeight)).toBeGreaterThan(0);
 await expect(rail.locator('button').last()).toBeInViewport();
 const actionRow=page.locator('#returnPrimaryActions');
 await expect.poll(async()=>{
  const [list,actions,scanDock]=await Promise.all([ledger,actionRow,dock].map(e=>e.boundingBox()));
  // The action dock shares the bottom row with the scan dock, not the ledger.
  return actions.y>=list.y+list.height
   && actions.x>=scanDock.x+scanDock.width
   && actions.y<scanDock.y+scanDock.height&&actions.y+actions.height>scanDock.y
   && actions.y+actions.height<=650;
 }).toBe(true);
 await current.press('Home');
 await expect(current).toHaveText('7');
 await expect(current).toBeFocused();
 await expect.poll(()=>ledger.evaluate(node=>node.scrollTop)).toBeLessThanOrEqual(2);
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#7');
 await current.press('End');
 await expect(current).toHaveText('24');
 await expect.poll(()=>ledger.evaluate(node=>node.scrollHeight-node.clientHeight-node.scrollTop)).toBeLessThanOrEqual(2);
 await page.setViewportSize({width:390,height:844});
 await expect(rows).toHaveCount(5);
 await expect(current).toHaveText('24');
 await current.press('ArrowUp');
 await expect(current).toHaveText('23');
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#23');
 await expect(input).toBeInViewport();
 await page.screenshot({path:info.outputPath('returns-phone-compact.png')});
});
