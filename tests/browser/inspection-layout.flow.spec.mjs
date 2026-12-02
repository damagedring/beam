import { expect } from '@playwright/test';
import { test, returnsInspection, enterScan, loadCartons, chooseOutboundCarton } from './beam-fixture.mjs';

for(const workflow of ['Returns','Outbound']){
 test(workflow+' keeps one inspection layout in both themes and fits the camera inside the phone field',async({beam:page})=>{
  await page.setViewportSize({width:1440,height:1096});
  const returns=workflow==='Returns';
  if(returns)await returnsInspection(page);
  else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  const field=page.locator(returns?'#barcode':'#cartonScan');
  await enterScan(field,returns?'0012345678901':'0001234567890');
  const count=page.locator(returns?'#asnCoverageQuantity':'#cartonHeaderCount');
  const last=page.locator(returns?'#lastScanned':'#cartonLastItem');
  const ledger=page.locator(returns?'#beamTerminal .inspection-workbench':'#cartonInspection .inspection-workbench');
  const tools=page.locator(returns?'#currentAsnActions':'.carton-sheet-tools');
  let desktop;
  for(const theme of ['light','dark']){
   if(theme==='dark')await page.locator('#theme').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(count).toBeVisible();
   await expect(last).toBeVisible();
   await expect(ledger).toBeVisible();
   const [fieldBox,lastBox,ledgerBox,toolBox,countBox]=await Promise.all([field,last,ledger,tools,count].map(x=>x.boundingBox()));
   expect(fieldBox.x+fieldBox.width).toBeLessThan(lastBox.x);
   expect(toolBox.y).toBeLessThan(fieldBox.y);
   expect(ledgerBox.y).toBeGreaterThan(lastBox.y);
   expect(countBox.x+countBox.width/2).toBeCloseTo(720,0);
   if(returns){
    const sheet=page.locator('#orderTabs .return-active-sheet');
    await expect(sheet.locator('[aria-current=true]')).toBeVisible();
    await expect(sheet.locator('#returnSheetTools :is(#asnCoverage,#activeOrderInfo,#receiptBarcode)')).toHaveCount(3);
    const [tab,buttons]=await Promise.all([sheet.boundingBox(),sheet.locator('#returnSheetTools').boundingBox()]);
    expect(buttons.x+buttons.width).toBeLessThanOrEqual(tab.x+tab.width+.5);
    await expect(page.locator('#overviewTrackingLabel')).toHaveText('Tracking no.');
    await expect(page.locator('#overviewTracking')).toBeVisible();
    await expect(page.locator('#orderCoverageTitle')).toHaveClass('beam-sr');
    await expect(page.locator('#reset')).toBeEnabled();
    const resetColor=await page.locator('#reset').evaluate(node=>{
     const ctx=document.createElement('canvas').getContext('2d');ctx.fillStyle=getComputedStyle(node).color;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data);
    });
    expect(resetColor[0]).toBeGreaterThan(resetColor[1]+30);
   }
   if(desktop)expect(fieldBox).toEqual(desktop);else desktop=fieldBox;
   if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-'+workflow+'-'+theme+'.png',fullPage:true});
  }
  await page.setViewportSize({width:390,height:844});
  const camera=page.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(camera).toBeVisible();
  await expect(camera).toHaveCSS('background-image','none');
  await expect(camera).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const [f,c]=await Promise.all([field,camera].map(x=>x.boundingBox()));
  expect(c.width).toBe(44);expect(c.height).toBe(44);
  expect(c.x).toBeGreaterThan(f.x);expect(c.x+c.width).toBeCloseTo(f.x+f.width,0);
  expect(c.y).toBeCloseTo(f.y,0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  if(process.env.BEAM_LAYOUT_CAPTURE)await page.screenshot({path:process.env.BEAM_LAYOUT_CAPTURE+'-'+workflow+'-phone.png',fullPage:true});
 });
}
