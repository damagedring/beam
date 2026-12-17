import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, test } from './beam-fixture.mjs';

for(const kind of ['Outbound','Inventory'])test(kind+' shares Results controls without changing the scan ledger',async({beam:page},info)=>{
 await loadCartons(page,kind);
 if(kind==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
 else await chooseInventoryScope(page,'LOC-1');
 const scope=page.locator('#cartonInspection'), scan=scope.locator('#cartonScan'),body=scope.locator('#cartonRows');
 const filter=scope.locator('#cartonFilter'),count=scope.locator('#cartonPrimaryActions #cartonInspectionCount');
 await openScopeReceipt(page,kind.toLowerCase());
 await expect(filter).toBeVisible();
 await expect(count).toBeVisible();
 await expect(scope.locator('#cartonResultsReceipt #cartonInspectionCount')).toHaveCount(0);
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
   await expect(scope.locator('.inspection-results-tabs')).toBeHidden();
   await expect(scope.locator('#cartonUndo svg')).toBeVisible();
   expect((await scope.locator('#cartonUndo').boundingBox()).width).toBeGreaterThanOrEqual(44);
  }
  await openScopeReceipt(page,kind.toLowerCase());
  const finish=scope.locator('#cartonPrimaryActions #cartonFinish');
  await expect(finish).toBeVisible();
  await expect(count).toBeVisible();
  const [a,b]=await Promise.all([count.boundingBox(),finish.boundingBox()]);
  if(width>=761)expect(a.y+a.height).toBeLessThanOrEqual(b.y+1);
  else{
   const dock=await scope.locator('#cartonScanForm').boundingBox();
   expect(a.x+a.width).toBeLessThanOrEqual(b.x);
   expect(Math.max(a.y+a.height,b.y+b.height)).toBeLessThan(dock.y);
  }
  await expect(scope.locator('#cartonResultsReceipt #cartonFinish')).toHaveCount(0);
  await page.screenshot({path:info.outputPath(kind.toLowerCase()+'-'+width+'.png'),animations:'disabled'});
 }
 await closeScopeReceipt(page,kind.toLowerCase());
 const unknown=page.locator('#inventoryExceptions button[data-kind=unknown]');
 await enterScan(scan,'UNVERIFIED-DEMO-999');
 const preview=page.locator('#cartonDiscrepancyPopover'),full=page.locator('#cartonDiscrepancyResults');
 await page.setViewportSize({width:1440,height:900});
 await unknown.hover();
 await expect(preview).toBeVisible();
 await expect(preview).toContainText('UNVERIFIED-DEMO-999');
 await expect(preview).toContainText('1 EA');
 await expect(page.locator('#outboundScopePopover')).toBeHidden();
 await page.setViewportSize({width:390,height:844});
 await expect(preview).toBeHidden();
 await unknown.focus();
 await expect(preview).toBeVisible();
 await unknown.press('Enter');
 await expect(full).toBeFocused();
 await full.press('Enter');
 await expect(filter).toBeFocused();
 await expect(filter).toHaveValue('unknown');
 await expect(body.locator('tr')).toHaveCount(1);
 await expect(body.locator('tr')).toContainText('UNVERIFIED-DEMO-999');
 await filter.press('Escape');
 await expect(unknown).toBeFocused();
 await expect(count).toHaveText(total);
 await unknown.press('Enter');
 await expect(preview).toContainText('UNVERIFIED-DEMO-999');
 await scope.locator('#cartonUndo').click();
 await expect(preview.locator('.discrepancy-empty')).toBeVisible();
 await expect(preview.locator('.discrepancy-product')).toHaveCount(0);
 await expect(page.locator('#cartonWorkspace .inspection-undo-announcement')).toContainText('1 EA');
 await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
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
 await expect(active.locator('.inspection-ledger-filter:visible')).toHaveCount(0);
 await expect(active.locator('progress')).toHaveCount(0);
 await expect(page.locator('#beamNoticeSlot #physicalTotal')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await active.getByRole('button',{name:'검수 결과',exact:true}).click();
 await expect(count).toBeInViewport();
 await expect(active.locator('.inspection-ledger-filter:visible')).toHaveCount(0);
 await expect(active.locator('progress')).toHaveCount(0);
 await page.screenshot({path:info.outputPath('blind-390.png'),animations:'disabled'});
 await active.locator('#physicalUndo').click();
 await expect(count).toHaveText('실물 0개');
 await expect(active.locator('.inspection-undo-announcement')).toHaveText('입력 취소 · 1 EA');
});
