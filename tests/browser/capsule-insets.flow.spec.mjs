import { expect } from '@playwright/test';
import { enterScan, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

for (const width of [320,390,1440]) test('long ASN keeps balanced capsule insets at '+width,async({beam:page})=>{
 await page.setViewportSize({width,height:900});
 const barcode='0012345678901';
 const raw=[{receipt:'TEST-1',external:'ASN-2026-VERY-LONG-00002000-123456789',seller:'Fictional Store with a long name',
  returnTracking:'1111-2222-3333',barcode,sku:'SKU-A',name:'Field jacket',qty:3}];
 await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 const scan=page.locator('#barcode'),capsule=page.locator('.return-scope-progress');
 const marker=capsule.locator('#returnProgressMarkers button');
 const ink=marker.locator('svg'),label=capsule.locator('.order-key'),percent=capsule.locator('.sheet-progress-percent');
 const edges=async()=>{const box=await capsule.boundingBox(),text=await label.boundingBox();
  const end=await(await marker.isVisible()?ink:percent).boundingBox();
  return {start:text.x-box.x,end:box.x+box.width-end.x-end.width,right:box.x+box.width,
   shownLabel:text.width};
 };
 await enterScan(scan,barcode);
 for (let i=0;i<4;i++) {
  if(i===3)await expect(marker).toBeVisible();
  const measured=await edges();
  expect(measured.start).toBeGreaterThanOrEqual(width<761?8:12);
  expect(measured.end).toBeGreaterThanOrEqual(width<761?8:12);
  expect(measured.right).toBeLessThanOrEqual(width);
  expect(measured.shownLabel).toBeGreaterThan(0);
  if(i<3)await enterScan(scan,barcode);
 }
});
