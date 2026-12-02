import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const red='rgb(185, 18, 32)';
for(const workflow of ['Returns','Outbound'])test(workflow+' marks only the recent input rows that exceeded quantity',async({beam:page})=>{
 const returns=workflow==='Returns';
 await page.setViewportSize({width:1152,height:860});
 if(returns)await returnsInspection(page,{singleOrder:true});
 else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
 const scan=page.locator(returns?'#barcode':'#cartonScan'),code=returns?'0012345678901':'0001234567890';
 const ledger=page.locator(returns?'#scanActivitySection':'#cartonHistory');
 const marker=page.locator(returns?'#returnProgressMarkers button':'#cartonProgressMarkers button');
 const detail=page.locator(returns?'#returnProgressNote':'#cartonProgressNote');
 const normal=ledger.locator('tr:has([data-cell-state=accepted])'),excess=ledger.locator('tr:has([data-cell-state=excess])');
 for(let i=0;i<3;i++)await enterScan(scan,code);
 await expect(normal).toHaveCount(3);
 await expect(excess).toHaveCount(0);
 await enterScan(scan,code);
 await expect(excess).toHaveCount(1);
 await enterScan(scan,'OUTSIDE-42');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await expect(excess).toHaveCount(1);
  await expect(marker.locator('svg')).toHaveCSS('color',red);
  await expect(marker.locator('svg')).toHaveCSS('width','22px');
  await expect(marker.locator('svg')).toHaveCSS('height','22px');
  expect(await excess.locator('td').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).backgroundColor))).toEqual(Array(5).fill(red));
  await expect(excess.locator('td.sheet-status')).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(normal.first().locator('td').first()).not.toHaveCSS('background-color',red);
  await expect(ledger.locator('[data-cell-state=unknown]')).not.toHaveCSS('background-color',red);
 }
 await marker.focus();
 await expect(detail).toContainText('초과 +1 EA');
 await marker.press('Escape');
 await expect(detail).toBeHidden();
 for(let i=0;i<2;i++)await page.locator(returns?'#undo':'#cartonUndo').click();
 await expect(excess).toHaveCount(0);
 await expect(normal).toHaveCount(3);
});
