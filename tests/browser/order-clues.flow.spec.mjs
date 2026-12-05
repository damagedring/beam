import {expect} from '@playwright/test';
import {loadCartons,test} from './beam-fixture.mjs';

test('first Returns search finds mapped order, store and product clues without guessing a return',async({beam:page})=>{
 const rows=[
  {receipt:'RET.01',external:'EXT/01',seller:'Juniper',storeCode:'0007',sku:'SKU-ALPHA',barcode:'0001234567890',name:'Sample Field Jacket',brand:'Fictional Brand',originalTracking:'0030-1234-5678',returnTracking:'0090-1234-5678',qty:1,returnChannel:'b2b'},
  {receipt:'RET.02',seller:'Hawthorn',storeCode:'0008',sku:'SKU-BETA',barcode:'009012345678',name:'Sample Rucksack',qty:1,returnChannel:'b2b'},
  {receipt:'RET.03',seller:'Private Customer',sku:'SKU-ALPHA',barcode:'0001234567890',qty:1,returnChannel:'b2c'},
 ];
 await page.locator('#backup').setInputFiles({name:'fictional-order-clues.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  version:1,data:{raw:rows,sku:[],loc:[]},scans:[],
 }))});
 const q=page.locator('#beamQuery'),status=page.locator('#beamSearchStatus');
 await expect(q).toBeVisible();
 for(const value of ['ＲＥＴ.０１','EXT/01','0007','003012345678','SKU-ALPHA','０００１２３４５６７８９０','Field Jacket','Fictional Brand']){
  await q.fill(value);
  await expect(status).toHaveText('검색 결과 1건');
  await expect(page.locator('.beam-receipt[data-center=true]')).toContainText('Juniper');
 }
 await q.fill('009012345678');
 await expect(status).toHaveText('검색 결과 2건');
 await q.press('Enter');
 await expect(page.locator('#barcode')).toBeHidden();
});

test('first Outbound search lists product matches but a unique outer label still opens inspection',async({beam:page})=>{
 await loadCartons(page,'Outbound');
 const q=page.locator('#cartonQuery'),center=page.locator('.outbound-reel-card[data-center=true]'),dialog=page.locator('.outbound-ticket-dialog');
 for(const value of ['0001234567890','SKU-1','Field jacket','ACME']){
  await q.fill(value);
  await expect(center).toBeVisible();
  await q.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#cartonInspection')).toBeHidden();
 }
 await q.fill('BOX-2');
 await q.press('Enter');
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-2');
});
