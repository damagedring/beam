import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('a recovered exception burst keeps recent rows visible without duplicating the pinned page', async ({beam:page})=>{
 await page.setViewportSize({width:1440,height:900});
 await returnsInspection(page,{singleOrder:true});
 const input=page.locator('#barcode');
 await enterScan(input,'0012345678901');
 for(let i=0;i<20;i++)await enterScan(input,'UNVERIFIED-'+String(i).padStart(6,'0'));
 await expect(page.locator('#unregistered')).toHaveText('20');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await page.reload();
 await page.locator('#beamRecoverDraft').click();
 await expect(input).toBeEditable();
 await expect(page.locator('#unregistered')).toHaveText('20');

 const pins=page.locator('#scanActivitySection .inspection-pinned-exceptions');
 const list=page.locator('#scanActivity');
 const rowSelector='[data-return-scan-event]';
 const visibleOrdinals=page.locator('#returnScanSequence [data-scan-ordinal]');
 const getIds=(node)=>node.locator(rowSelector).evaluateAll(rows=>rows.map(row=>row.dataset.returnScanEvent));
 const expectNoDuplicates=async()=>{
  const [pinned,recent]=await Promise.all([getIds(pins),getIds(list)]);
  expect(recent).not.toHaveLength(0);
  expect(recent.filter(id=>pinned.includes(id))).toEqual([]);
 };
 await expect(pins.getByRole('navigation')).toContainText('1–3 / 20');
 await expect(list.locator(rowSelector)).toHaveCount(17);
 await expect(visibleOrdinals.last()).toHaveText('21');
 await expectNoDuplicates();
 const next=pins.getByRole('button',{name:'다음 고정 스캔'});
 for(let i=0;i<6;i++)await next.click();
 await expect(pins.getByRole('navigation')).toContainText('19–20 / 20');
 await expect(visibleOrdinals.last()).toHaveText('19');
 await expectNoDuplicates();
 await page.setViewportSize({width:390,height:844});
 await expect(list.locator(rowSelector)).toHaveCount(5);
 await expect(visibleOrdinals.last()).toHaveText('21');
 await expectNoDuplicates();
 await enterScan(input,'UNVERIFIED-000020');
 await expect(page.locator('#unregistered')).toHaveText('21');
 await expect(visibleOrdinals.last()).toHaveText('22');
});
