import { expect } from '@playwright/test';
import { enterScan, openCartons, test } from './beam-fixture.mjs';

test('Cry Later parcel shows a waybill and dedicated dispatch does not retain one',async({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('#beamHomeBack').click();
 await openCartons(page,'Outbound');
 const open=async id=>{
  await enterScan(page.locator('#cartonQuery'),id);
  await expect(page.locator('#cartonCurrent')).toHaveText(id);
  await expect(page.locator('#cartonScan')).toBeEnabled();
 };
 const shipment=page.locator('#outboundShipment'),waybill=shipment.locator('.inspection-waybill');
 await open('CL-OB-0001-C01');
 await expect(shipment.locator('.shipment-method')).toHaveText('택배');
 await expect(waybill.locator('.inspection-waybill-values > span')).toHaveText(['0000-1501-0000']);
 await expect(shipment).toBeVisible();
 await shipment.screenshot({path:info.outputPath('desktop-parcel.png')});
 await page.setViewportSize({width:390,height:844});
 await expect(shipment).toBeVisible();
 const [line,heading]=await Promise.all([shipment.boundingBox(),page.locator('#cartonInspectionTitle').boundingBox()]);
 expect(line.y).toBeGreaterThanOrEqual(heading.y+heading.height-1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
 await page.locator('.carton-sheet-head').screenshot({path:info.outputPath('phone-parcel.png')});
 await page.locator('#cartonBack').click();
 await open('CL-OB-0002-C01');
 await expect(shipment.locator('.shipment-method')).toHaveText('별도 배차');
 await expect(waybill).toBeHidden();
 await expect(shipment.locator('.inspection-waybill-values')).toBeEmpty();
 await page.locator('.carton-sheet-head').screenshot({path:info.outputPath('phone-dedicated.png')});
});
