import { expect } from '@playwright/test';
import { clickReceiptAction, enterScan, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

for (const {width, codes, expected} of [
  {width:1440,codes:[' DP ','DP','WR'],expected:'DP · WR'},
  {width:390,codes:['DP','DP','WR'],expected:'DP · WR'},
  {width:390,codes:['','',''],expected:''},
]) {
  test('Returns widget shows only actual internal codes at '+width+' '+(expected||'unmapped'), async ({beam:page},info) => {
    await page.setViewportSize({width,height:900});
    const raw=codes.map(returnReasonCode=>({
      receipt:'TEST-1',external:'REF-1',seller:'Fictional store',
      returnTracking:'1111-2222-3333',barcode:'0012345678901',sku:'SKU-A',name:'Field jacket',qty:1,
      returnReason:'Display sample label',returnReasonCode,
    }));
    raw.push({...raw[0], receipt:'TEST-2', returnTracking:'4444-5555-6666', returnReasonCode:'OTHER'});
    await page.locator('#backup').setInputFiles({name:'reason-fixture.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
    await openReturnsFixtureOrder(page);
    const widget=page.locator('#returnPrimaryActions');
    const reason=widget.locator('#returnReasonCodes'),value=reason.locator('strong');
    await expect(value).toHaveText(expected);
    if(!expected){
      await expect(reason).toBeHidden();
      return;
    }
    if(width===390)await page.locator('#theme').click();
    await expect(reason).toBeVisible();
    const scan=page.locator('#barcode'),count=widget.locator('#returnInspectionCount');
    for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
    await expect(count).toHaveText('3 / 3 EA');
    const [container, quantity, code] = await Promise.all([widget,count,reason].map(n=>n.boundingBox()));
    expect(code.x+code.width).toBeLessThanOrEqual(container.x+container.width);
    expect(code.x>=quantity.x+quantity.width||code.y>=quantity.y+quantity.height).toBe(true);
    await widget.screenshot({path:info.outputPath('return-reason-widget.png')});
    await clickReceiptAction(page,'#confirmInspection');
    await page.locator('#confirmDifferenceAccept').click();
    await expect(page.locator('#confirmInspection')).toBeHidden();
    await expect(value).toHaveText(expected);
  });
}
