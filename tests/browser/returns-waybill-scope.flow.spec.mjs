import {expect} from '@playwright/test';
import { openLegacyReturnsSearch,enterScan,test} from './beam-fixture.mjs';

const rows=[
 {receipt:'INT-A',external:'EXT-A',seller:'Fictional store',company:'Cry Demo',address:'East',returnTracking:'0100-2345-6789'},
 {receipt:'INT-B',external:'EXT-B',seller:'Fictional store',company:'Cry Demo',address:'West',returnTracking:'0200-2345-6789'},
 {receipt:'INT-C',external:'EXT-C',seller:'Fictional store',company:'Cry Demo',address:'East',returnTracking:'030023456789'},
 {receipt:'INT-D',external:'EXT-D',seller:'Fictional store',company:'Cry Demo',address:'East',returnTracking:'0300-2345-6789'},
].map(row=>({...row,returnChannel:'b2b',barcode:'0012345678901',sku:'SKU-A',name:'Field jacket',qty:3}));

async function importRows(page,raw=rows){
 await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await expect(page.locator('#beamQuery')).toBeVisible();
}
test('Enter opens a unique waybill directly, without mixing saved stores or losing their scans',async({beam:page})=>{
 await importRows(page);
 const query=page.locator('#beamQuery'),tabs=page.locator('#workTabs [data-work-tab]'),orders=page.locator('#orderTabs [data-order-tab] .order-key');
 const progress=page.locator('#orderTabs [aria-current=true] .sheet-progress-percent');
 await enterScan(query,'010023456789');
 await expect(page.locator('#barcode')).toBeFocused();
 await expect(orders).toHaveText(['EXT-A']);
 await expect(progress).toHaveText('0%');
 await enterScan(page.locator('#barcode'),'0012345678901');
 await openLegacyReturnsSearch(page);
 await enterScan(query,'0200-2345-6789');
 await expect(orders).toHaveText(['EXT-B']);
 await expect(progress).toHaveText('0%');
 await expect(tabs).toHaveCount(1);
 await openLegacyReturnsSearch(page);
 await enterScan(query,'0100-2345-6789');
 await expect(orders).toHaveText(['EXT-A']);
 await expect(progress).toHaveText('33%');
 await expect(tabs).toHaveCount(1);
 await expect(page.locator('#scanActivitySection [data-cell-state]')).toHaveCount(1);
});

test('ambiguous waybills and exact external-order collisions still require a choice',async({beam:page})=>{
 await importRows(page,[...rows,{...rows[1],receipt:'INT-E',external:'0200-2345-6789',returnTracking:''}]);
 const query=page.locator('#beamQuery');
 for(const q of ['0300-2345-6789','0200-2345-6789']){
  await enterScan(query,q);
  await expect(page.locator('#sheetWorkspace')).toBeHidden();
  await expect(page.locator('#beamStart')).toBeVisible();
  await page.locator('#beamEditSearch').click();
 }
});
