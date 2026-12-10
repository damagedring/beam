import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { clickReceiptAction, chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, openWorkFolderManager, test } from './beam-fixture.mjs';

import { combinedWorkbook } from './reference-fixture.mjs';

const action='검수 기록 내보내기';

test('a phone-sized Work folders download includes both blind and completed Outbound records in one local file',async({beam:page},info)=>{
 const workbook=combinedWorkbook({pickingName:'Outbound Carton',picking:[
  ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store','Verification Unit','Units per Case','Case Barcode'],
  ['OUT-1','BOX-1','0001234567890','품목 001 (A)','Fictional article','6','Gamma Annex','CASE','6','CASE-SIX'],
  ['OUT-1','BOX-1','0001234567891','SKU-B','Second article','1','Gamma Annex','EACH','',''],
 ]});
 await loadCartons(page,'Outbound',workbook);
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await page.locator('#cartonScanCase').click();
 await enterScan(page.locator('#cartonScan'),'CASE-SIX');
 await expect(page.locator('#cartonLastDetail')).toContainText('FULL +6 EA');
 await page.locator('#cartonScanEach').click();
 await enterScan(page.locator('#cartonScan'),'0001234567891');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toContainText(/검수를 완료했어요|실물 확인/);
 await page.reload();
 await loadReturnsFixture(page);
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('가상 거래처');
 await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
 await page.locator('#physicalWaybill').fill('00001234567890');
 await page.locator('#physicalWaybillForm button[type=submit]').click();
 await enterScan(page.locator('#physicalScan'),'0012345678901');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
 await page.reload();
 await page.setViewportSize({width:390,height:844});
 await openWorkFolderManager(page);
 const button=page.locator('#workFolderDialog').getByRole('button',{name:action});
 await expect(button).toBeVisible();
 await page.screenshot({path:info.outputPath('work-folder-local-export.png'),animations:'disabled'});
 const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
 expect(file.suggestedFilename()).toMatch(/^Beam-inspections-.*Z\.json$/);
 const raw=await readFile(await file.path(),'utf8');
 const payload=JSON.parse(raw);
 expect(payload.importSupported).toBe(false);
 expect(payload.unavailableSources).toEqual([]);
 expect(payload.records.blindReturns[0].scans[0].code).toBe('0012345678901');
 expect(payload.records.completedOutbound[0].scans.map(scan=>[scan.unit,scan.quantity])).toEqual([['case',6],['each',1]]);
 expect(payload.records.completedOutbound[0].comparison.map(row=>row.sku)).toContain('품목 001 (A)');
 expect(payload.records.completedOutbound[0].comparison.reduce((sum,row)=>sum+row.actual,0)).toBe(7);
 expect(raw).not.toContain('00001234567890');
 expect(raw).not.toContain('가상 거래처');
 await expect(page.locator('#workFolderDialog').getByRole('status')).toContainText('JSON 한 파일');
});

test('the empty browser download reports that there is no inspection record',async({beam:page})=>{
 await openWorkFolderManager(page);
 await page.locator('#workFolderDialog').getByRole('button',{name:action}).click();
 await expect(page.locator('#workFolderDialog').getByRole('status')).toHaveText('내보낼 검수 기록이 없어요.');
});
