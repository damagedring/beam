import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, enterScan, test } from './beam-fixture.mjs';

test('Returns leaves width for the Location code without side navigation',async({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0001-7001');
 await expect(page.locator('#orderTabs [aria-current=true]')).toBeVisible();
 await expect(page.locator('#overviewStatus .overview-arrow')).toHaveCount(0);
 await enterScan(page.locator('#barcode'),'CLB00602');
 await page.locator('#availabilityToggle').click();
 const rack=page.locator('#overviewPutaway .picking-zone-single'),folder=page.locator('#lastScanned');
 await expect(rack).toBeVisible();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
 for(const width of [1440,1280,1201,1100,390]){
  await page.setViewportSize({width,height:900});
  const [a,b]=await Promise.all([folder.boundingBox(),rack.boundingBox()]);
  expect(await rack.locator('strong').evaluate(node=>{
   const range=document.createRange();range.selectNodeContents(node);return range.getClientRects().length;
  })).toBe(1);
  if(width>760){
   expect(b.width).toBeGreaterThanOrEqual(112);
   expect(b.x).toBeGreaterThanOrEqual(a.x+a.width);
  }else expect(b.width).toBeCloseTo(b.height,0);
  expect(b.x+b.width).toBeLessThanOrEqual(width);
  if(width>760){
   const result=page.locator('#beamTerminal .inspection-results-card');
   await expect(result).toBeHidden();
   await openScopeReceipt(page);
   expect(await rack.boundingBox()).toEqual(b);
   expect(await result.locator('.inspection-results-scroll').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
   await closeScopeReceipt(page);
  }
  await page.screenshot({path:info.outputPath('returns-location-'+width+'.png')});
 }
 await page.locator('#availabilityToggle').click();
 await expect(rack).toBeHidden();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
});
