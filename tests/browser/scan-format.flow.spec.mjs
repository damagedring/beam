import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const warning='data-scan-format-warning';
test('Returns feedback does not prevent inspecting an off-plan item',async({beam:page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.setViewportSize({width:390,height:844});
 await returnsInspection(page,{singleOrder:true});
 const field=page.locator('#barcode');
 const normal=await field.evaluate((node,attribute)=>{
  const nativeAnimate=node.animate;
  window.beamScanFormatAnimations=[];
  node.animate=function(...args){
   const animation=nativeAnimate.apply(this,args);
   const frames=animation.effect.getKeyframes().map(frame=>frame.transform);
   if(frames.some(transform=>transform?.includes('translateX'))){
    // The effect lasts 280 ms. Sample the real animation and styles at its
    // start, rather than polling after several cross-process assertions.
    const style=getComputedStyle(this);
    window.beamScanFormatAnimations.push({warning:this.hasAttribute(attribute),
     fill:style.backgroundColor,outline:style.outlineColor,frames,duration:animation.effect.getTiming().duration});
   }
   return animation;
  };
  return getComputedStyle(node).backgroundColor;
 },warning);
 await enterScan(field,'###');
 const effects=await page.evaluate(()=>window.beamScanFormatAnimations);
 expect(effects).toHaveLength(1);
 expect(effects[0]).toMatchObject({warning:true,fill:'rgb(185, 18, 32)',duration:280,
  frames:['translateX(0px)','translateX(-5px)','translateX(5px)','translateX(-3px)','translateX(3px)','translateX(-1px)','translateX(0px)']});
 expect(effects[0].outline).not.toBe('rgb(230, 25, 35)');
 await expect(page.locator('#feedback')).toContainText('###');
 await expect(field).not.toHaveAttribute(warning,'');
 await expect(field).toHaveCSS('background-color',normal);
 await enterScan(field,'OUTSIDE-42');
 await expect(page.locator('#feedback')).toContainText('OUTSIDE-42');
 await expect(field).not.toHaveAttribute(warning,'');
 await expect(field).toBeFocused();
});

for(const workflow of ['Outbound','Inventory']){
 test(workflow+' keeps valid off-plan input and restores the field after an invalid format',async({beam:page})=>{
  await loadCartons(page,workflow);
  if(workflow==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');else await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
  const field=page.locator('#cartonScan');
  const normal=await field.evaluate(node=>getComputedStyle(node).backgroundColor);
  await enterScan(field,'A'.repeat(201));
  await expect(field).toHaveAttribute(warning,'');
  await expect(field).toHaveCSS('background-color','rgb(185, 18, 32)');
  await expect(field).not.toHaveCSS('outline-color','rgb(230, 25, 35)');
  expect(await field.evaluate(node=>node.getAnimations().some(anim=>anim.effect.getKeyframes().some(frame=>frame.transform?.includes('translateX'))))).toBe(false);
  await expect(field).not.toHaveAttribute(warning,'');
  await expect(field).toHaveCSS('background-color',normal);
  await enterScan(field,'OUTSIDE-42');
  await expect(page.locator('#cartonLast')).toContainText('OUTSIDE-42');
  await expect(field).not.toHaveAttribute(warning,'');
  if(workflow==='Outbound'){
   await enterScan(field,'[');
   await expect(field).not.toHaveAttribute(warning,'');
   await enterScan(field,']');
   await expect(field).not.toHaveAttribute(warning,'');
  }
 });
}
