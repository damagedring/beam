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
  const finish=receipt.locator(returns?'#confirmInspection':'#cartonFinish');
  const share=receipt.locator(returns?'#asnShare':'#cartonReport');
  const backdrop=()=>pane.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter);
  await expect(receipt).toBeHidden();
  await expect(page.locator((returns?'#beamTerminal':'#cartonInspection')+' .inspection-ledger-deck>.inspection-results-card')).toHaveCount(0);
  await enterScan(field,returns?'0012345678901':'0001234567890');
  await trigger.hover();
  await expect(receipt).toBeVisible();
  await expect(receipt).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(receipt).toHaveCSS('border-radius','0px');
  await expect(receipt).toHaveCSS('box-shadow','none');
  await expect(receipt.locator('summary')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(pane).toHaveAttribute('data-preview','true');
  await expect(pane).toHaveAttribute('inert','');
  await expect.poll(backdrop).toBe('blur(8px) saturate(0.72)');
  await expect(results.locator('tr').first()).toBeVisible();
  await trigger.click();
  await expect(pane).toHaveAttribute('data-preview','false');
  await expect(pane).not.toHaveAttribute('inert','');
  await expect(finish).toBeInViewport();
  await expect(share).toBeInViewport();
  const initial=await results.locator(returns?'tr':'tr[data-state]').count();
  await filter.selectOption('ok');
  expect(await results.locator(returns?'tr':'tr[data-state]').count()).toBeLessThan(initial);
  await filter.selectOption('all');
  await expect(results.locator(returns?'tr':'tr[data-state]')).toHaveCount(initial);
  await page.screenshot({path:info.outputPath('receipt-desktop.png')});
  if(returns){
   await share.click();
   await expect(page.locator('#asnShareDialog')).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(pane).toBeVisible();
   await expect(share).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(pane).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.setViewportSize({width:390,height:844});
  await trigger.press('Enter');
  await expect(receipt).toBeVisible();
  await expect(finish).toBeInViewport();
  await expect(share).toBeInViewport();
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
  expect(toggle.x).toBeGreaterThanOrEqual(pill.x+pill.width);
  await fold.click();await expect(page.locator('#cartonHistory')).toBeHidden();
  await fold.press('Enter');await expect(page.locator('#cartonHistory')).toBeVisible();
  await expect(page.locator('#cartonInspection .inspection-results-tabs')).toBeHidden();
  await expect(pane).toBeHidden();await expect(result).toHaveCount(1);
  await capsule.click();await expect(pane).toHaveAttribute('data-preview','false');
  await expect(result).toBeVisible();
  await expect(result.locator('#cartonPasteScans')).toBeInViewport();
  await expect(result.locator('#cartonFinish')).toBeInViewport();
  await expect(result.locator('#cartonReport')).toBeInViewport();
  const [table,footer]=await Promise.all([result.locator('.inspection-results-scroll').boundingBox(),result.locator('footer').boundingBox()]);
  expect(table.y+table.height).toBeLessThanOrEqual(footer.y+1);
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
 test('scrolls long Results independently of its fixed completion and sharing actions',async({beam:page})=>{
  const receipt='LONG',raw=Array.from({length:28},(_,i)=>({receipt,external:'LONG-1',seller:'Fictional store',
   returnTracking:'1234-5678-9012',barcode:String(i+1).padStart(8,'0'),sku:'SKU-'+i,name:'Field jacket '+i,qty:2}));
  await page.locator('#backup').setInputFiles({name:'receipt-long.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
   version:1,receipt,data:{raw,sku:[],loc:[]},scans:[],
  }))});
  await enterScan(page.locator('#barcode'),raw[0].barcode);
  await page.locator('#activeOrderInfo').tap();
  const pane=page.locator('#orderInfoPopover'),list=pane.locator('.inspection-results-scroll');
  const complete=pane.locator('#confirmInspection'),share=pane.locator('#asnShare');
  await expect(complete).toBeInViewport();
  await expect(share).toBeInViewport();
  const before=await complete.boundingBox();
  await expect.poll(()=>list.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(200);
  await list.evaluate(el=>{el.scrollTop=el.scrollHeight});
  expect(await complete.boundingBox()).toEqual(before);
  await complete.tap();
  await expect(page.locator('#confirmDifferenceDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(complete).toBeFocused();
 });
});
