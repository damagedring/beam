import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

for (const width of [320, 1440]) test('Returns widget keeps unverified units distinct across draft recovery at '+width, async ({beam:page},info)=>{
 await page.setViewportSize({width,height:850});
 if(width===320)await page.locator('#theme').click();
 await returnsInspection(page,{singleOrder:true});
 const field=page.locator('#barcode'),widget=page.locator('#returnPrimaryActions');
 const unknown=widget.locator('#returnUnverifiedCount'),count=widget.locator('#returnInspectionCount');
 const check=async units=>{
  await expect(page.locator('#unregistered')).toHaveText(String(units));
  await expect(unknown).toHaveText('미확인 '+units+' EA');
  await expect(unknown).toBeInViewport({ratio:1});
  await expect(count).toHaveText('1 / 3 EA');
  await expect(widget).not.toHaveAttribute('data-quantity-excess','');
 };
 await enterScan(field,'0012345678901');
 await expect(unknown).toBeHidden();
 for(let i=0;i<20;i++)await enterScan(field,'UNVERIFIED-'+String(i).padStart(6,'0'));
 await check(20);
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await page.reload();
 await page.locator('#beamRecoverDraft').click();
 await expect(field).toBeEditable();
 await check(20);
 await enterScan(field,'UNVERIFIED-000020');
 await check(21);
 await widget.screenshot({path:info.outputPath('unverified.png')});
});
