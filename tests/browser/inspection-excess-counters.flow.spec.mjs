import {expect} from '@playwright/test';
import {enterScan,openScopeReceipt,returnsInspection,test,loadCartons,chooseInventoryScope} from './beam-fixture.mjs';

for(const width of [320,1440])test('Returns separates true excess from covered quantity at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:850});
 if(width===320)await page.locator('#theme').click();
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'),widget=page.locator('#returnPrimaryActions'),count=widget.locator('#returnInspectionCount');
 for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
 await expect(count).toHaveText('3 / 3 EA');
 const neutral=await widget.evaluate(el=>getComputedStyle(el).backgroundColor);
 await enterScan(scan,'0012345678901');
 await expect(count).toHaveText('3 + 초과 1 / 3 EA');
 await expect(widget).toHaveAttribute('data-quantity-excess','');
 await expect(widget).not.toHaveCSS('background-color',neutral);
 await expect(count.locator('.inspection-count-excess')).toHaveCount(0);
 await openScopeReceipt(page);
 const result=page.locator('#returnResultsUnits'),delta=result.locator('.inspection-count-excess');
 await expect(result).toHaveText('3 + 초과 1 / 3 EA');
 await expect(delta).toHaveCSS('color',width===320?'rgb(252, 161, 161)':'rgb(185, 18, 32)');
 const bounds=await result.boundingBox();
 expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('excess-results-'+width+'.png')});
 await page.keyboard.press('Escape');
 await expect(page.locator('#orderInfoPopover')).toBeHidden();
 await page.screenshot({path:info.outputPath('excess-widget-'+width+'.png')});
 await page.locator('#undo').click();
 await expect(count).toHaveText('3 / 3 EA');
 await expect(widget).toHaveCSS('background-color',neutral);
});

test('Inventory applies the same counter treatment within its selected carton',async({beam:page})=>{
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1');
 const scan=page.locator('#cartonScan'),widget=page.locator('#cartonPrimaryActions');
 for(let i=0;i<6;i++)await enterScan(scan,'0001234567890');
 await expect(widget).toHaveAttribute('data-quantity-excess','');
 await expect(page.locator('#cartonInspectionCount')).toHaveText('5 + 초과 1 / 5 EA');
 await openScopeReceipt(page,'inventory');
 await expect(page.locator('#cartonResultsUnits .inspection-count-excess')).toHaveText('+ 초과 1');
});
