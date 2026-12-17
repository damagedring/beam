import { expect } from '@playwright/test';
import { enterScan, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

test('the 51st Returns inspection preserves and restores the first 50', async ({beam:page})=>{
  const at='2026-04-20T02:30:00.000Z';
  const raw=Array.from({length:51},(_,i)=>({
    receipt:'ASN-'+(i+1),seller:'Fictional store',barcode:'0012345678901',
    sku:'SKU-A',name:'Field jacket',qty:3,...(i===50?{returnTracking:'1111-2222-3333'}:{}),
  }));
  const sheets=raw.slice(0,50).map(({receipt,barcode},i)=>({
    workNumber:i+1,currentBatch:'batch-'+i,searchMode:'b2b',receipt,
    scans:[{id:'scan-'+i,batch:'batch-'+i,receipt,barcode,kind:'barcode',qty:1,at}],
    pending:[],audit:[],
  }));
  const checkpoint={...sheets[0],version:1,data:{raw,sku:[],loc:[]},workSheets:sheets.slice(1)};
  const upload=buffer=>page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',buffer});
  await upload(Buffer.from(JSON.stringify(checkpoint)));
  await page.locator("#barcode").press("Escape");
  await page.locator("#beamCommandBrowse").click();
  await openReturnsFixtureOrder(page);
  await expect(page.locator('#workTabs .work-tab')).toHaveCount(51);
  await enterScan(page.locator('#barcode'),'0012345678901');
  const [download]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>document.querySelector('#save').click())]);
  const stream=await download.createReadStream();
  const chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  const payload=Buffer.concat(chunks);
  const saved=JSON.parse(payload.toString());
  expect(saved.workSheets.map(w=>w.scans[0].id).sort()).toEqual(sheets.map(w=>w.scans[0].id).sort());
  expect(saved.scans[0]).toMatchObject({receipt:'ASN-51',barcode:'0012345678901'});
  await page.reload();
  await upload(payload);
  await expect(page.locator("#barcode")).toBeEnabled();
  await expect(page.locator('#workTabs .work-tab')).toHaveCount(51);
  await expect(page.locator('#workTabs .work-tab[aria-current=true]')).toContainText('51');
});
