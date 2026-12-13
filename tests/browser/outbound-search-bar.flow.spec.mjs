import { expect } from '@playwright/test';
import { loadCartons, test } from './beam-fixture.mjs';

test('UX-18 Outbound search uses one query control and never places carton slips below the wheel', async ({beam:page})=>{
 await loadCartons(page,'Outbound');
 const modes=page.locator('#outboundSearchModes'),query=page.locator('#cartonQuery');
 const icon=page.locator('#cartonSearchForm .carton-search-icon'),center=page.locator('.outbound-reel-card[data-center=true]');
 const join=page.locator('#cartonSearchForm .beam-search-join');
 await query.focus();
 await expect(query).toHaveCSS('outline-style','none');
 const host=page.locator('#outboundReceiptHost'), dialog=host.locator('.outbound-ticket-dialog');
 for(const width of [320,390,1200]){
  await page.setViewportSize({width,height:850});
  const [right,glyph]=await Promise.all([query.boundingBox(),icon.boundingBox()]);
  await expect(modes).toHaveCount(0);
  await expect(join).toHaveCount(0);
  expect(glyph.x).toBeGreaterThan(right.x);
  expect(glyph.x+glyph.width).toBeLessThan(right.x+right.width);
  expect(right.x+right.width).toBeLessThanOrEqual(width);
  const neighbor=host.locator('.outbound-reel-card[data-center=false] .beam-file-caption strong').first();
  if(await neighbor.count()){
   await expect(neighbor).toBeVisible();
   expect(await neighbor.evaluate(n=>getComputedStyle(n).color)).not.toBe(
    await center.locator('.beam-file-caption strong').evaluate(n=>getComputedStyle(n).color));
  }
  const paper=await center.locator('.beam-file-paper .outbound-paper').boundingBox();
  expect(paper.y).toBeGreaterThan(right.y+right.height);
 }
 await expect(page.locator('#cartonSearchButton')).toBeHidden();
 await expect(center).toBeVisible();
 await expect(host.locator('.outbound-carton')).toHaveCount(0);
 await query.fill('OUT-1');
 await query.press('Enter');
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('.outbound-carton[title="BOX-1"]')).toBeVisible();
 await dialog.getByRole('button',{name:'닫기'}).click();
 await expect(center).toBeFocused();
 await expect(host.locator('.outbound-carton')).toHaveCount(0);
 await query.fill('BOX-2');
 await query.press('Enter');
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-2');
});
