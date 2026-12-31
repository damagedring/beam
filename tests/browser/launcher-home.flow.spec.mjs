import {expect} from '@playwright/test';
import {chooseOutboundCarton,enterScan,goBeamHome,loadCartons,returnsInspection,test} from './beam-fixture.mjs';

test('home uses one inline launcher and opens the same recent Returns inspection',async({beam:page},info)=>{
 const launch=page.locator('#beamCommand'),recent=page.locator('#beamHomeRecent');
 await expect(launch).toBeVisible();
 await expect(launch).not.toHaveAttribute('data-dock','');
 await expect(page.locator('#beamCommandValue')).toBeEnabled();
 await expect(recent.getByText('아직 최근 작업이 없어요.')).toBeVisible();
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 await goBeamHome(page);
 const row=recent.getByRole('button',{name:/Fictional store.*1 EA/});
 await expect(row).toBeVisible();
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:info.outputPath('beam-home-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:info.outputPath('beam-home-mobile.png')});
 await row.click();
 await expect(launch).toBeHidden();
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 await expect(page.locator('#barcode')).toBeEnabled();
});

test('recent outbound row opens the same carton with its scan retained',async({beam:page})=>{
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await goBeamHome(page);
 await page.locator('#beamHomeRecent').getByRole('button',{name:/BOX-1/}).click();
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
 await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
});

test('home wordmark and launcher labels use the shared spacing and explicit type weights',async({beam:page})=>{
 const wordmark=page.locator('#beamHomeTitle'), current=page.locator('#beamCommandSelection strong');
 await expect(wordmark).toHaveCSS('gap','11.52px');
 await expect(current).toHaveCSS('font-weight','650');
 await expect(current).toHaveCSS('font-family',/^Geist,/);
 await expect(page.locator('#beamCommandSelection small')).toHaveCSS('font-family',/^Pretendard,/);
 await page.locator('#beamCommandChoose').click();
 const choices=page.locator('#beamCommandChoices [data-command-mode] strong');
 for(const choice of await choices.all())await expect(choice).toHaveCSS('font-weight','650');
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});
 await expect(wordmark).toBeVisible();
 await expect(current).toBeHidden(); // Korean mobile intentionally shows the short Korean label.
 await expect(page.locator('#beamCommandSelection small')).toBeVisible();
});

test('launcher opens before recent history renders and closes back to the same scanner',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 for(let opening=0;opening<2;opening++){
  const initial=await page.evaluate(reopen=>{
   if(reopen)document.getElementById('beamCommand').close();
   document.querySelector('#scanform [data-launch-anchor]').click();
   const search=document.getElementById('beamCommandValue'),recent=document.getElementById('beamHomeRecentList');
   return {focus:document.activeElement===search,searchEnabled:!search.disabled,
    newWork:!!document.getElementById('beamCommandNewTask').getClientRects().length,
    pending:recent.getAttribute('aria-busy'),empty:!document.getElementById('beamHomeRecentEmpty').hidden};
  },opening>0);
  expect(initial).toEqual({focus:true,searchEnabled:true,newWork:true,pending:'true',empty:false});
  await expect(page.locator('#beamHomeRecentList').getByRole('button',{name:/Fictional store.*1 EA/})).toBeVisible();
  await expect(page.locator('#beamHomeRecentList')).toHaveAttribute('aria-busy','false');
 }
 await page.keyboard.press('Escape');
 await expect(page.locator('#barcode')).toBeFocused();
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
});

test('capsule spacing separates contents, insets and siblings across desktop and phones',async({beam:page},info)=>{
 const root=page.locator('#beamCommand'), bar=root.locator('.beam-command-bar');
 const choose=page.locator('#beamCommandChoose'), input=root.locator('.beam-command-input');
 const newTask=page.locator('#beamCommandNewTask');
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:width===1440?900:844});
  await expect(bar).toHaveCSS('column-gap','8px');
  await expect(bar).toHaveCSS('padding-block-start','8px');
  await expect(choose).toHaveCSS('column-gap','6px');
  await expect(choose).toHaveCSS('padding-inline-start',width===1440?'12px':'8px');
  await expect(choose).toHaveCSS('padding-inline-end','8px');
  await expect(choose.locator('svg')).toHaveCSS('width','16px');
  const go=page.locator('#beamCommandGo');
  await expect(go).toBeDisabled();
  await expect(go).toHaveCSS('width','44px');
  await expect(go.locator('svg')).toHaveCSS('width','18px');
  if(width===1440){
   await expect(newTask).toHaveCSS('column-gap','8px');
   await expect(newTask).toHaveCSS('padding-inline-start','18px');
   await expect(newTask).toHaveCSS('padding-inline-end','18px');
   const idle=await newTask.boundingBox();
   await newTask.hover();
   expect(await newTask.boundingBox()).toEqual(idle);
   await page.mouse.move(0,0);
  }
  await expect(input).toHaveCSS('padding-inline-end','4px');
  const [outer,...items]=await Promise.all([bar,choose,input].map(e=>e.boundingBox()));
  for(const item of items){
   expect(item.height).toBeGreaterThanOrEqual(44);
   expect(item.x).toBeGreaterThanOrEqual(outer.x+7);
   expect(item.x+item.width).toBeLessThanOrEqual(outer.x+outer.width-7);
  }
  expect(items[0].x+items[0].width).toBeLessThanOrEqual(items[1].x-7);
  const detached=await newTask.boundingBox();
  expect(detached.y).toBeGreaterThan(outer.y+outer.height);
  expect(detached.height).toBeGreaterThanOrEqual(44);
  if(width!==320)await page.screenshot({path:info.outputPath('capsule-home-'+width+'.png')});
 }
 await page.setViewportSize({width:390,height:844});
 await returnsInspection(page,{singleOrder:true});
 await expect(page.locator('#returnActiveAsn')).toHaveCSS('column-gap','6px');
 await expect(page.locator('#scanform')).toHaveCSS('column-gap','6px');
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
});

test('touch New work uses a separate labeled floating action with accessible focus',async({beam:page},info)=>{
 const button=page.getByRole('button',{name:'새 작업',exact:true});
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  await expect(button.locator('span')).toBeVisible();
  const svg=button.locator('svg');
  await expect(svg).toBeVisible();
  const [hit,icon]=await Promise.all([button.boundingBox(),svg.boundingBox()]);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  expect(hit.width).toBeGreaterThan(44);
  expect(icon.y+icon.height/2).toBeCloseTo(hit.y+hit.height/2,0);
  expect(hit.x+hit.width).toBeLessThanOrEqual(width);
  await expect(button).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 }
 await button.click();
 await expect(page.locator('#returnAddDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.mouse.move(0,0);
 await button.focus();
 await page.keyboard.press('Enter');
 await expect(page.locator('#returnAddDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(button).toBeFocused();
 await page.screenshot({path:info.outputPath('mobile-new-work-return.png')});
 await page.setViewportSize({width:1440,height:900});
 await expect(button.locator('span')).toBeVisible();
});
