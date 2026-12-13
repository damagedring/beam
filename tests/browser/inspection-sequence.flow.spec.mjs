import { expect } from '@playwright/test';
import { enterScan, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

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
 await expect(counts).toHaveText('7 / 145 EA');
 await expect(numbers).toHaveText(Array.from({length:16},(_,index)=>String(index+1)));
 await expect(list.locator('thead th')).toHaveCount(4);
 await expect(list.locator('thead th').first()).toHaveText('제품명');
 await expect(list.locator('.inspection-scan-ordinal')).toHaveCount(0);
 await expect(rail).toBeVisible();
 await expect(heading).toHaveText('Last Scanned#16');
 const final=list.locator('tr.sheet-row').last();
 await expect(final.locator('[data-cell-state=unknown]')).toBeVisible();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});
  await expect(page.locator('#scanActivityTitle')).toBeHidden();
  const desktop=width===1440;
  await expect(page.getByRole('region',{name:desktop?'최근 입력 18건':'최근 입력 5건',exact:true})).toBeVisible();
  await expect(list.locator('td.sheet-time time')).toHaveCount(desktop?16:5);
  const time=final.locator('.sheet-time time');
  expect((await time.boundingBox()).x).toBeGreaterThan((await final.locator('.product-name-inline').boundingBox()).x);
  await expect(time).toHaveAttribute('datetime',/^\d{4}-\d{2}-\d{2}/);
  await expect(page.locator('#activityMinimize')).toBeVisible();
  await expect(current).toHaveText('16');
  await expect(current).toBeVisible();
  await expect(current).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const line=await current.evaluate(b=>{const row=document.getElementById(b.getAttribute('aria-controls')).getBoundingClientRect(),n=b.getBoundingClientRect();return {delta:Math.abs(row.top+row.height/2-n.top-n.height/2),lane:n.right<=row.left};});
  expect(line.lane).toBe(true);
  expect(line.delta).toBeLessThan(2);
  await expect(reset).toBeHidden();
  await page.screenshot({path:info.outputPath('returns-'+width+'.png')});
 }
 await numbers.nth(2).click();
 await expect(heading).toHaveText('Last Scanned#14');
 await expect(page.locator('#lastScannedProgress')).toHaveText('1 EA');
 await expect(counts).toHaveText('7 / 145 EA');
 await current.press('ArrowUp');
 await expect(current).toHaveText('13');
 for(let i=0;i<13;i++)await current.press('ArrowUp');
 await expect(current).toHaveText('2');
 await current.press('ArrowDown');
 await expect(current).toHaveText('3');
 await current.press('End');
 await expect(current).toHaveText('16');
 await expect(heading).toHaveText('Last Scanned#16');
 await page.locator('#activityMinimize').click();
 await expect(list).toBeHidden();
 await page.locator('#activityMinimize').click();
 await expect(list).toBeVisible();
 await current.press('ArrowUp');
 await enterScan(input,'CLB01502');
 await expect(current).toHaveText('17');
 await expect(heading).toHaveText('Last Scanned#17');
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
  return actions.y>=list.y+list.height&&actions.y+actions.height<=scanDock.y+1;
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
