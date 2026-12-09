import {expect} from '@playwright/test';
import {chooseInventoryScope,chooseOutboundCarton,enterScan,loadCartons,returnsInspection,test} from './beam-fixture.mjs';

const backdrop=dialog=>dialog.evaluate(element=>getComputedStyle(element,'::backdrop').backdropFilter);
const contrast=(locator,pseudo=null)=>locator.evaluate((element,pseudo)=>{
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=1;
 const context=canvas.getContext('2d');
 const paint=color=>{context.fillStyle=color;context.fillRect(0,0,1,1);};
 const luminance=()=>Array.from(context.getImageData(0,0,1,1).data.slice(0,3),value=>{
  const channel=value/255;
  return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
 }).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
 const layers=[];
 for(let node=element;node;node=node.parentElement)layers.unshift(getComputedStyle(node).backgroundColor);
 paint(document.documentElement.dataset.theme==='dark'?'rgb(23 23 23)':'white');
 for(const layer of layers)paint(layer);
 const background=luminance();
 const style=getComputedStyle(element,pseudo);
 context.globalAlpha=Number(style.opacity);
 paint(style.color);
 const ink=luminance();
 return (Math.max(ink,background)+.05)/(Math.min(ink,background)+.05);
},pseudo);
async function openReference(page){
 await page.locator('#fileMenuButton').click();
 await page.locator('#dataLauncher').click();
 const dialog=page.getByRole('dialog',{name:'기준 데이터'});
 await expect(dialog).toBeVisible();
 return dialog;
}

test('frosted modals retain real backdrop blur, focus and keyboard closing in light and dark',async({beam:page})=>{
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  const menu = page.locator('#fileMenuPanel');
  await page.locator('#fileMenuButton').click();
  const material = await menu.evaluate(el => getComputedStyle(el).backgroundImage);
  await page.locator('#dataLauncher').click();
  const dialog = page.getByRole('dialog',{name:'기준 데이터'});
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('background-image',material);
  await expect(dialog).toHaveCSS('border-top-color','rgba(0, 0, 0, 0)');
  expect(await backdrop(dialog)).toBe('blur(26px)');
  if(theme==='light') expect(await dialog.evaluate(el=>getComputedStyle(el,'::backdrop').backgroundColor)).toBe('rgba(255, 255, 255, 0.32)');
  await expect(dialog.locator('.reference-file-chip').first()).toHaveCSS('box-shadow','none');
  await expect(dialog).toHaveCSS('backdrop-filter',/blur\(/);
  await expect(dialog).not.toHaveCSS('box-shadow',/inset/);
  expect(await dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#fileMenuButton')).toBeFocused();
 }
});

test('at mobile size and reduced transparency, controls remain visible without scene blur',async({beam:page})=>{
 await page.setViewportSize({width:390,height:844});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
 const dialog=await openReference(page);
 expect(await backdrop(dialog)).toBe('none');
 await expect(dialog).toHaveCSS('backdrop-filter','none');
 const box=await dialog.boundingBox();
 expect(box.x).toBeGreaterThanOrEqual(0);
 expect(box.x+box.width).toBeLessThanOrEqual(390);
 await expect(dialog.locator('#dataClose')).toBeVisible();
});

for(const workflow of ['Returns','Outbound','Inventory']) test(workflow+' keeps the workflow background separate from theme-matched scan ledgers',async({beam:page})=>{
 const returns=workflow==='Returns';
 if(returns)await returnsInspection(page);
 else{
  await loadCartons(page,workflow);
  if(workflow==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseInventoryScope(page,'LOC-1');
 }
 const stack=page.locator(returns?'#beamTerminal':'#cartonInspection');
 const consolePane=stack.locator(':scope > .inspection-glass-head'),ledger=stack.locator(':scope > .inspection-workbench');
 const scan=page.locator(returns?'#barcode':'#cartonScan');
 await expect(scan).toBeEnabled();
 if(workflow!=='Inventory')await enterScan(scan,returns?'0012345678901':'0001234567890');
 const accepted=ledger.locator('td[data-cell-state=accepted]').first();
 await expect(stack.locator('.inspection-scan-dock')).toHaveCSS('position','fixed');
 await expect(scan).toHaveCSS('border-radius','999px');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.locator('#fileMenuButton').click();
  const material=await page.locator('#fileMenuPanel').evaluate(el=>getComputedStyle(el).backgroundImage);
  expect(material).toMatch(/^linear-gradient/);
  await page.locator('#settingsClose').click();
  const flatReturns=returns&&theme==='dark';
  const flatInventory=workflow==='Inventory';
  await expect(consolePane).toHaveCSS('background-image',flatReturns||flatInventory?'none':material);
  if(flatInventory){
   await expect(page.locator('#cartonSheet')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
   await expect(page.locator('#cartonSheet')).toHaveCSS('box-shadow','none');
  }
  const glass=ledger.locator(':scope > .inspection-glass-ledger').first();
  await expect(ledger).toHaveCSS('background-image',flatReturns?'none':theme==='light'?/radial-gradient.*rgb\(237, 237, 237\)/:/radial-gradient.*rgb\(36, 36, 36\)/);
  const glassTone=await glass.evaluate(el=>{
   const canvas=el.ownerDocument.createElement('canvas');
   canvas.width=canvas.height=1;
   const context=canvas.getContext('2d');
   context.fillStyle=getComputedStyle(el).backgroundColor;
   context.fillRect(0,0,1,1);
   return [...context.getImageData(0,0,1,1).data];
  });
  expect(glassTone[0]).toBe(glassTone[1]);
  expect(glassTone[1]).toBe(glassTone[2]);
  if(theme==='light')expect(glassTone[0]).toBeGreaterThanOrEqual(245);
  else expect(glassTone[0]).toBeLessThanOrEqual(44);
  if(theme==='light')expect(glassTone).toEqual([250,250,250,255]);
  else expect(glassTone[3]/255).toBeCloseTo(.72,2);
  await expect(glass).toHaveCSS('backdrop-filter','blur(18px)');
  await expect(ledger).toHaveCSS('backdrop-filter','none');
  await expect(ledger).toHaveCSS('color',theme==='dark'?'rgb(245, 245, 245)':'rgb(23, 23, 23)');
  await expect(ledger.locator('th').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const results=ledger.locator('.inspection-results-card');
  await expect(glass).toBeVisible();
  await expect(results).toBeVisible();
  const [headBox,recentBox,resultsBox]=await Promise.all([consolePane.boundingBox(),glass.boundingBox(),results.boundingBox()]);
  expect(recentBox.y).toBeGreaterThanOrEqual(headBox.y+headBox.height);
  expect(resultsBox.x).toBeGreaterThanOrEqual(recentBox.x+recentBox.width);
  await expect(scan).toHaveCSS('background-image','none');
  expect(await contrast(scan)).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(scan,'::placeholder')).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(glass)).toBeGreaterThanOrEqual(4.5);
  if(workflow!=='Inventory')expect(await contrast(accepted)).toBeGreaterThanOrEqual(4.5);
 }
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
 await expect(consolePane).toHaveCSS('background-image','none');
 await expect(ledger).toHaveCSS('background-image','none');
 expect(await contrast(scan)).toBeGreaterThanOrEqual(4.5);
 const submit=page.locator(returns?'#scanbutton':'#cartonAdd');
 if(workflow!=='Inventory'){
  await scan.press('Tab');
  await expect(submit).toBeFocused();
  await expect(submit).toHaveCSS('outline-style',/^(solid|auto)$/);
  expect(await submit.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(1);
 }
 await page.emulateMedia({forcedColors:'active'});
 if(workflow!=='Inventory'){
  await expect(submit).toHaveCSS('outline-style',/^(solid|auto)$/);
  expect(await submit.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(1);
  expect(await contrast(scan)).toBeGreaterThanOrEqual(4.5);
 }
});

test('Inventory uses the common progress track and ledger at desktop and touch widths', async ({ beam: page }) => {
 const shared='#cartonInspection .inspection-workbench';
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 const meter=page.locator('#cartonInspection .beam-coverage #cartonMeter');
 await expect(meter).toHaveAttribute('value','1');
 await expect(meter).toHaveAttribute('max','3');
 await expect(page.locator('#cartonScopeCapsule .sheet-progress-percent')).toHaveText('33%');
 await expect(page.locator('#cartonScopeCapsule')).toHaveCSS('background-image',/linear-gradient/);
 await expect(page.locator(shared+' th').first()).toHaveCSS('position','sticky');
 await expect(page.locator(shared+' .carton-history')).toHaveCSS('border-top-width','0px');
 await expect(page.locator(shared+' .carton-comparison')).toHaveCSS('border-left-width','0px');
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator(shared+' .carton-comparison')).toHaveCSS('border-left-width','0px');
 await expect(page.locator(shared+' .carton-comparison')).toHaveCSS('border-top-width','0px');
 await page.locator('#theme').click();
 await expect(page.locator(shared+' th').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 const scan=page.locator('#cartonScan');
 for(let i=0;i<3;i++)await enterScan(scan,'0001234567890');
 await expect(meter).toHaveAttribute('data-phase','excess');
 await expect(page.locator('#cartonCoverageDetails')).toContainText('1개 초과');
});
