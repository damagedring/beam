import { expect } from '@playwright/test';
import { test, returnsInspection, loadReturnsFixture, loadCartons, chooseInventoryScope, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.use({isMobile:true,hasTouch:true,viewport:{width:402,height:860}});

async function openInspection(page, workflow){
 if(workflow==='returns'){
  await returnsInspection(page);
  return {field:'#barcode',root:'#beamTerminal',space:'#sheetWorkspace',code:'0012345678901',finish:'#confirmInspection'};
 }
 if(workflow==='blind'){
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();
  return {field:'#physicalScan',root:'#physicalActive',space:'#physicalActive',code:'0012345678901',finish:'#physicalFinish'};
 }
 const outbound=workflow==='outbound';
 await loadCartons(page,outbound?'Outbound':'Inventory');
 if(outbound)await chooseOutboundCarton(page,'OUT-1','BOX-1');
 else await chooseInventoryScope(page,'LOC-1');
 const code=await page.locator('#cartonRows .primary-code').first().textContent();
 return {field:'#cartonScan',root:'#cartonInspection',space:'#cartonWorkspace',code,finish:'#cartonFinish'};
}

async function keyboardMetrics(page, height){
 // Chromium does not open a native iOS keyboard. Exercise the browser resize contract separately.
 await page.evaluate(height=>{
  Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>height??innerHeight});
  visualViewport.dispatchEvent(new Event('resize'));
 },height);
}

for(const workflow of ['returns','blind','outbound','inventory']){
 test('shared mobile inspection density and keyboard '+workflow,async({beam:page},info)=>{
  const scope=await openInspection(page,workflow), root=page.locator(scope.root), field=page.locator(scope.field);
  const scan=root.locator('.scan-folder'), dock=root.locator('.inspection-scan-dock');
  for(let i=0;i<5;i++)await enterScan(field,scope.code);
  await expect(root.locator('.inspection-recent-ledger .sheet-row')).toHaveCount(5);
  const codeRow=scan.locator(':is(.last-scanned-codes,.carton-last-code)');
  expect((await codeRow.boundingBox()).y).toBeLessThan((await scan.locator('.scan-product-identity').boundingBox()).y);
  const rows=root.locator('.inspection-recent-ledger .sheet-row');
  await expect(rows.first().locator('.sheet-time')).toBeVisible();
  await expect.poll(async()=>Math.ceil((await rows.first().boundingBox()).height)).toBeLessThanOrEqual(68);
  await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:info.outputPath('recent.png')});
  await root.getByRole('button',{name:'Results',exact:true}).click();
  const finish=page.locator(scope.finish);
  await expect(finish).toBeInViewport();
  await page.screenshot({path:info.outputPath('results.png')});
  await field.focus();
  await keyboardMetrics(page,438);
  await expect(page.locator(scope.space)).toHaveAttribute('data-scan-keyboard','');
  await expect(field).toBeFocused();
  await expect.poll(async()=>{
   const [card,fixed,header]=await Promise.all([scan.boundingBox(),dock.boundingBox(),page.locator('body>header').boundingBox()]);
   return card.y>=header.y+header.height-2&&card.y+card.height<=fixed.y+2&&fixed.y+fixed.height<=438;
  }).toBe(true);
  await page.screenshot({path:info.outputPath('keyboard.png')});
  await keyboardMetrics(page,null);
  await expect(page.locator(scope.space)).not.toHaveAttribute('data-scan-keyboard','');
  await expect(field).toBeFocused();
 });
}
