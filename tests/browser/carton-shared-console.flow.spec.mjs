import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, test } from './beam-fixture.mjs';

for (const mode of ['Inventory', 'Outbound']) {
 for (const width of [390, 1440]) {
  test(mode + ' shares the live inspection console at ' + width, async ({beam:page}, info) => {
   await page.setViewportSize({width,height:840});
   await loadCartons(page,mode);
   if(mode==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');
   else await chooseOutboundCarton(page,'OUT-1','BOX-1');
   const title=page.locator('#cartonInspectionTitle'),readout=page.locator('#cartonLastItem');
   const panel=page.locator('#cartonInspection .inspection-recent-panel');
   const history=panel.locator('#cartonHistory'),fold=panel.locator('#cartonHistoryPanel>summary');
   const scope=panel.locator('#cartonScopeCapsule');
   await expect(title).toBeVisible();
   await expect(readout).toHaveAttribute('data-scan-empty','');
   await expect(panel).toBeVisible();
   await expect(scope).toBeVisible();
   await expect(scope).toContainText('BOX-1');
   const lng=await Promise.all([title.boundingBox(),readout.boundingBox(),panel.boundingBox()]);
   if(width>1200){
    expect(lng[2].x).toBeGreaterThan(lng[1].x+lng[1].width);
   }else{
    expect(lng[2].y).toBeGreaterThanOrEqual(lng[1].y+lng[1].height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
   }
   await enterScan(page.locator('#cartonScan'),'0001234567890');
   await expect(history.locator('[data-sequence-row]')).toHaveCount(1);
   await expect(panel.locator('.inspection-scan-ordinal')).toHaveCount(1);
   await expect(history.locator('.product-name-inline')).toBeVisible();
   const actions=panel.locator('#cartonPrimaryActions');
   const [activity,dock]=await Promise.all([history.boundingBox(),actions.boundingBox()]);
   expect(dock.y).toBeGreaterThanOrEqual(activity.y+activity.height-1);
   await expect(actions.locator('#cartonInspectionCount')).toHaveText('1 / 3 EA');
   await expect(scope.locator('#outboundScopeInfo')).toHaveText('');
   await expect(actions.locator('#outboundScopeInfo')).toHaveCount(0);
   for(const id of ['#outboundScopeInfo','#cartonReport','#cartonFinish',mode==='Inventory'?'#cartonPasteScans':'#cartonLabelTrigger']){
    const button=(id==='#outboundScopeInfo'?scope:actions).locator(id);
    await expect(button).toBeInViewport();
    expect(await button.evaluate(node=>{
     const r=node.getBoundingClientRect();
     return r.width>=44&&r.height>=44&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),id).toBe(true);
   }
   expect(await actions.locator('.carton-sheet-tools button').evaluateAll(nodes=>nodes.map(node=>node.id)))
    .toEqual(['cartonPasteScans','cartonLabelTrigger','cartonReport','inventoryReinspect','cartonFinish']);
   await page.screenshot({path:info.outputPath('shared-console.png')});
   await fold.click();
   await expect(history).toBeHidden();
   await expect(scope).toBeVisible();
   await fold.press('Enter');
   await expect(history).toBeVisible();
   await expect(page.locator('#cartonResultsReceipt')).toBeHidden();
   await scope.locator('button#outboundScopeInfo').press('Enter');
   await expect(page.locator('#cartonResultsReceipt')).toBeVisible();
   await expect(page.locator('#outboundScopeTitle')).toHaveText('BOX-1');
   if(mode==='Outbound')await expect(page.locator('#cartonScanCase')).toBeVisible();
  });
 }
}
