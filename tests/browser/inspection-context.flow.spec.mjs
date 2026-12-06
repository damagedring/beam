import { expect } from '@playwright/test';
import { test, returnsInspection, loadCartons, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.describe('inspection context on touch', () => {
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 test('shows the store and order scope before opening the detail and swipes live order comparisons', async ({beam:page},info)=>{
  await returnsInspection(page);
  const nav=page.locator('#beamContextToggle'), context=page.locator('#beamContextPanel');
  await expect(page.locator('#beamWorkName')).toBeVisible();
  await expect(page.locator('.inspection-party-pair #orderTabs [aria-current=true]')).toBeVisible();
  await nav.tap();
  await expect(context).toContainText('오더 전체 검수');
  await nav.press('Escape');
  await expect(context).toBeHidden();
  await expect(nav).toBeFocused();
  await enterScan(page.locator('#barcode'),'0012345678901');
  const deck=page.locator('#beamTerminal .inspection-ledger-deck');
  const recent=deck.locator('#scanActivitySection'), result=deck.locator('#results');
  await expect(deck.locator(':scope > .inspection-glass-ledger')).toHaveCount(2);
  await expect(deck).toHaveCSS('scroll-snap-type','x mandatory');
  await expect(recent).toHaveCSS('scroll-snap-align','start');
  await expect(recent.locator('.sheet-row').first()).toHaveCSS('display','grid');
  await expect(result.locator('tbody tr')).toHaveCount(2);
  await expect(result.locator('tbody tr').first()).toHaveCSS('scroll-snap-align','none');
  await deck.scrollIntoViewIfNeeded();
  const bounds=await deck.boundingBox(), y=Math.round(bounds.y+64);
  const touch=await page.context().newCDPSession(page);
  const swipe=(from,direction)=>touch.send('Input.synthesizeScrollGesture',{
    x:Math.round(bounds.x+from*bounds.width),y,xDistance:direction*Math.round(bounds.width*.68),yDistance:0,gestureSourceType:'touch',speed:500,preventFling:true,
  });
  await page.screenshot({path:info.outputPath('recent-ledger.png')});
  await swipe(.8,-1);
  await expect.poll(()=>deck.evaluate(element=>element.scrollLeft)).toBeGreaterThan(200);
  await expect(result.locator('[data-comparison-label=실물]').first()).toHaveText('1');
  await expect.poll(()=>result.locator('.comparison-ledger').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await page.screenshot({path:info.outputPath('comparison-ledger.png')});
  await swipe(.2,1);
  await expect.poll(()=>deck.evaluate(el=>el.scrollLeft)).toBe(0);
  await expect(recent.locator('.sheet-row')).toHaveCount(1);
  await expect(page.locator('#barcode')).toHaveCSS('border-radius','999px');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 });
 test('opens outbound order totals without hiding the current store or changing box scan counts',async({beam:page})=>{
  await loadCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const nav=page.locator('#beamContextToggle');
  await expect(page.locator('#cartonInspectionTitle')).toBeVisible();
  await expect(page.locator('.inspection-party-pair #cartonScopeCapsule')).toBeVisible();
  await nav.tap();
  await expect(page.locator('#outboundOrderQuantity')).toBeVisible();
  await nav.press('Escape');
  await expect(nav).toBeFocused();
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await expect(page.locator('#cartonLastItem')).toBeVisible();
  await expect(page.locator('#cartonWorkspace')).toHaveAttribute('data-stage','inspection');
 });
});
