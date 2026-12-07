import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, openWorkFolderManager, test } from './beam-fixture.mjs';

const action='검수 기록 내보내기';

test('a phone-sized Work folders download includes both blind and completed Outbound records in one local file',async({beam:page},info)=>{
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#cartonFinish').click();
 await expect(page.locator('#cartonFeedback')).toContainText(/검수를 완료했어요|실물 확인/);
 await page.reload();
 await loadReturnsFixture(page);
 await page.locator('#physicalReturnsLaunch').click();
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
 expect(payload.records.completedOutbound[0].scans).toHaveLength(3);
 expect(payload.records.completedOutbound[0].comparison[0].actual).toBe(3);
 expect(raw).not.toContain('00001234567890');
 expect(raw).not.toContain('가상 거래처');
 await expect(page.locator('#workFolderDialog').getByRole('status')).toContainText('JSON 한 파일');
});

test('the empty browser download reports that there is no inspection record',async({beam:page})=>{
 await openWorkFolderManager(page);
 await page.locator('#workFolderDialog').getByRole('button',{name:action}).click();
 await expect(page.locator('#workFolderDialog').getByRole('status')).toHaveText('내보낼 검수 기록이 없어요.');
});
