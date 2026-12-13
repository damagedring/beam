import {expect} from '@playwright/test';
import {enterScan,returnsInspection,test} from './beam-fixture.mjs';

test('desktop Returns aligns the store and the active progress capsule without rearranging the mobile reading order',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode');
 for(let i=0;i<4;i++)await enterScan(scan,'0012345678901');
 const metric=()=>page.evaluate(()=>{
  const selectors=['#beamWorkName','#returnActiveAsn','.beam-inspect-party','#returnSheetRail','.scan-activity-head','#scanActivitySection','.inspection-glass-head','#beamTerminal .inspection-workbench','#lastScanned','#scanActivityViewport'];
  return Object.fromEntries(selectors.map(selector=>{
   const el=document.querySelector(selector),r=el.getBoundingClientRect(),s=getComputedStyle(el);
   return [selector,{top:r.top,center:r.top+r.height/2,height:r.height,margin:s.margin,padding:s.padding,minHeight:s.minHeight,align:s.alignItems}];
  }));
 });
 for(const [width,height] of [[1440,900],[1728,900],[1201,900],[1440,760],[390,900]]){
  await page.setViewportSize({width,height});
  await scan.blur();
  const positions=await metric();
  const title=positions['#beamWorkName'],capsule=positions['#returnActiveAsn'];
  const console=page.locator('#beamTerminal');
  await expect(console).toHaveCSS('padding-top',width>=1201?'8px':'0px');
  if(width>=1201){
   expect(title.center-capsule.center,JSON.stringify({width,height,title,capsule})).toBeGreaterThanOrEqual(0);
   expect(title.center-capsule.center).toBeLessThanOrEqual(3);
  }else{
   expect(capsule.top).toBeGreaterThan(positions['#lastScanned'].top+positions['#lastScanned'].height);
  }
  if(width===1440&&height===900)await page.screenshot({path:info.outputPath('return-heading-aligned.png')});
 }
});
