import { expect } from '@playwright/test';
import { chooseInventoryScope, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const openName=/최근 입력 사이드바 열기|Open recent input sidebar/;
const closeName=/최근 입력 사이드바 닫기|Close recent input sidebar/;
const tools=['#availabilityToggle','#theme','#fileMenuButton'];
const positions=page=>Promise.all(tools.map(id=>page.locator(id).boundingBox()));

for(const width of [1440,390]){
 test('UX-49 recent input drawer preserves the live ASN console at '+width,async ({beam:page},info)=>{
  await page.setViewportSize({width,height:900});
  await returnsInspection(page,{singleOrder:true});
  const scan=page.locator('#barcode');
  const open=page.getByRole('button',{name:openName});
  const close=page.getByRole('button',{name:closeName});
  const prior=await positions(page);
  await open.click();
  const panel=page.locator('[data-recent-drawer-open]');
  await expect(panel).toBeVisible();
  await expect(close).toBeFocused();
  await expect(panel.locator('[data-sequence-row]')).toHaveCount(0);
  const box=await panel.boundingBox();
  expect(box.x+box.width).toBeCloseTo(width,0);
  const after=await positions(page);
  after.forEach(({x,width:w},i)=>{
   expect(x).toBeLessThan(prior[i].x);
   if(width>1060)expect(x+w).toBeLessThan(box.x);
   else expect(after[i].y+after[i].height).toBeLessThan(box.y);
  });
  const overlap=await close.evaluate(node=>{
   const {x,y,width,height}=node.getBoundingClientRect();
   return node.contains(document.elementFromPoint(x+width/2,y+height/2));
  });
  expect(overlap).toBe(true);
  await scan.click();
  await enterScan(scan,'0012345678901');
  await enterScan(scan,'unverified-example');
  await expect(panel.locator('[data-sequence-row]')).toHaveCount(2);
  await expect(panel.locator('.inspection-sequence-time time')).toHaveCount(2);
  if(width<761){
   await expect.poll(async()=>{
    const readout=await page.locator('#lastScanned').boundingBox();
    return (await panel.boundingBox()).y-readout.y-readout.height;
   }).toBeGreaterThanOrEqual(4);
  }
  const last=panel.locator('[data-scan-ordinal="2"]');
  await last.press('ArrowUp');
  await expect(panel.locator('[data-scan-ordinal="1"]')).toBeFocused();
  await expect(page.locator('.last-scanned-ordinal')).toHaveText('#1');
  await page.screenshot({path:info.outputPath('drawer-light.png')});
  await page.locator('#theme').click();
  await expect(panel).toBeVisible();
  await page.screenshot({path:info.outputPath('drawer-dark.png')});
  await close.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(open).toBeFocused();
  const restored=await positions(page);
  restored.forEach(({x},i)=>expect(x).toBeCloseTo(prior[i].x,0));
  await enterScan(scan,'0012345678901');
  await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(3);
  await open.click();
  await page.locator('#fileMenuButton').click();
  await expect(page.locator('#fileMenuPanel')).toBeVisible();
  await expect(panel).toHaveCount(0);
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
