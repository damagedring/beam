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
 await expect(numbers).toHaveText(['12','13','14','15','→16']);
 await expect(list.locator('thead th')).toHaveCount(4);
 await expect(list.locator('thead th').first()).toHaveText('제품명');
 await expect(list.locator('.sheet-name .inspection-scan-ordinal')).toHaveCount(5);
 await expect(rail).toBeVisible();
 await expect(heading).toHaveText('Last Scanned#16');
 const final=list.locator('tr.sheet-row').last();
 await expect(final.locator('[data-cell-state=unknown]')).toBeVisible();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});
  await expect(page.locator('#scanActivityTitle')).toBeVisible();
  await expect(list.locator('td.sheet-time time')).toHaveCount(5);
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
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0001-7001');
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
