import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

async function checkSelection(current) {
 await expect(current.locator('.inspection-ordinal-marker')).toBeVisible();
 await expect.poll(()=>current.evaluate(button=>{
  const arrow=button.firstElementChild.getBoundingClientRect(),number=button.lastElementChild.getBoundingClientRect();
  const row=document.getElementById(button.getAttribute('aria-controls')).getBoundingClientRect();
  const box=button.getBoundingClientRect();
  return number.left-arrow.right>=4&&number.right<=row.left&&Math.abs(row.top+row.height/2-box.top-box.height/2)<2;
 })).toBe(true);
}

for (const width of [390,1440]) {
 test('Returns ledger has a flat header and spaced selection marker at '+width,async({beam:page},info)=>{
  await page.setViewportSize({width,height:900});
  await returnsInspection(page,{singleOrder:true});
  for(let i=0;i<18;i++)await enterScan(page.locator('#barcode'),'0012345678901');
  const current=page.locator('#returnScanSequence [aria-current=true]');
  await expect(current).toHaveText('18');
  const heading=page.locator('#scanActivitySection .scan-activity-head');
  for(const theme of ['light','dark']){
   if(theme==='dark')await page.locator('#theme').click();
   await expect(heading).toHaveCSS('border-bottom-width','0px');
   await checkSelection(current);
   await page.screenshot({path:info.outputPath(theme+'.png')});
  }
 });
}

for(const mode of ['Inventory','Outbound']){
 test(mode+' keeps 18 desktop rows, newest in view, then adapts to five on mobile',async({beam:page},info)=>{
  await page.setViewportSize({width:1440,height:900});
  await loadCartons(page,mode);
  if(mode==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');
  else await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const input=page.locator('#cartonScan'),rail=page.locator('#cartonScanSequence');
  const current=rail.locator('[aria-current=true]'),history=page.locator('#cartonHistory');
  for(let i=0;i<24;i++)await enterScan(input,'0001234567890');
  const rows=history.locator('[data-sequence-row]');
  await expect(rows).toHaveCount(18);
  await expect(page.locator('#cartonHistoryPanel summary')).toHaveAccessibleName('최근 입력 18건');
  await expect(current).toHaveText('24');
  await expect.poll(()=>rows.last().evaluate(row=>{
   const a=row.getBoundingClientRect(),b=row.closest('#cartonHistory').getBoundingClientRect();
   return a.top>=b.top-1 && a.bottom<=b.bottom+1;
  })).toBe(true);
  await checkSelection(current);
  await page.screenshot({path:info.outputPath('desktop.png')});
  const dock=await page.locator('#cartonPrimaryActions').boundingBox(), ledger=await history.boundingBox();
  if(dock&&ledger)expect(ledger.y+ledger.height).toBeLessThanOrEqual(dock.y);
  await current.press('Home');
  await expect(current).toHaveText('7');
  await expect(page.locator('#cartonLastItem .last-scanned-label')).toHaveText('Last Scanned#7');
  await current.press('End');
  await expect(current).toHaveText('24');
  await page.setViewportSize({width:390,height:844});
  await expect(rows).toHaveCount(5);
  await expect(current).toHaveText('24');
  await checkSelection(current);
  await page.screenshot({path:info.outputPath('mobile.png')});
 });
}
