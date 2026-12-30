import { expect } from '@playwright/test';
import {chooseOutboundCarton,chooseInventoryScope,enterScan,goBeamHome,loadCartons,openCartons,test} from './beam-fixture.mjs';
import {annexMapping,chooseReferenceFile,combinedWorkbook,expectImported,mapConfirm,mapWorkbook,referenceSettings} from './reference-fixture.mjs';
import {cartonEvidenceWorkbook} from '../fixtures/carton-evidence-workbook.mjs';

async function inspectLedger(page){
 const rows=page.locator('#cartonHistory tr[data-sequence-row]');
 await expect(rows.last()).toBeVisible();
 for(const row of await rows.all()){
 const geometry=await row.evaluate(el=>{
  const r=node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,right:b.right}};
  const name=el.querySelector('.sheet-name');const product=name.querySelector('.product-name-inline');
  const qty=el.querySelector('.sheet-qty'),time=el.querySelector('.sheet-time'),status=el.querySelector('.sheet-status');
  return {parent:r(el.closest('#cartonHistory')),row:r(el),name:r(name),product:r(product),qty:r(qty),time:r(time),status:r(status),rowGrid:getComputedStyle(el).gridTemplateColumns,tableDisplay:getComputedStyle(el.closest('table')).display,bodyDisplay:getComputedStyle(el.parentElement).display};
 });
 expect(geometry.row.w,JSON.stringify(geometry)).toBeGreaterThan(geometry.parent.w-100);
 expect(geometry.name.w).toBeGreaterThan(geometry.parent.w>450?150:65);
 expect(geometry.product.w).toBeGreaterThan(geometry.parent.w>450?110:40);
 expect(geometry.product.h).toBeLessThan(120);
 expect(geometry.name.right).toBeLessThanOrEqual(geometry.qty.x+1);
 expect(geometry.qty.right).toBeLessThanOrEqual(geometry.time.x+1);
 expect(geometry.time.right).toBeLessThanOrEqual(geometry.status.x+1);
 }
}

for(const mode of ['Outbound','Inventory'])for(const width of [1440,2048,390]){
 test(`${mode} recent input keeps readable tracks at ${width}`,async({beam:page},info)=>{
  await page.setViewportSize({width,height:900});
  if(mode==='Outbound'){
   await loadCartons(page,mode,cartonEvidenceWorkbook({pack:4,quantity:7,count:1,name:'Overspan Runner / Black / EU 42'}));
   await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
  }else{
   await loadCartons(page,mode);await chooseInventoryScope(page,'LOC-1','BOX-1');
  }
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await page.screenshot({path:info.outputPath('ledger-light.png')});
  await inspectLedger(page);
  await page.locator('#theme').click();
  await page.screenshot({path:info.outputPath('ledger-dark.png')});
  await inspectLedger(page);
 });
}

async function enableManaged(page){
 const settings=await referenceSettings(page);
 if(!await settings.locator('#workPreferencesButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#workPreferencesButton').click();
 const prefs=page.getByRole('dialog',{name:'기본 작업 및 복구 화면'});
 await prefs.getByRole('checkbox',{name:'출고·재고 낱개 박스 관리'}).check();
 await prefs.getByRole('button',{name:'저장',exact:true}).click();
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
}
for(const width of [1440,2048,390])test(`managed Outbound recent input at ${width}`,async({beam:page},info)=>{
 await page.setViewportSize({width,height:900});await enableManaged(page);
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:4,quantity:7,count:1,name:'Overspan Runner / Black / EU 42'}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 const scan=page.locator('#cartonScan');
 for(let i=0;i<3;i++)await enterScan(scan,'0001234567890');
 await expect(page.locator('#cartonHistory .loose-box-heading')).toContainText('BOX 01');
 await page.screenshot({path:info.outputPath('managed-light.png')});await inspectLedger(page);
 await enterScan(scan,'NEXT BOX');await enterScan(scan,'0001234567890');
 await expect(page.locator('#cartonHistory .loose-box-heading')).toHaveCount(2);
 await page.locator('#theme').click();await page.screenshot({path:info.outputPath('managed-dark.png')});await inspectLedger(page);
});

const inventorySource=combinedWorkbook({catalog:[
 ['Product Barcode','SKU','Product Name','Units per Case'],['0001001','PACK-A','Overspan Runner / Black / EU 42','4'],['0002001','PACK-B','Pack B','1'],
],inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Overspan Runner / Black / EU 42',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],
]});
for(const width of [1440,2048,390])test(`managed Inventory FULL and Each keep readable tracks at ${width}`,async({beam:page},info)=>{
 await page.setViewportSize({width,height:900});await enableManaged(page);
 await page.locator('#beamCommandBrowse').click();
 await chooseReferenceFile(page,await referenceSettings(page),inventorySource);
 await page.getByRole('combobox',{name:'SKU Master'}).selectOption({label:'Product Catalog'});
 await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
 const catalog=page.getByRole('dialog',{name:'SKU Master · 열 연결'});
 await catalog.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
 for(const [label,value] of [['상품 바코드','A · Product Barcode'],['상품 코드','B · SKU'],['상품명','C · Product Name']])
  await catalog.getByRole('combobox',{name:label,exact:true}).selectOption({label:value});
 await expect(catalog.getByRole('combobox',{name:'박스당 수량 (선택)',exact:true})).toHaveValue('3');
 await mapConfirm(catalog).click();await expectImported(page);await goBeamHome(page);await openCartons(page,'Inventory');
 await chooseInventoryScope(page,'PACK-LOC','BOX-1');
 const scan=page.locator('#cartonScan');
 // The narrow-screen test targets ledger geometry, not pointer routing of the dock.
 await page.locator('#cartonScanCase').press('Space');await enterScan(scan,'0001001');
 await page.locator('#cartonScanEach').press('Space');await enterScan(scan,'0001001');
 await expect(page.locator('#cartonInspectionCount')).toContainText('5 / 10');
 await expect(page.locator('#cartonHistory .loose-box-heading')).toContainText('BOX 01');
 await page.screenshot({path:info.outputPath('inventory-managed-light.png')});await inspectLedger(page);
 await enterScan(scan,'NEXT BOX');await enterScan(scan,'0002001');
 await expect(page.locator('#cartonInspectionCount')).toContainText('6 / 10');
 await expect(page.locator('#cartonHistory .loose-box-heading')).toHaveCount(2);
 await page.locator('#theme').click();await page.screenshot({path:info.outputPath('inventory-managed-dark.png')});await inspectLedger(page);
});
