import { expect } from '@playwright/test';
import { goBeamHome, chooseInventoryScope, chooseOutboundCarton, enterScan, openCartons, test } from './beam-fixture.mjs';
import { annexMapping, chooseReferenceFile, combinedWorkbook, expectImported, mapConfirm, mapWorkbook, referenceSettings } from './reference-fixture.mjs';

const operationWorkbook=combinedWorkbook({
  name:'operational-overlap-raw.xlsx',
  picking:[
    ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store'],
    ['OUT-OVERLAP','0007','0001234567890','SKU-A','Fictional jacket','3','Gamma Annex'],
  ],
  inventory:[
    ['Location','Carton ID','Product Barcode','SKU','Product Name','Quantity'],
    ['ZONE-01','0007','0001234567890','SKU-A','Fictional jacket','1'],
    ['ZONE-01','0007','0001234567891','SKU-B','Fictional scarf','2'],
    ['ZONE-01','0008','0001234567892','SKU-C','Fictional vest','4'],
    ['ZONE-01','7','0001234567892','SKU-C','Fictional vest','6'],
    ['ZONE-02','0007','0001234567890','SKU-A','Fictional jacket','5'],
    ['ZONE-02','0099','0001234567892','SKU-C','Fictional vest','8'],
  ],
});

async function importOperationWorkbook(page,workbook=operationWorkbook) {
  await page.getByRole('button',{name:/Returns/}).click();
  await chooseReferenceFile(page,await referenceSettings(page),workbook);
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  await expectImported(page);
}

test('UX-02 RAW name is present in Reference Data and absent at operational depths', async ({beam:page}) => {
  await importOperationWorkbook(page);
  const noFilename=async()=>expect(page.getByText(operationWorkbook.name,{exact:false}).filter({visible:true})).toHaveCount(0);
  const settings=await referenceSettings(page);
  await expect(settings.locator('[data-reference-kind=raw] strong')).toHaveText(operationWorkbook.name);
  await settings.getByRole('button',{name:'닫기',exact:true}).click();
  await noFilename();

  const query=page.locator('#beamQuery');
  await query.fill('Gamma Annex');
  await expect(page.getByRole('button',{name:/Gamma Annex · 주문 1/})).toBeVisible();
  await noFilename();
  await query.fill('1234567890');
  await query.press('Enter');
  await expect(page.locator('#barcode')).toBeEnabled();
  await noFilename();

  await goBeamHome(page);
  await openCartons(page,'Outbound');
  await expect(page.locator('#cartonSource')).toBeEmpty();
  await noFilename();
  const outbound=page.locator('#cartonQuery');
  await outbound.fill('OUT-OVERLAP');
  await outbound.press('Enter');
  await expect(page.locator('.outbound-ticket-dialog')).toBeVisible();
  await noFilename();
  await page.keyboard.press('Escape');
  await chooseOutboundCarton(page,'OUT-OVERLAP','0007');
  await expect(page.locator('#cartonCurrent')).toBeVisible();
  await noFilename();

  await goBeamHome(page);
  await openCartons(page,'Inventory');
  await expect(page.locator('#cartonSource')).toBeEmpty();
  await noFilename();
  await outbound.fill('ZONE-01');
  await outbound.press('Enter');
  await page.locator('#cartonBoxQuery').fill('0007');
  await page.locator('#cartonBoxQuery').press('Enter');
  await expect(page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]')).toContainText('0007');
  await noFilename();
  await chooseInventoryScope(page,'ZONE-01','0007');
  await expect(page.locator('#cartonCurrent')).toBeVisible();
  await noFilename();

  await goBeamHome(page);
  const homeChoice=page.locator('.beam-home-word[aria-current=true]');
  await homeChoice.press('ArrowRight');
  await homeChoice.press('ArrowRight');
  await expect(homeChoice).toHaveAttribute('id','beamHomeInbound');
  await homeChoice.press('Enter');
  await expect(page.locator('#beamHome')).toBeVisible();
  await expect(page.locator('#beamHomeInboundHint')).toHaveText('준비 중');
  await noFilename();
});

test('UX-05/06/07/17/18/20 Inventory selects exact scopes and keeps separate count work', async ({beam:page},info) => {
  await page.setViewportSize({width:1120,height:760});
  await importOperationWorkbook(page);
  await goBeamHome(page);
  await openCartons(page,'Inventory');
  const query=page.getByRole('searchbox',{name:'Location',exact:true});
  const carton=page.getByRole('searchbox',{name:'박스 라벨',exact:true});
  const result=page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]');
  const inspection=page.locator('#cartonInspection');
  const title=page.locator('#cartonInspectionTitle');
  const scope=page.locator('#cartonCurrent');
  const count=page.locator('#cartonCount');
  const scan=page.locator('#cartonScan');
  const back=page.getByRole('button',{name:'재고 검색으로 돌아가기'});
  const heading=/location (실사|verification)/i;

  await expect(query).toHaveAttribute('placeholder','Location');
  await expect(carton).toHaveCount(0);
  await expect(result).toBeVisible();
  await expect(result).toHaveAccessibleName(/ZONE-01.*Location 전체/);
  await expect(inspection).toBeHidden();
  await expect(page.locator('#cartonTitle')).toHaveText('재고 검색');
  await query.fill('ZONE-');
  await query.press('Enter');
  await expect(carton).toHaveCount(0);
  await expect(page.locator('#cartonSearchNote')).toContainText('Location 한 곳');
  await query.fill('ZONE-01');
  await query.press('Enter');
  await expect(carton).toHaveAttribute('placeholder','박스 라벨 (선택)');
  await expect(carton).toBeFocused();
  await expect(result).toBeHidden();
  await carton.fill('0099');
  await carton.press('Enter');
  await expect(inspection).toBeHidden();
  await expect(page.locator('#outboundReceiptHost')).toBeHidden();
  await expect(page.locator('#cartonSearchNote')).toContainText('일치하는 박스가 없어요');

  await carton.fill('000');
  await expect(result).toBeHidden();
  await carton.press('Enter');
  await expect(inspection).toBeHidden();
  await expect(result).toBeFocused();
  await expect(result).toHaveAccessibleName(/ZONE-01.*일치하는 박스 2개/);
  await expect(result).toContainText('7 EA');
  await expect(page.locator('#outboundReceiptHost .outbound-activate')).toHaveText('검수할 박스 선택');
  await result.press('Enter');
  const chooser=page.locator('#outboundReceiptHost .outbound-ticket-dialog');
  const stubs=chooser.locator('.outbound-carton');
  await expect(chooser).toBeVisible();
  await expect(stubs).toHaveCount(2);
  await expect(stubs.nth(0)).toHaveAccessibleName(/0007.*3 EA/);
  await expect(stubs.nth(1)).toHaveAccessibleName(/0008.*4 EA/);
  await expect(stubs.nth(0)).toBeFocused();
  await expect(inspection).toBeHidden();
  await stubs.nth(0).press('ArrowDown');
  await expect(stubs.nth(1)).toBeFocused();
  await stubs.nth(1).press('Enter');
  await expect(chooser).toBeHidden();
  await expect(scope).toHaveText('0008');
  await expect(count).toContainText('0 / 4');
  await back.click();

  await carton.fill('0007');
  expect(await carton.evaluate(node=>node.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true})))).toBe(false);
  await expect(result).toBeHidden();
  await carton.press('Enter');
  await expect(result).toHaveAccessibleName(/ZONE-01.*0007/);
  await expect(result).toContainText('3 EA');
  await expect(result.locator('.inventory-paper-edge')).toBeVisible();
  await expect(page.locator('#cartonSearchNote')).toHaveText('일치하는 박스 1개');
  await expect(inspection).toBeHidden();
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:info.outputPath('inventory-desktop-light-search.png')});
  await page.locator('#theme').click();
  await page.screenshot({path:info.outputPath('inventory-desktop-dark-search.png')});
  await result.press('Enter');
  await expect(title).toBeVisible();
  await expect(title).toHaveText('ZONE-01');
  await expect(scope).toBeVisible();
  await expect(scope).toHaveText('0007');
  await expect(page.locator('#cartonSheet .inspection-sheet-tab')).toHaveCount(0);
  await expect(query).toBeHidden();
  await expect(count).toContainText('0 / 3');
  await enterScan(scan,'0001234567890');
  await expect(count).toContainText('1 / 3');
  await expect(title).toBeVisible();
  await expect(scope).toBeVisible();
  await expect(page.locator('#cartonHistory tbody tr')).toHaveCount(1);
  await page.screenshot({path:info.outputPath('inventory-desktop-dark-inspection.png')});
  await page.locator('#theme').click();
  await page.screenshot({path:info.outputPath('inventory-desktop-light-inspection.png')});

  await back.click();
  await expect(result).toBeFocused();
  await expect(query).toHaveValue('ZONE-01');
  await expect(carton).toHaveValue('0007');
  await chooseInventoryScope(page,'ZONE-02','0007');
  await expect(count).toContainText('0 / 5');
  await expect(title).toHaveText('ZONE-02');
  await enterScan(scan,'0001234567890');
  await expect(count).toContainText('1 / 5');
  await chooseInventoryScope(page,'ZONE-01','7');
  await expect(count).toContainText('0 / 6');
  await back.click();
  await query.fill('ZONE-01');
  await expect(carton).toHaveCount(0);
  await query.press('Enter');
  await expect(carton).toHaveValue('');
  await carton.press('Enter');
  await expect(result).toHaveAccessibleName(/ZONE-01.*Location 전체/);
  await expect(inspection).toBeHidden();
  await result.press('Enter');
  await expect(count).toContainText('1 / 13');
  await expect(scan).toBeDisabled();
  await chooseInventoryScope(page,'ZONE-01','0007');
  await expect(count).toContainText('1 / 3');
  await page.locator('#cartonUndo').click();
  await expect(count).toContainText('0 / 3');
  await chooseInventoryScope(page,'ZONE-02','0007');
  await expect(count).toContainText('1 / 5');
});

test.describe('Inventory touch layout', () => {
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});

  test('UX-26/28 Inventory search and inspection show the same scope in both themes', async ({beam:page},info) => {
    await importOperationWorkbook(page);
    await goBeamHome(page, 'tap');
    await openCartons(page,'Inventory');
    const query=page.getByRole('searchbox',{name:'Location',exact:true});
    const carton=page.getByRole('searchbox',{name:'박스 라벨',exact:true});
    const receipt=page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]');
    const title=page.locator('#cartonInspectionTitle');
    const scope=page.locator('#cartonCurrent');
    const theme=page.locator('#theme');
    await expect(query).not.toBeFocused();
    await expect(carton).toBeHidden();
    await expect(receipt).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:info.outputPath('inventory-phone-location-only.png')});
    await expect(page.locator('#cartonFind').getByText(/location (실사|verification)/i)).toHaveCount(0);
    await query.tap();
    await expect(query).toBeFocused();
    await query.fill('ZONE-02');
    await query.press('Enter');
    await expect(carton).toBeFocused();
    await expect(receipt).toBeHidden();
    await page.screenshot({path:info.outputPath('inventory-phone-carton-step.png')});
    await carton.fill('0007');
    await carton.press('Enter');
    await expect(receipt).toContainText('5 EA');
    const primary=await query.boundingBox(),secondary=await carton.boundingBox();
    expect(primary.y).toBe(secondary.y);
    expect(primary.x+primary.width).toBeLessThan(secondary.x);
    expect(primary.width).toBeGreaterThan(secondary.width);
    expect(secondary.x+secondary.width).toBeLessThanOrEqual(390);
    await expect(query).toHaveCSS('padding-inline-start','36px');
    await expect(query).toHaveCSS('border-radius','999px');
    await expect(carton).toHaveCSS('border-radius','999px');
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:info.outputPath('inventory-phone-light-search.png')});
    await theme.tap();
    await page.screenshot({path:info.outputPath('inventory-phone-dark-search.png')});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.getByRole('button',{name:'이 박스 검수',exact:true}).tap();
    await expect(page.locator('#cartonScan')).not.toBeFocused();
    await expect(title).toBeInViewport();
    await expect(title).toHaveText('ZONE-02');
    await expect(scope).toBeInViewport();
    await expect(scope).toHaveText('0007');
    await enterScan(page.locator('#cartonScan'),'0001234567890');
    await expect(title).toBeInViewport();
    await expect(scope).toBeInViewport();
    await expect(page.locator('#cartonCount')).toContainText('1 / 5');
    await expect(page.locator('#cartonSheet .inspection-sheet-tab')).toHaveCount(0);
    await page.screenshot({path:info.outputPath('inventory-phone-dark-inspection.png')});
    await theme.tap();
    await page.screenshot({path:info.outputPath('inventory-phone-light-inspection.png')});
    await page.getByRole('button',{name:'재고 검색으로 돌아가기'}).tap();
    await expect(query).not.toBeFocused();
    await expect(carton).not.toBeFocused();
    await expect(receipt).toBeVisible();
  });
});


test('single RAW location shows its whole-location slip before any typing',async({beam:page})=>{
 const oneLocation=combinedWorkbook({inventory:[
  ['Location','Carton ID','Product Barcode','SKU','Product Name','Quantity'],
  ['RACK-ONE','0007','0001234567890','SKU-A','Fictional jacket','2'],
  ['RACK-ONE','0008','0001234567891','SKU-B','Fictional scarf','3'],
 ]});
 await importOperationWorkbook(page,oneLocation);
 await goBeamHome(page);
 await openCartons(page,'Inventory');
 const paper=page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]');
 await expect(paper).toHaveAccessibleName(/RACK-ONE.*Location 전체/);
 await expect(paper).toContainText('5 EA');
 await expect(page.locator('#cartonBoxQuery')).toBeHidden();
 await expect(page.locator('#cartonInspection')).toBeHidden();
 await paper.press('Enter');
 await expect(page.locator('#cartonInspectionTitle')).toHaveText('RACK-ONE');
 await expect(page.locator('#cartonCount')).toContainText('0 / 5');
});

for (const mobile of [false,true]) {
 test.describe(mobile?'touch folder shortcuts':'mouse and keyboard folder shortcuts',()=>{
  test.use(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{});
  test('opens an exact carton from the current Location folder',async({beam:page},info)=>{
   await importOperationWorkbook(page);
   await goBeamHome(page);
   await openCartons(page,'Inventory');
   await expect(page.getByRole('button',{name:'기준 파일 연결',exact:true})).toHaveCount(0);
   await expect(page.locator('#fileMenuButton')).toBeVisible();
   const folder=page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]');
   const shortcuts=page.getByRole('group',{name:'이 로케이션의 박스'});
   const target=shortcuts.getByRole('button',{name:'0008 · 박스 검수',exact:true});
   const inspection=page.locator('#cartonInspection');
   await expect(folder).toHaveAccessibleName(/ZONE-01.*Location 전체/);
   await expect(shortcuts).toBeHidden();
   if(mobile) await folder.tap(); else await folder.hover({position:{x:24,y:100}});
   await expect(shortcuts).toBeVisible();
   await expect(shortcuts.getByRole('button').filter({visible:true})).toHaveCount(3);
   await expect(shortcuts.getByText('0099',{exact:true})).toHaveCount(0);
   await expect(inspection).toBeHidden();
   const [rail,counter]=await Promise.all([shortcuts.boundingBox(),folder.locator('.beam-file-position').boundingBox()]);
   expect(rail.y+rail.height).toBeLessThanOrEqual(counter.y+2);
   await page.screenshot({path:info.outputPath('inventory-folder-shortcuts.png')});
   if(mobile) await target.tap(); else{
    await target.hover();
    await expect(shortcuts).toBeVisible();
    await target.click();
   }
   await expect(page.locator('#cartonInspectionTitle')).toHaveText('ZONE-01');
   await expect(page.locator('#cartonCurrent')).toHaveText('0008');
   await expect(page.locator('#cartonCount')).toContainText('0 / 4');
   await page.getByRole('button',{name:'재고 검색으로 돌아가기'}).click();
   await expect(folder).toHaveAccessibleName(/ZONE-01.*Location 전체/);
   if(!mobile) {
    await page.mouse.move(10,10);
    await folder.press('Tab');
    await expect(shortcuts.getByRole('button').first()).toBeFocused();
   }
   await page.getByRole('button',{name:'파일 열기',exact:true}).click();
   await page.getByRole('button',{name:'Location 전체 검수',exact:true}).click();
   await expect(page.locator('#cartonCount')).toContainText('0 / 13');
  });
 });
}
