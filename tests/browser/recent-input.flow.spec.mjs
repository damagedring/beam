import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const openName=/최근 입력 사이드바 열기|Open recent input sidebar/;
for(const width of [1440,390]){
 test('Recent Input stays inline, foldable and keyboard navigable at '+width,async ({beam:page})=>{
  await page.setViewportSize({width,height:900});
  await returnsInspection(page,{singleOrder:true});
  await expect(page.getByRole('button',{name:openName})).toHaveCount(0);
  await expect(page.locator('#returnLedgerActions #activityExpand')).toBeVisible();
  const scan=page.locator('#barcode'),panel=page.locator('#scanActivity');
  await enterScan(scan,'0012345678901');
  await enterScan(scan,'unverified-example');
  const pinned=page.getByRole('region',{name:'고정된 스캔',exact:true});
  const pinnedRow=pinned.locator('[data-return-scan-event]');
  const unknownOrdinal=pinned.getByRole('button',{name:'스캔 2 · 미확인'});
  await expect(panel.locator('.sheet-time time')).toHaveCount(1);
  await expect(pinnedRow.locator('.sheet-time time')).toHaveCount(1);
  const unknownId=await pinnedRow.getAttribute('data-return-scan-event');
  await expect(page.locator('[data-return-scan-event]').filter({hasText:'unverified-example'})).toHaveCount(1);
  await expect(pinnedRow).toHaveAttribute('id',await unknownOrdinal.getAttribute('aria-controls'));
  await panel.locator('[data-scan-ordinal="1"]').click();
  await expect(panel.locator('[data-scan-ordinal="1"]')).toBeFocused();
  await expect(page.locator('.last-scanned-ordinal')).toHaveText('#1');
  await page.locator('#activityMinimize').click();await expect(panel).toBeHidden();
  await page.locator('#activityMinimize').click();await expect(panel).toBeVisible();
  await enterScan(scan,'0012345678901');
  await expect(panel.locator('[data-sequence-row]')).toHaveCount(2);
  await expect(pinnedRow).toHaveAttribute('data-return-scan-event',unknownId);
  await expect(pinnedRow).toHaveCount(1);
  await panel.locator('[data-scan-ordinal="3"]').press('ArrowUp');
  await expect(panel.locator('[data-scan-ordinal="1"]')).toBeFocused();
 });
}
for(const workflow of ['Outbound','Inventory']){
 test('Recent Input stays inline on '+workflow,async ({beam:page})=>{
  await loadCartons(page,workflow);
  if(workflow==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseInventoryScope(page,'LOC-1');
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await expect(page.getByRole('button',{name:openName})).toHaveCount(0);
  await expect(page.locator('#cartonHistory .sheet-time time')).toHaveCount(1);
  await page.locator('#cartonHistoryPanel>summary').click();
  await expect(page.locator('#cartonHistory')).toBeHidden();
  await page.locator('#cartonHistoryPanel>summary').press('Enter');
  await expect(page.locator('#cartonHistory')).toBeVisible();
 });
}
