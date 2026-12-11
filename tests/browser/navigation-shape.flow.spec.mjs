import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

async function observeNavigation(page,info,name,hasContext=false) {
 const nav=page.locator('#beamWorkNav'),home=nav.locator('#beamHomeBack');
 const work=nav.locator(':is(#beamBack,#cartonBack,#beamWorkStatus):visible');
 const context=nav.locator('#beamContextToggle'),suffix=page.viewportSize().width;
 await expect(work).toBeVisible();
 await expect(context)[hasContext?'toBeVisible':'toBeHidden']();
 for (const theme of ['light','dark']) {
  if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('#theme').click();
  for(const segment of [home,work,...hasContext?[context]:[]]){
   expect((await segment.boundingBox()).height).toBe(44);
   await expect(segment).toHaveCSS('background-color','rgb(25, 25, 25)');
  }
  for(const [left,bridge,right] of [[home,nav.locator('.beam-nav-join'),work],
   ...hasContext?[[work,nav.locator('.beam-context-join'),context]]:[]]){
   await expect(bridge.locator('use')).toHaveAttribute('href','#beam-nav-bridge');
   const [a,b,c]=await Promise.all([left.boundingBox(),bridge.boundingBox(),right.boundingBox()]);
   expect(b.x+b.width/2).toBeCloseTo((a.x+a.width+c.x)/2,0);
   expect(b).toMatchObject({width:34,height:44});
   expect(b.y).toBeCloseTo(a.y,0);
  }
  const bounds=await nav.boundingBox();
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(suffix);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(suffix);
  await nav.screenshot({path:info.outputPath(name+'-'+suffix+'-'+theme+'.png')});
 }
}

for(const width of [320,390,1440]) test('shared Beam navigation shape across workflows at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:900});
 await returnsInspection(page,{singleOrder:true});
 await observeNavigation(page,info,'returns-inspection');
 await page.locator('#beamBack').click();
 await observeNavigation(page,info,'returns-search');
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#returnIntakeMode').click();
 await expect(page.locator('#returnIntakeScan')).toBeVisible();
 await observeNavigation(page,info,'intake',true);
 const context=page.locator('#beamContextToggle'),panel=page.locator('#beamContextPanel');
 await context.click();
 await expect(panel).toBeVisible();
 const rect=await panel.boundingBox();
 expect(rect.x+rect.width).toBeLessThanOrEqual(width);
 if(width<=760)expect(rect.y).toBeGreaterThanOrEqual((await page.locator('body>header').boundingBox()).height);
 await context.press('Escape');
 await expect(panel).toBeHidden();
 await expect(context).toBeFocused();
 await page.locator('#beamBack').click();
 await expect(page.locator('#beamQuery')).toBeVisible();
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('Fic');
 await page.locator('#physicalStoreOptions').getByRole('button',{name:'Fictional store',exact:true}).click();
 await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
 await expect(page.locator('#physicalActive')).toBeVisible();
 await observeNavigation(page,info,'blind-returns');
 await page.locator('#beamHomeBack').click();
 await loadCartons(page,'Outbound');
 await observeNavigation(page,info,'outbound-search');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await observeNavigation(page,info,'outbound-inspection',true);
 await page.locator('#beamHomeBack').click();
 await loadCartons(page,'Inventory');
 await observeNavigation(page,info,'inventory-search');
 await chooseInventoryScope(page,'LOC-1','');
 await observeNavigation(page,info,'inventory-inspection',true);
});
