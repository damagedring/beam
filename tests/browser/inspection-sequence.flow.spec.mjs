import { expect } from '@playwright/test';
import { enterScan, test } from './beam-fixture.mjs';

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
 const list=page.locator('#scanActivity table'), rail=page.locator('#scanActivitySection');
 const numbers=rail.locator('.inspection-scan-ordinal'), current=rail.locator('[aria-current=true]');
 const heading=page.locator('#lastScanned .last-scanned-label'), counts=page.locator('#returnResultsUnits');
 await expect(counts).toHaveText('7 / 145 EA');
 await expect(numbers).toHaveCount(15);
 await expect(list.locator('thead th')).toHaveCount(4);
 await expect(list.locator('thead th').first()).toHaveText('제품명');
 await expect(list.locator('.sheet-name .inspection-scan-ordinal')).toHaveCount(15);
 await expect(rail).toBeVisible();
 await expect(heading).toHaveText('Last Scanned#16');
 const final=list.locator('tr.sheet-row').last();
 await expect(final.locator('[data-cell-state=unknown]')).toBeVisible();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});
  await expect(page.locator('#scanActivityTitle')).toBeVisible();
  const limit=width>1060?15:5;
  await expect(numbers).toHaveCount(limit);
  await expect(numbers).toHaveText(Array.from({length:limit},(_,i)=>(i===limit-1?'→':'')+String(17-limit+i)));
  await expect(list.locator('td.sheet-time time')).toHaveCount(limit);
  const time=list.locator('tr[data-scan-selected] time');
  expect((await time.boundingBox()).x).toBeGreaterThan((await current.boundingBox()).x);
  await expect(time).toHaveAttribute('datetime',/^\d{4}-\d{2}-\d{2}/);
  await expect(page.locator('#activityMinimize')).toHaveCount(0);
  await expect(current).toHaveText('→16');
  await expect(current).toBeVisible();
  await expect(current).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const line=await current.evaluate(b=>{const row=document.getElementById(b.getAttribute('aria-controls')).getBoundingClientRect(),n=b.getBoundingClientRect();return {delta:Math.abs(row.top+row.height/2-n.top-n.height/2),lane:n.right<=b.parentElement.querySelector('.product-name-inline').getBoundingClientRect().left+1};});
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
 await expect(current).toHaveText('→13');
 for(let i=0;i<13;i++)await current.press('ArrowUp');
 await expect(current).toHaveText('→2');
 await current.press('ArrowDown');
 await expect(current).toHaveText('→3');
 await current.press('End');
 await expect(current).toHaveText('→16');
 await expect(heading).toHaveText('Last Scanned#16');
 await current.press('ArrowUp');
 await enterScan(input,'CLB01502');
 await expect(current).toHaveText('→17');
 await expect(heading).toHaveText('Last Scanned#17');
});


test('only appends move the full five-row window and the ordinal rides inside each row',async({beam:page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>{
  const animate=Element.prototype.animate;
  window.recentAnimations=[];
  Element.prototype.animate=function(frames,options){
   if(this.matches('#scanActivity tr[data-scan-event]'))window.recentAnimations.push({
    ordinal:this.querySelector('[data-scan-ordinal]')?.dataset.scanOrdinal,
    offset:Number.parseFloat(frames[0].transform.match(/-?[0-9.]+/)[0]),
   });
   return animate.call(this,frames,options);
  };
 });
 const products=['CLB01501','CLB01502'].map((barcode,index)=>({
  receipt:'MOTION',external:'MOTION-1',seller:'Motion test store',returnTracking:'0001002',
  sku:'SKU-'+index,barcode,name:'Scan sample '+index,qty:50,
 }));
 await page.locator('#backup').setInputFiles({name:'motion-work.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw:products,sku:[],loc:[]},scans:[]}))});
 await expect(page.locator('#beamQuery')).toBeVisible();
 await enterScan(page.locator('#beamQuery'),'0001002');
 await expect(page.locator('#barcode')).toBeEnabled();
 const scan=page.locator('#barcode'), ordinal=page.locator('#scanActivity [data-scan-ordinal]');
 for(let i=0;i<6;i++)await enterScan(scan,'CLB01501');
 for(const n of [7,8]){
  await page.waitForFunction(()=>!document.querySelector('#scanActivity').getAnimations({subtree:true}).length);
  await page.evaluate(()=>window.recentAnimations.length=0);
  await enterScan(scan,'CLB01501');
  await expect(ordinal).toHaveText(Array.from({length:5},(_,i)=>(i===4?'→':'')+String(n-4+i)));
  const motion=await page.evaluate(()=>window.recentAnimations);
  expect(motion.map(x=>x.ordinal)).toEqual(Array.from({length:5},(_,i)=>String(n-4+i)));
  for(const item of motion)expect(item.offset).toBeGreaterThan(35);
  await expect(page.locator('#scanActivity .recent-exit-row')).toHaveCount(0);
  await expect(ordinal.first()).toBeVisible();
 }
 await page.evaluate(()=>window.recentAnimations.length=0);
 await page.locator('#scanActivity [aria-current=true]').press('ArrowUp');
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#7');
 expect(await page.evaluate(()=>window.recentAnimations)).toEqual([]);
 await page.emulateMedia({reducedMotion:'reduce'});
 await enterScan(scan,'CLB01502');
 await expect(ordinal.last()).toHaveText('→9');
 expect(await page.evaluate(()=>window.recentAnimations)).toEqual([]);
 await page.emulateMedia({reducedMotion:'no-preference'});
 const geometry = await scan.evaluate(async field=>{
  const panel=document.getElementById('scanActivity');
  const labels=()=>[...panel.querySelectorAll('[data-scan-ordinal]')].map(el=>Number(el.dataset.scanOrdinal));
  const snapshot=()=>Array.from(panel.querySelectorAll('tr[data-scan-event]'),row=>{
   const button=row.querySelector('[data-scan-ordinal]'), r=row.getBoundingClientRect(), b=button.getBoundingClientRect();
   return [Number(button.dataset.scanOrdinal),r.top,Math.abs(r.top+r.height/2-b.top-b.height/2)];
  });
  const count=()=>panel.querySelectorAll('.recent-exit-row').length;
  const post=()=>{field.value='CLB01501';field.form.requestSubmit();};
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const frames=[{rows:snapshot(),ghost:count()}];
  post();
  for(let i=0;i<3;i++){
   await frame();
   frames.push({rows:snapshot(),ghost:count()});
  }
  const firstStillMoving=panel.getAnimations({subtree:true}).length>0;
  post();
  for(let i=0;i<25;i++){
   await frame();
   frames.push({rows:snapshot(),ghost:count()});
  }
  return {firstStillMoving,labels:labels(),frames};
 });
 expect(geometry.firstStillMoving).toBe(true);
 expect(geometry.labels).toEqual([7,8,9,10,11]);
 for(const frame of geometry.frames){
  expect(frame.rows).toHaveLength(5);
  expect(frame.ghost).toBeLessThanOrEqual(1);
  for(const [, ,distance] of frame.rows)expect(distance).toBeLessThan(2);
 }
 for(const n of [7,8,9]){
  const tops=geometry.frames.map(frame=>frame.rows.find(row=>row[0]===n)[1]);
  for(let i=1;i<tops.length;i++)expect(tops[i]-tops[i-1]).toBeLessThan(1);
 }
 await expect(page.locator('#scanActivity .recent-exit-row')).toHaveCount(0);
});


test('wide ASN recent input follows at bottom, preserves an older reading position, and switches to five on mobile',async({beam:page},info)=>{
 const entries=[
  {receipt:'TEST-1',external:'REF-1',seller:'Fictional store',returnTracking:'1111-2222-3333',barcode:'0012345678901',sku:'SKU-A',name:'Utility Pocket Field Jacket / Natural Indigo / Large / Warehouse Capture Edition',qty:50},
  {receipt:'TEST-2',external:'REF-2',seller:'Other fictional store',returnTracking:'1111-2222-4444',barcode:'0012345678902',sku:'SKU-B',name:'Field cap',qty:50},
 ];
 await page.locator('#backup').setInputFiles({name:'fictional-orders.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw:entries,sku:[],loc:[]},scans:[]}))});
 await enterScan(page.locator('#beamQuery'),entries[0].returnTracking);
 const scan=page.locator('#barcode'), dock=page.locator('#scanform'), viewport=page.locator('#scanActivityViewport');
 const rows=viewport.locator('[data-sequence-row]'), number=rows.locator('[data-scan-ordinal]');
 const ordinal=n=>number.locator('xpath=self::*[@data-scan-ordinal="'+n+'"]');
 const bottom=()=>viewport.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
 const offset=s=>s.evaluate(el=>el.getBoundingClientRect().top-document.querySelector('#scanActivityViewport').getBoundingClientRect().top);
 await expect(scan).toBeEnabled();
 for(let i=0;i<21;i++)await enterScan(scan,entries[0].barcode);
 await expect(number).toHaveCount(15);
 await expect(number.first()).toHaveText('7');
 await expect(number.last()).toHaveText('→21');
 expect(await bottom()).toBeLessThan(2);
 const visible=await viewport.evaluate(el=>Array.from(el.querySelectorAll('[data-sequence-row]')).filter(row=>{
  const outer=el.getBoundingClientRect(), inner=row.getBoundingClientRect();
  return inner.top>=outer.top-1&&inner.bottom<=outer.bottom+1;
 }).length);
 expect(visible).toBe(15);
 const text=rows.first().locator('.product-name-inline');
 expect(await text.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
 await expect(rows.first().locator('.sheet-name')).toHaveAttribute('title',entries[0].name);
 const d=await dock.boundingBox(), r=await viewport.boundingBox();
 expect(r.y+r.height).toBeLessThan(d.y);
 await page.setViewportSize({width:1440,height:730});
 expect(await viewport.evaluate(el=>el.scrollHeight)).toBeGreaterThan(await viewport.evaluate(el=>el.clientHeight));
 await page.setViewportSize({width:1440,height:900});

 await page.screenshot({path:info.outputPath('desktop-15.png')});
 await page.setViewportSize({width:1440,height:730});
 const shortScanner=await dock.boundingBox();
 await viewport.focus();
 await page.keyboard.press('End');
 await expect.poll(bottom).toBeLessThan(2);
 const sy=await page.evaluate(()=>scrollY);
 await viewport.hover();
 await page.mouse.wheel(0,-113);
 await expect.poll(bottom).toBeGreaterThan(50);
 const anchor=ordinal(14), before=await offset(anchor);
 const readout=await page.locator('#lastScanned').boundingBox();
 await expect(anchor).toBeInViewport();
 await enterScan(scan,entries[0].barcode);
 await expect(number.last()).toHaveText('→22');
 expect(await offset(anchor)).toBeCloseTo(before,0);
 expect(await bottom()).toBeGreaterThan(50);
 expect(await dock.boundingBox()).toEqual(shortScanner);
 expect(await page.locator('#lastScanned').boundingBox()).toEqual(readout);
 expect(await page.evaluate(()=>scrollY)).toBe(sy);
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#22');
 await expect(page.locator('#lastScannedProgress')).toHaveText('22 / 50 EA');
 await expect(page.locator('#lastScanned')).toBeInViewport();
 await expect(page.locator('#activeOrderInfo')).toContainText('44%');
 await expect(page.locator('#activeOrderInfo')).toBeInViewport();
 await expect(dock).toBeInViewport();
 await expect(scan).toBeFocused();
 await expect(rows).toHaveCount(15);
 await anchor.press('Home');
 await expect(number.first()).toHaveText('→8');
 await expect(number.first()).toBeInViewport();
 await expect(page.locator('#lastScanned .last-scanned-ordinal')).toHaveText('#8');
 expect(await viewport.evaluate(el=>el.scrollTop)).toBeLessThan(2);
 await number.first().press('End');
 await expect(number.last()).toBeFocused();
 expect(await bottom()).toBeLessThan(2);
 await page.setViewportSize({width:390,height:844});
 await expect(number).toHaveCount(5);
 await expect(number.first()).toHaveText('18');
 await expect(number.last()).toHaveText('→22');
 await page.screenshot({path:info.outputPath('compact-5.png')});
 await page.setViewportSize({width:1440,height:900});
 await expect(number).toHaveCount(15);
 expect(await bottom()).toBeLessThan(2);
 await page.locator('#activityExpand').click();
 await expect(page.locator('#activityHistory .sheet-row')).toHaveCount(22);
 await page.keyboard.press('Escape');
 await expect(page.locator('#activityExpand')).toBeFocused();
 await page.locator('#beamBack').click();
 await enterScan(page.locator('#beamQuery'),entries[1].returnTracking);
 await expect(scan).toBeEnabled();
 await expect(rows).toHaveCount(0);
 await enterScan(scan,entries[1].barcode);
 await expect(number).toHaveText('→1');
 await expect(scan).toBeFocused();
});
