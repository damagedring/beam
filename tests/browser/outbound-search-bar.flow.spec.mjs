import { expect } from '@playwright/test';
import { loadCartons, test } from './beam-fixture.mjs';

test('UX-18 Outbound search keeps both controls in one row and never places carton slips below the wheel', async ({beam:page})=>{
 await loadCartons(page,'Outbound');
 const modes=page.locator('#outboundSearchModes'),query=page.locator('#cartonQuery');
 const icon=page.locator('#cartonSearchForm .carton-search-icon'),center=page.locator('.outbound-reel-card[data-center=true]');
 const join=page.locator('#cartonSearchForm .beam-search-join');
 await expect(join).toHaveCSS('pointer-events','none');
 await query.focus();
 await expect(query).toHaveCSS('outline-style','none');
 const host=page.locator('#outboundReceiptHost'), dialog=host.locator('.outbound-ticket-dialog');
 for(const width of [320,390,1200]){
  await page.setViewportSize({width,height:850});
  const [left,right,glyph]=await Promise.all([modes.boundingBox(),query.boundingBox(),icon.boundingBox()]);
  const bridge=await join.boundingBox();
  expect(left.x+left.width).toBeLessThan(right.x);
  expect(bridge.x).toBeLessThan(left.x+left.width);
  expect(bridge.x+bridge.width).toBeGreaterThan(right.x);
  expect(Math.abs(left.y+left.height/2-right.y-right.height/2)).toBeLessThan(3);
  expect(glyph.x).toBeGreaterThan(right.x);
  expect(glyph.x+glyph.width).toBeLessThan(right.x+right.width);
  expect(right.x+right.width).toBeLessThanOrEqual(width);
  const searchButton=modes.locator('[data-outbound-kind=single]');
  await expect(searchButton).toHaveCSS('white-space','nowrap');
  expect(await searchButton.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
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
