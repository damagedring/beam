import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, test } from './beam-fixture.mjs';

for(const kind of ['Outbound','Inventory'])test(kind+' shares Results controls without changing the scan ledger',async({beam:page},info)=>{
 await loadCartons(page,kind);
 if(kind==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
 else await chooseInventoryScope(page,'LOC-1');
 const scope=page.locator('#cartonInspection'), scan=scope.locator('#cartonScan'),body=scope.locator('#cartonRows');
 const filter=scope.locator('#cartonFilter'),count=scope.locator('.inspection-results-progress #cartonResultsCount');
 await openScopeReceipt(page,kind.toLowerCase());
 await expect(filter).toBeVisible();
 if(kind==='Inventory')await expect(count).toBeVisible();else await expect(count).toBeHidden();
 await expect(page.locator('body>header #cartonResultsCount')).toHaveCount(0);
 const barcode=await body.locator('tr .primary-code').first().textContent();
 const expected=Number(await body.locator('tr').first().locator('td').nth(2).textContent());
 const before=await body.locator('tr').count();
 await closeScopeReceipt(page,kind.toLowerCase());
 for(let n=0;n<expected;n++)await enterScan(scan,barcode);
 await openScopeReceipt(page,kind.toLowerCase());
 const total=await count.textContent();
 await filter.selectOption('ok');
 await expect(body.locator('tr[data-state=ok]')).toHaveCount(1);
 await expect(body.locator('tr').first()).toContainText(barcode);
 await expect(count).toHaveText(total);
 await filter.selectOption('mismatch');
 await expect(body.locator('tr[data-state=ok]')).toHaveCount(0);
 await expect(count).toHaveText(total);
 await filter.selectOption('all');
 await expect(body.locator('tr')).toHaveCount(before);
 for(const [width,height] of [[1440,900],[390,844]]){
  await page.setViewportSize({width,height});
  if(width<761&&kind==='Inventory'){
   const tab=scope.getByRole('button',{name:'Results',exact:true});
   await tab.click();
   await expect(tab).toHaveAttribute('aria-pressed','true');
   await expect(scope.locator('#cartonUndo svg')).toBeVisible();
   expect((await scope.locator('#cartonUndo').boundingBox()).width).toBeGreaterThanOrEqual(44);
  }
  await openScopeReceipt(page,kind.toLowerCase());
  const finish=scope.locator('#cartonFinish');
  await expect(finish).toBeInViewport();
  if(kind==='Inventory'){
   await expect(count).toBeInViewport();
   const [a,b]=await Promise.all([count.boundingBox(),finish.boundingBox()]);
   if(width<761)expect(b.x+b.width).toBeLessThanOrEqual(a.x);
   else expect(a.x+a.width).toBeLessThanOrEqual(b.x);
  }else{
   await expect(count).toBeHidden();
   await expect(page.locator('#outboundScopePopover summary #cartonResultsUnits')).toHaveText(new RegExp('^'+expected+' / [0-9]+ EA$'));
  }
  await page.screenshot({path:info.outputPath(kind.toLowerCase()+'-'+width+'.png'),animations:'disabled'});
 }
 await closeScopeReceipt(page,kind.toLowerCase());
 await scope.locator('#cartonUndo').click();
 await expect(count).not.toHaveText(total);
});

test('blind Results shows the actual count, never an invented denominator',async({beam:page},info)=>{
 await loadReturnsFixture(page);
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('가상 거래처');
 await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
 await page.locator('#physicalWaybill').fill('00001234567890');
 await page.locator('#physicalWaybillForm button[type=submit]').click();
 await enterScan(page.locator('#physicalScan'),'0012345678901');
 const active=page.locator('#physicalActive'),count=active.locator('.inspection-results-progress #physicalTotal');
 await expect(count).toHaveText('실물 1개');
 await expect(active.locator('.inspection-ledger-filter')).toHaveCount(0);
 await expect(active.locator('progress')).toHaveCount(0);
 await expect(page.locator('#beamNoticeSlot #physicalTotal')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await active.getByRole('button',{name:'Results',exact:true}).click();
 await expect(count).toBeInViewport();
 await page.screenshot({path:info.outputPath('blind-390.png'),animations:'disabled'});
 await active.locator('#physicalUndo').click();
 await expect(count).toHaveText('실물 0개');
});
