import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

for (const viewport of [{width:320,height:700},{width:390,height:844},{width:1440,height:900}]) {
  test('ASN Returns keeps the Last Scanned tab and identity aligned at '+viewport.width+'px',async({beam:page})=>{
    await page.setViewportSize(viewport);
    await returnsInspection(page);
    const card=page.locator('#lastScanned');
    const label=card.getByText('Last Scanned',{exact:true});
    const input=page.locator('#barcode');
    const scanBox=await input.boundingBox();
    await expect(card.locator('.last-scanned-empty')).toBeVisible();
    await expect(card.locator('.last-scanned-empty')).toHaveCSS('min-height','120px');
    for (const theme of ['light','dark']) {
      if(theme==='dark') await page.locator('#theme').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const geometry=await label.evaluate(el=>{
        const l=el.getBoundingClientRect(), c=el.closest('.scan-folder'), r=c.getBoundingClientRect();
        return {center:l.top-r.top+l.height/2, bodyTop:getComputedStyle(c,'::before').top};
      });
      expect(geometry).toEqual({center:12,bodyTop:'24px'});
    }
    await enterScan(input,'0012345678901');
    const name=await card.locator('#lastScannedName').boundingBox();
    const sku=await card.locator('#lastScannedSku').boundingBox();
    const quantity=card.locator('#lastScannedProgress');
    await expect(quantity).toHaveText(/1\s*\/\s*3 EA/);
    const band=await quantity.boundingBox();
    if(viewport.width<=760){
      expect(sku.y+sku.height).toBeLessThanOrEqual(name.y);
      expect(name.y+name.height).toBeLessThanOrEqual(band.y);
    }else{
      expect(name.y+name.height).toBeLessThan(sku.y);
      expect(sku.y+sku.height).toBeLessThan(band.y);
    }
    expect(await input.boundingBox()).toEqual(scanBox);
    await page.locator('#undo').click();
    await expect(card.locator('.last-scanned-empty')).toBeVisible();
  });
}
