import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

for (const type of ['ASN','Outbound']) {
 test(type+' shows the existing filtered Results receipt inside the scope popup',async({beam:page},info)=>{
  const returns=type==='ASN';
  if(returns)await returnsInspection(page);
  else {await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  const trigger=page.locator(returns?'#activeOrderInfo':'#outboundScopeInfo');
  const pane=page.locator(returns?'#orderInfoPopover':'#outboundScopePopover');
  const field=page.locator(returns?'#barcode':'#cartonScan');
  const receipt=pane.locator('.scope-receipt-slot .inspection-results-card');
  const filter=receipt.locator('select');
  const results=receipt.locator('tbody');
  const backdrop=()=>pane.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter);
  await expect(receipt).toBeHidden();
  await expect(page.locator((returns?'#beamTerminal':'#cartonInspection')+' .inspection-ledger-deck>.inspection-results-card')).toHaveCount(0);
  await enterScan(field,returns?'0012345678901':'0001234567890');
  if(returns){await page.locator('#returnInspectionCount').hover();await expect(pane).toBeHidden();}
  if(returns)await expect(page.locator('.return-scope-progress').locator(trigger)).toHaveCount(1);
  await trigger.hover();
  await expect(receipt).toBeVisible();
  await expect(receipt).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(receipt).toHaveCSS('border-radius','0px');
  await expect(receipt).toHaveCSS('box-shadow','none');
  await expect(receipt.locator('summary')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(pane).toHaveAttribute('data-preview','true');
  const centered=async()=>{
   const box=await pane.boundingBox(),view=page.viewportSize();
   expect(Math.abs(box.x+box.width/2-view.width/2)).toBeLessThan(2);
   expect(Math.abs(box.y+box.height/2-view.height/2)).toBeLessThan(2);
  };
  await centered();
  await expect(pane).toHaveAttribute('inert','');
  await expect.poll(backdrop).toBe('blur(8px) saturate(0.72)');
  await expect(results.locator('tr').first()).toBeVisible();
  await trigger.click();
  await expect(pane).toHaveAttribute('data-preview','false');
  await expect(pane).not.toHaveAttribute('inert','');
  if(returns)await expect(receipt.locator('#confirmInspection,#asnShare')).toHaveCount(0);
  else await expect(receipt.locator('#cartonFinish,#cartonReport')).toHaveCount(0);
  const initial=await results.locator(returns?'tr':'tr[data-state]').count();
  await filter.selectOption('ok');
  expect(await results.locator(returns?'tr':'tr[data-state]').count()).toBeLessThan(initial);
  await filter.selectOption('all');
  await expect(results.locator(returns?'tr':'tr[data-state]')).toHaveCount(initial);
  await page.screenshot({path:info.outputPath('receipt-desktop.png')});
  await page.keyboard.press('Escape');
  await expect(pane).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.setViewportSize({width:390,height:844});
  await trigger.press('Enter');
  await expect(receipt).toBeVisible();
  await centered();
  if(returns)await expect(receipt.locator('#confirmInspection,#asnShare')).toHaveCount(0);
  else await expect(receipt.locator('#cartonFinish,#cartonReport')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('receipt-phone.png')});
 });
}
for(const width of [390,1440]){
 test(`Inventory opens the only Results from the progress capsule in Recent Input at ${width}`,async({beam:page})=>{
  await page.setViewportSize({width,height:900});
  await loadCartons(page,'Inventory');await chooseInventoryScope(page,'LOC-1');
  const capsule=page.locator('#inventoryRecentScope #cartonScopeCapsule');
  const pane=page.locator('#outboundScopePopover'),result=page.locator('#cartonResultsReceipt');
  await expect(capsule).toBeVisible();
  const fold=page.locator('#cartonHistoryPanel>summary');
  const [toggle,pill]=await Promise.all([fold.boundingBox(),capsule.boundingBox()]);
  expect(toggle.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(toggle.y+toggle.height/2-pill.y-pill.height/2)).toBeLessThanOrEqual(5);
  expect(pill.x+pill.width).toBeLessThanOrEqual(toggle.x+1);
  await fold.click();await expect(page.locator('#cartonHistory')).toBeHidden();
  await fold.press('Enter');await expect(page.locator('#cartonHistory')).toBeVisible();
  await expect(page.locator('#cartonInspection .inspection-results-tabs')).toBeHidden();
  await expect(pane).toBeHidden();await expect(result).toHaveCount(1);
  await capsule.locator('#outboundScopeInfo').click();await expect(pane).toHaveAttribute('data-preview','false');
  await expect(result).toBeVisible();
  await expect(result.locator('#cartonPasteScans,#cartonFinish,#cartonReport')).toHaveCount(0);
  const dock=page.locator('#cartonPrimaryActions');
  await expect(dock.locator('#cartonPasteScans')).toBeVisible();
  await expect(dock.locator('#cartonFinish')).toBeVisible();
  await expect(dock.locator('#cartonReport')).toBeVisible();
  await expect(result.locator('.inspection-ledger-guide')).toBeHidden();
  await page.keyboard.press('Escape');await expect(result).toBeHidden();
  await expect(capsule.getByRole('button',{name:'재고 검수 결과'})).toBeFocused();
  await chooseInventoryScope(page,'LOC-1','BOX-1');
  await expect(result).toBeHidden();
  await expect(capsule).toContainText('BOX-1');
  await capsule.getByRole('button',{name:'재고 검수 결과'}).press('Enter');
  await expect(pane.locator('#outboundScopeTitle')).toHaveText('BOX-1');
  await expect(result).toHaveCount(1);await expect(result).toBeVisible();
 });
}

test.describe('touch receipt actions',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:610}});
 test('keeps completion and sharing in Recent Input without opening the long Results list',async({beam:page})=>{
  const receipt='LONG',raw=Array.from({length:28},(_,i)=>({receipt,external:'LONG-1',seller:'Fictional store',
   returnTracking:'1234-5678-9012',barcode:String(i+1).padStart(8,'0'),sku:'SKU-'+i,name:'Field jacket '+i,qty:2}));
  await page.locator('#backup').setInputFiles({name:'receipt-long.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
   version:1,receipt,data:{raw,sku:[],loc:[]},scans:[],
  }))});
  await enterScan(page.locator('#barcode'),raw[0].barcode);
  const pane=page.locator('#orderInfoPopover');
  const actions=page.locator('#scanActivitySection #returnPrimaryActions');
  const complete=actions.locator('#confirmInspection'),share=actions.locator('#asnShare');
  await expect(pane).toBeHidden();
  await expect(complete).toBeInViewport();
  await expect(share).toBeInViewport();
  await page.locator('#activityMinimize').tap();
  await expect(page.locator('#scanActivityViewport')).toBeHidden();
  await expect(complete).toBeInViewport();
  await expect(share).toBeInViewport();
  await share.tap();
  await expect(page.locator('#asnShareDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
  await complete.tap();
  await expect(page.locator('#confirmDifferenceDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(complete).toBeFocused();
 });
});
