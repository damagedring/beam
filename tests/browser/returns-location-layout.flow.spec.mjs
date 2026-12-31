import { expect } from '@playwright/test';
import { goBeamHome, chooseInventoryScope, openCartons, openScopeReceipt, closeScopeReceipt, enterScan, test } from './beam-fixture.mjs';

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
 const guide=page.locator('#overviewPutaway');
 const rack=guide.locator('.picking-zone-single'),folder=page.locator('#lastScanned');
 await expect(rack).toBeVisible();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
 const lightWidths=[1440,1280,1201,1100,761,760,700,641,640,390];
 for(const theme of ['light','dark']){
  if(theme==='dark') await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  for(const width of theme==='light'?lightWidths:[761,760,390]){
   await test.step(`${theme} at ${width}px`,async()=>{
    await page.setViewportSize({width,height:900});
    const [card,tile,aside]=await Promise.all([folder.boundingBox(),rack.boundingBox(),guide.boundingBox()]);
    expect(await rack.locator('strong').evaluate(node=>{
     const range=document.createRange();range.selectNodeContents(node);return range.getClientRects().length;
    })).toBe(1);
    if(width>760){
     expect(tile.width).toBeGreaterThanOrEqual(112);
     expect(tile.x).toBeGreaterThanOrEqual(card.x+card.width);
     const paintedShoulder=await folder.evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
     const band=await folder.locator('#lastScannedProgressGroup').boundingBox();
     expect(tile.y).toBeCloseTo(card.y+paintedShoulder,1);
     expect(tile.y+tile.height).toBeCloseTo(band.y+band.height,1);
    }else {
     expect(tile.y,'Location tile should be below Last Scanned').toBeGreaterThanOrEqual(card.y+card.height);
     expect(aside.x,'Location aside should start at the Last Scanned edge').toBeCloseTo(card.x,1);
     expect(aside.width,'Location aside should fill the Last Scanned track').toBeCloseTo(card.width,1);
     expect(tile.width).toBeGreaterThan(tile.height*2);
    }
    expect(tile.x+tile.width).toBeLessThanOrEqual(width);
    if(width>760){
     const result=page.locator('#beamTerminal .inspection-results-card');
     await expect(result).toBeHidden();
     await openScopeReceipt(page);
     expect(await rack.boundingBox()).toEqual(tile);
     expect(await result.locator('.inspection-results-scroll').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
     await closeScopeReceipt(page);
    }
    await page.screenshot({path:info.outputPath(`returns-location-${theme}-${width}.png`)});
   });
  }
 }
 await page.locator('#availabilityToggle').click();
 await expect(rack).toBeHidden();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
});

test('Inventory Location display is the same readout and is not the inspection scope',async({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await goBeamHome(page);
 await openCartons(page,'Inventory');
 const code='27 105 C';
 await chooseInventoryScope(page,code,'');
 const dock=page.locator('#cartonScan'),toggle=page.locator('#availabilityToggle');
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await enterScan(dock,'CLB00602');
 const results=page.locator('#cartonResultsUnits'), before=await results.textContent();
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-checked','true');
 const locationGuide=page.locator('#cartonLastLocation');
 await expect(locationGuide).toBeVisible();
 await expect(locationGuide.locator('.picking-zone-single .picking-loc')).toHaveText('27 105 C');
 await expect(locationGuide.locator('.picking-zone-single')).toHaveCSS('background-color','rgb(21, 21, 21)');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  const [card,guide]=await Promise.all([page.locator('#cartonLastItem').boundingBox(),locationGuide.boundingBox()]);
  expect(guide.x+guide.width).toBeLessThanOrEqual(width);
  if(width>760)expect(guide.x).toBeGreaterThanOrEqual(card.x+card.width);
  else expect(guide.y).toBeGreaterThanOrEqual(card.y+card.height);
  await page.mouse.move(2,400);
  await page.screenshot({path:info.outputPath('inventory-location-'+width+'.png')});
 }
 await toggle.click();
 await expect(locationGuide).toBeHidden();
 await expect(results).toHaveText(before);
 await enterScan(dock,'CLB00602');
 await expect(results).toHaveText('2 / 46 EA');
 await expect(page.locator('#cartonInspectionTitle')).toHaveText(code);
 await expect(page.locator('#cartonScanSequence .inspection-scan-ordinal')).toHaveText(['1','2']);
});
