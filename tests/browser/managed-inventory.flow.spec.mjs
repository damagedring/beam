import {expect} from '@playwright/test';
import {goBeamHome,clickReceiptAction,chooseInventoryScope,enterScan,openCartons,test} from './beam-fixture.mjs';
import {annexMapping,chooseReferenceFile,combinedWorkbook,expectImported,mapConfirm,mapWorkbook,referenceSettings} from './reference-fixture.mjs';

const source=combinedWorkbook({catalog:[
 ['Product Barcode','SKU','Product Name','Units per Case'],['0001001','PACK-A','Pack A','4'],['0002001','PACK-B','Pack B','1'],
],inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],
]});
async function load(page,first){
 await page.locator('#beamCommandBrowse').click();
 await chooseReferenceFile(page,await referenceSettings(page),source);
 if(first){
  await page.getByRole('combobox',{name:'SKU Master'}).selectOption({label:'Product Catalog'});
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  const catalog=page.getByRole('dialog',{name:'SKU Master · 열 연결'});
  await catalog.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
  for(const [label,value] of [['상품 바코드','A · Product Barcode'],['상품 코드','B · SKU'],['상품명','C · Product Name']])
   await catalog.getByRole('combobox',{name:label,exact:true}).selectOption({label:value});
  await expect(catalog.getByRole('combobox',{name:'박스당 수량 (선택)',exact:true})).toHaveValue('3');
  await mapConfirm(catalog).click();
 }
 await expectImported(page);await goBeamHome(page);await openCartons(page,'Inventory');await chooseInventoryScope(page,'PACK-LOC');
}
async function enable(page){
 const settings=await referenceSettings(page);
 if(!await settings.locator('#workPreferencesButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#workPreferencesButton').click();
 const prefs=page.getByRole('dialog',{name:'기본 작업 및 복구 화면'});
 await prefs.getByRole('checkbox',{name:'출고·재고 낱개 박스 관리'}).check();
 await prefs.getByRole('button',{name:'저장',exact:true}).click();
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
}
test('managed Inventory FULL and loose group hold persist, recheck and finish with versioned evidence',async({beam:page})=>{
 await enable(page);await load(page,true);
 const scan=page.locator('#cartonScan'),count=page.locator('#cartonInspectionCount');
 await expect(page.locator('#cartonScanModes')).toBeVisible();
 await page.locator('#cartonScanCase').click();
 await enterScan(scan,'0001001');await expect(count).toContainText('4 / 10');
 await page.locator('#cartonScanEach').click();
 await enterScan(scan,'0001001');await expect(count).toContainText('5 / 10');
 await enterScan(scan,'NEXT BOX');
 await enterScan(scan,'0002001');await expect(count).toContainText('6 / 10');
 await enterScan(scan,'9999999999999');
 const island=page.locator('.managed-loose-island');
 await expect(island).toBeVisible();
 await expect(scan).toBeDisabled();
 await expect(page.locator('#cartonPasteScans')).toBeDisabled();
 await expect(page.locator('#cartonFinish')).toBeDisabled();
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await page.reload();await load(page,false);
 await expect(island).toBeVisible();await expect(scan).toBeDisabled();
 await island.getByRole('button',{name:'현재 RAW 확인'}).click();
 const input=island.getByRole('textbox'),progress=island.locator('.managed-loose-count');
 await expect(progress).toHaveText('0 / 2');
 await enterScan(input,'0001001');await expect(progress).toHaveText('0 / 2');
 await enterScan(input,'0002001');await expect(progress).toHaveText('1 / 2');
 await enterScan(input,'9999999999999');await expect(progress).toHaveText('1 / 2');
 await island.getByRole('button',{name:'분리 완료'}).click();
 await expect(island).toBeHidden();await expect(scan).toBeEnabled();
 await expect(count).toContainText('6 / 10');
 await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
 await clickReceiptAction(page,'#cartonFinish');
 const record=await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>finish(request.result.find(row=>row.status==='complete'&&row.managedInventory));
  });
 });
 expect(record?.schemaVersion).toBe(3);
 expect(record?.archive?.version).toBe(4);
 expect(record.events[0].caseUnitsOverride).toBe(4);
 expect(record.managedInventory.innerOpen).toBe(0);
 expect(record.managedInventory.audit.some(action=>action.kind==='reconcile'&&action.separated.length===1)).toBe(true);
});

import {readFile,writeFile} from 'node:fs/promises';

test('managed Inventory copy resists edited audit, restores exact held draft, and resumes without original RAW',async({beam:page},testInfo)=>{
 await enable(page);await load(page,true);
 const scan=page.locator('#cartonScan'),island=page.locator('.managed-loose-island');
 await page.locator('#cartonScanCase').click();await enterScan(scan,'0001001');
 await page.locator('#cartonScanEach').click();await enterScan(scan,'0001001');await enterScan(scan,'9999999999999');
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'PACK-LOC'});
 const download=page.waitForEvent('download');await row.getByRole('button',{name:'작업 사본 저장'}).click();
 const path=testInfo.outputPath('managed-inventory.json');await (await download).saveAs(path);
 const original=JSON.parse(await readFile(path,'utf8'));expect(original.format).toBe('beam-managed-inventory-work');
 const altered=structuredClone(original);
 altered.checkpoint.events.find(e=>e.value==='9999999999999').value='8888888888888';
 altered.checkpoint.managedInventory.audit.find(a=>a.event?.value==='9999999999999').event.value='8888888888888';
 const modified=testInfo.outputPath('edited-copy.json');await writeFile(modified,JSON.stringify(altered));
 await page.reload();
 await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readwrite',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>{const draft=request.result.find(row=>row.kind==='inventory-checkpoint');if(draft)records.delete(draft.key);finish();};
  });
 });
 await load(page,false);await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 async function restore(file){
  await page.locator('#beamUnfinishedFile').setInputFiles(file);
  await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 }
 await restore(modified);await expect(page.locator('#beamUnfinishedStatus')).toContainText('열 수 없어요');
 await restore(path);
 await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(island).toBeVisible();
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await page.reload();await page.locator('#beamUnfinishedWork').click();
 await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(island).toBeVisible();await island.getByRole('button',{name:'현재 RAW 확인'}).click();
 await enterScan(island.getByRole('textbox'),'0001001');
 await enterScan(island.getByRole('textbox'),'9999999999999');
 await island.getByRole('button',{name:'분리 완료'}).click();
 await expect(island).toBeHidden();await expect(scan).toBeEnabled();
 await expect(page.locator('#cartonInspectionCount')).toContainText('5 / 10');
});
