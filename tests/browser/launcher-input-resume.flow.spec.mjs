import {expect} from '@playwright/test';
import {chooseInventoryScope,chooseOutboundCarton,enterScan,loadCartons,openLegacyReturnsSearch,openReturnsFixtureOrder,test} from './beam-fixture.mjs';

const receiptCode='0012345678901';
async function twoStores(page){
 const raw=[['TEST-1','Cry Later 한남','1111-2222-3333'],['TEST-2','Cry Later 홍대','2222-3333-4444']]
  .map(([receipt,seller,returnTracking],n)=>({receipt,seller,returnTracking,external:`REF-${n+1}`,barcode:receiptCode,sku:'SKU-A',name:'Synthetic jacket',qty:8,returnChannel:'b2b'}));
 await page.locator('#backup').setInputFiles({name:'launcher-typing-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[{sku:'SKU-A',barcode:receiptCode,name:'Synthetic jacket'}],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
}
// Genuine hit-testing keeps the tests out of the card/button contents; in the
// active launcher these empty layout pixels are not the <dialog> itself.
async function emptyPoint(page,selector){
 const element=page.locator('#beamCommand '+selector);
 await element.scrollIntoViewIfNeeded();
 return element.evaluate(node=>{
  const r=node.getBoundingClientRect();
  for(let y=Math.ceil(Math.max(r.top,0))+2;y<Math.min(innerHeight,r.bottom)-1;y+=3){
   for(let x=Math.ceil(Math.max(r.left,0))+2;x<Math.min(innerWidth,r.right)-1;x+=5){
    if(document.elementFromPoint(x,y)===node)return {x,y};
   }
  }
  throw Error('No genuine empty area of '+node.className);
 });
}
const launcher=page=>page.locator('#beamCommand');
const query=page=>launcher(page).locator('#beamCommandValue');
const selectedReturn=page=>launcher(page).locator('.launcher-return-card[data-center=true]');
const selectedCarton=page=>launcher(page).locator('.outbound-reel-card[data-center=true]');

test('receipt selection routes the first typed character, space, and Korean text into a new Returns query',async({beam:page})=>{
 await twoStores(page);
 const scanner=page.locator('#barcode'),ledger=page.locator('#scanActivity .sheet-row'),dialog=launcher(page),field=query(page),selected=selectedReturn(page);
 await enterScan(scanner,receiptCode);await expect(ledger).toHaveCount(1);
 await page.locator('#scanform [data-launch-anchor]').click();
 await enterScan(field,'Cry');await expect(selected).toBeFocused();
 const first=await selected.getAttribute('aria-label');
 await page.keyboard.press('ArrowRight');await expect(selected).toBeFocused();await expect(selected).not.toHaveAttribute('aria-label',first);
 await page.keyboard.press('Space');
 await expect(field).toBeFocused();await expect(field).toHaveValue(' ');await expect(dialog).toBeVisible();await expect(ledger).toHaveCount(1);
 await enterScan(field,'Cry');await expect(selected).toBeFocused();
 await page.keyboard.press('Shift+C');await page.keyboard.type('ry Later ');await page.keyboard.insertText('한남');
 await expect(field).toBeFocused();await expect(field).toHaveValue('Cry Later 한남');
 await expect(dialog).toBeVisible();await expect(ledger).toHaveCount(1);await expect(scanner).toHaveValue('');
 await page.keyboard.press('Enter');await expect(selected).toBeFocused();await expect(selected).toContainText('Cry Later 한남');
 await page.keyboard.press('Enter');await expect(dialog).toBeHidden();await expect(scanner).toBeFocused();await expect(ledger).toHaveCount(1);
});

test('IME initiation follows focused receipt into the query and Enter only acts after composition commits',async({beam:page})=>{
 await twoStores(page);
 const dialog=launcher(page),field=query(page),selected=selectedReturn(page);
 await page.locator('#scanform [data-launch-anchor]').click();await enterScan(field,'Cry');await expect(selected).toBeFocused();
 // Process is the platform key that begins composition. Chromium CDP then
 // exercises an actual composition in the newly focused editable element.
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Process',windowsVirtualKeyCode:229});
 await expect(field).toBeFocused();
 await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
 await field.dispatchEvent('keydown',{key:'Enter',keyCode:229,isComposing:true});
 await expect(dialog).toBeVisible();
 await cdp.send('Input.insertText',{text:'한남'});
 await expect(field).toHaveValue('한남');
 await page.keyboard.press('Enter');await expect(selected).toBeFocused();await expect(selected).toContainText('Cry Later 한남');
 await page.keyboard.press('Enter');await expect(dialog).toBeHidden();
 await expect(page.locator('#barcode')).toBeFocused();await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(0);
});

for(const mode of ['Outbound','Inventory'])test(`${mode} receipt typing retains the exact active scope and the scanner on empty background dismissal`,async({beam:page})=>{
 await loadCartons(page,mode);
 if(mode==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');else await chooseInventoryScope(page,'LOC-1','BOX-1');
 const scanner=page.locator('#cartonScan'),count=page.locator('#cartonScanSequence [aria-current=true]'),dialog=launcher(page),field=query(page),selected=selectedCarton(page);
 const title=await page.locator('#cartonInspectionTitle').textContent(),scope=await page.locator('#cartonCurrent').textContent();
 await enterScan(scanner,'0001234567890');await expect(count).toHaveText('1');
 await page.locator('#cartonScanForm [data-launch-anchor]').click();
 if(mode==='Outbound'){
  await enterScan(field,'OUT-1');
  const slip=dialog.locator('.outbound-carton').first();
  await expect(slip).toBeFocused();
  await page.keyboard.press('N');await page.keyboard.type('ew order');
  await expect(field).toHaveValue('New order');await expect(field).toBeFocused();
  await expect(dialog.locator('.launcher-inline-paper')).toHaveCount(0);
  await expect(count).toHaveText('1');
  await enterScan(field,'0001234567890');
 }
 else {await enterScan(field,'LOC-1');await page.locator('#beamCommandBox').press('Enter');}
 await expect(selected).toBeFocused();
 await page.keyboard.press('Space');await expect(field).toHaveValue(' ');await expect(field).toBeFocused();
 await page.keyboard.type('new search');await expect(field).toHaveValue(' new search');await expect(count).toHaveText('1');
 await field.click();await expect(dialog).toBeVisible();
 await dialog.locator('#beamCommandChoose').click();await expect(dialog.locator('#beamCommandChoices')).toBeVisible();
 await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
 const point=await emptyPoint(page,'.beam-home-recent-heading');
 // A press-and-drag into another part of the background is not a click.
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+30,point.y);await page.mouse.up();
 await expect(dialog).toBeVisible();
 await page.mouse.click(point.x,point.y);await expect(dialog).toBeHidden();await expect(scanner).toBeFocused();
 await expect(page.locator('#cartonInspectionTitle')).toHaveText(title);await expect(page.locator('#cartonCurrent')).toHaveText(scope);
 await expect(count).toHaveText('1');await expect(scanner).toHaveValue('');
});

test('empty launcher hero click restores unsubmitted Returns input without activating any control',async({beam:page})=>{
 await twoStores(page);
 const scanner=page.locator('#barcode'),dialog=launcher(page);
 await enterScan(scanner,receiptCode);await scanner.fill('pending-scan');
 await page.locator('#beamBack').click();await expect(dialog).toBeVisible();
 await query(page).click();await expect(dialog).toBeVisible();
 const point=await emptyPoint(page,'.beam-home-hero');await page.mouse.click(point.x,point.y);
 await expect(dialog).toBeHidden();await expect(scanner).toBeFocused();await expect(scanner).toHaveValue('pending-scan');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(1);
});

test.describe('touch launcher background',()=>{
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844},colorScheme:'dark'});
 test('empty recent heading tap resumes the same Returns scan; inline Home remains open',async({beam:page})=>{
  const dialog=launcher(page);
  const home=page.locator('#beamHome');await expect(home).toBeVisible();
  const point=await home.locator('.beam-home-recent-heading').evaluate(node=>{
   const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
  });
  await page.touchscreen.tap(point.x,point.y);await expect(dialog).toBeVisible();
  await twoStores(page);
  const scanner=page.locator('#barcode');await enterScan(scanner,receiptCode);await scanner.fill('pending-scan');
  await page.locator('#scanform [data-launch-anchor]').tap();await expect(dialog).toBeVisible();
  await query(page).tap();await expect(dialog).toBeVisible();
  const gap=await emptyPoint(page,'.beam-home-recent-heading');await page.touchscreen.tap(gap.x,gap.y);
  await expect(dialog).toBeHidden();await expect(scanner).toBeFocused();await expect(scanner).toHaveValue('pending-scan');
  await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(1);
 });
});

test('blind physical inspection keeps its grade, accepted history and scanner during launcher dismissal',async({beam:page})=>{
 await twoStores(page);await openLegacyReturnsSearch(page);
 await page.locator('#physicalReturnsLaunch').click();await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('Cry Later 한남');
 await page.getByRole('button',{name:'Cry Later 한남',exact:true}).click();
 await page.locator('#physicalWaybill').fill('9999000012345678');
 await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
 await expect(page.locator('#physicalActive')).toBeVisible();
 await page.locator('#physicalAddGrade').click();await page.locator('#physicalCondition').selectOption('SELLABLE');
 await page.locator('#physicalGrade').fill('TEST-A');await page.locator('#physicalGradeForm button').click();
 const scan=page.locator('#physicalScan');await enterScan(scan,receiptCode);
 const quantity=page.locator('#physicalTotal');await expect(quantity).toContainText('1');await scan.fill('pending');
 await page.locator('#physicalScanForm [data-launch-anchor]').click();await expect(launcher(page)).toBeVisible();
 const point=await emptyPoint(page,'.beam-home-recent-heading');await page.mouse.click(point.x,point.y);
 await expect(launcher(page)).toBeHidden();await expect(scan).toBeFocused();await expect(scan).toHaveValue('pending');
 await expect(quantity).toContainText('1');await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText('TEST-A');
});
