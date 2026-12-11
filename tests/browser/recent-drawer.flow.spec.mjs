import { expect } from '@playwright/test';
import { chooseInventoryScope, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const openName=/최근 입력 사이드바 열기|Open recent input sidebar/;
const closeName=/최근 입력 사이드바 닫기|Close recent input sidebar/;
const tools=['#availabilityToggle','#theme','#fileMenuButton'];
const positions=page=>Promise.all(tools.map(id=>page.locator(id).boundingBox()));

for(const width of [1440,390,320]){
 test.describe('inline Returns at '+width,()=>{
  test.use({viewport:{width,height:844},isMobile:width<761,hasTouch:width<761});
  test('keeps recent inputs in the work layout, full history separate, and scope controls unchanged',async({beam:page},info)=>{
   await page.emulateMedia({reducedMotion:'reduce'});
   await returnsInspection(page,{singleOrder:true});
   const scan=page.locator('#barcode'), panel=page.locator('#scanActivitySection');
   const readout=page.locator('#lastScanned'), rows=panel.locator('[data-sequence-row]');
   await expect(panel).toBeVisible();
   await expect(page.getByRole('button',{name:openName})).toHaveCount(0);
   await expect(panel).not.toHaveAttribute('popover');
   await expect(panel.locator('h2')).toHaveText('Recent Input');
   const prior=await positions(page);
   await page.locator('#lastScanned').scrollIntoViewIfNeeded();
   for(let i=0;i<6;i++)await enterScan(scan,'0012345678901');
   const wanted=width>1060?['1','2','3','4','5','→6']:['2','3','4','5','→6'];
   await expect(rows).toHaveCount(wanted.length);
   await expect(rows.locator('time')).toHaveCount(wanted.length);
   expect(await rows.locator('time').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13);
   await expect(rows.locator('.inspection-scan-ordinal')).toHaveText(wanted);
   if(width>1060){
    const flagged=rows.last();
    await expect(flagged.locator('[data-cell-state=excess]')).toBeVisible();
    const paint=await flagged.evaluate(el=>[getComputedStyle(el).backgroundColor,...[...el.cells].map(cell=>getComputedStyle(cell).backgroundColor)]);
    expect(paint[0]).not.toBe('rgba(0, 0, 0, 0)');
    expect(paint.slice(1)).toEqual(paint.slice(1).map(()=> 'rgba(0, 0, 0, 0)'));
   }
   const last=panel.locator('[aria-current=true]');
   await expect(last).toContainText('6');
   const box=await panel.boundingBox(), item=await readout.boundingBox();
   if(width>1060){expect(box.x).toBeGreaterThan(item.x+item.width);expect(box.width).toBeGreaterThan(395);}
   else expect(box.y).toBeGreaterThanOrEqual(item.y+item.height-2);
   expect(box.x+box.width).toBeLessThanOrEqual(width);
   expect(await panel.evaluate(p=>p.scrollWidth)).toBeLessThanOrEqual(await panel.evaluate(p=>p.clientWidth)+1);
   expect(await page.locator('#scanform').evaluate(el=>el.getBoundingClientRect().bottom)).toBeLessThan(844);
   await last.press('ArrowUp');
   await expect(last).toBeFocused();
   await expect(page.locator('.last-scanned-ordinal')).toHaveText('#5');
   await expect(page.locator('#scanActivity')).toHaveCount(1);
   await last.press('End');
   await scan.blur();
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:info.outputPath('recent-light.png')});
   await page.locator('#theme').click();
   await expect(panel).toBeVisible();
   await page.screenshot({path:info.outputPath('recent-dark.png')});
   const after=await positions(page);
   after.forEach(({x},i)=>expect(x).toBeCloseTo(prior[i].x,0));
   await panel.locator('#activityExpand').click();
   await expect(page.locator('#activityDialog')).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(panel.locator('#activityExpand')).toBeFocused();
   await expect(rows).toHaveCount(wanted.length);
  });
 });
}
for(const workflow of ['Outbound','Inventory']){
 test('shared recent drawer on '+workflow,async ({beam:page})=>{
  await loadCartons(page,workflow);
  if(workflow==='Outbound'){
   await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
   await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  }else await chooseInventoryScope(page,'LOC-1');
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await page.getByRole('button',{name:openName}).click();
  await expect(page.locator('[data-recent-drawer-open] .inspection-sequence-time time')).toHaveCount(1);
  await page.getByRole('button',{name:closeName}).click();
  await expect(page.locator('[data-recent-drawer-open]')).toHaveCount(0);
 });
}
