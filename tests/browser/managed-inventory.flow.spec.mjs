import {expect} from '@playwright/test';
import {goBeamHome,clickReceiptAction,chooseInventoryScope,enterScan,openCartons,test} from './beam-fixture.mjs';
import {annexMapping,chooseReferenceFile,combinedWorkbook,expectImported,mapConfirm,mapWorkbook,referenceSettings} from './reference-fixture.mjs';

const source=combinedWorkbook({catalog:[
 ['Product Barcode','SKU','Product Name','Units per Case'],['0001001','PACK-A','Pack A','4'],['0002001','PACK-B','Pack B','1'],
],inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],
]});
async function load(page,first,carton=''){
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
 await expectImported(page);await goBeamHome(page);await openCartons(page,'Inventory');await chooseInventoryScope(page,'PACK-LOC',carton);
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


test('whole Inventory selected RAW reclassifies held unknown only, preserves closed groups and cold reload',async({beam:page})=>{
 await enable(page);await load(page,true);
 const scan=page.locator('#cartonScan'),count=page.locator('#cartonInspectionCount'),island=page.locator('.managed-loose-island');
 await page.locator('#cartonScanCase').click();await enterScan(scan,'0001001');
 await page.locator('#cartonScanEach').click();await enterScan(scan,'0001001');await enterScan(scan,'NEXT BOX');
 await enterScan(scan,'0002001');await enterScan(scan,'9999999999999');await expect(island).toBeVisible();
 const updated=combinedWorkbook({inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],['PACK-LOC','BOX-1','9999999999999','PACK-C','New product C',1],
 ]});
 const invalid=combinedWorkbook({inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',6],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],['PACK-LOC','BOX-1','9999999999999','PACK-C','New product C',1],
 ]});
 const file=island.locator('input[type=file]'),use=island.getByRole('button',{name:'선택한 RAW로 재검수'});
 await file.setInputFiles(invalid);await expect(island.locator('.managed-loose-status')).toContainText('비교 전용');await expect(use).toBeHidden();
 await file.setInputFiles(updated);await expect(use).toBeVisible();
 await use.click();await expect(island.locator('.managed-loose-count')).toHaveText('0 / 2');
 await enterScan(island.getByRole('textbox'),'0001001');await expect(island.locator('.managed-loose-count')).toHaveText('0 / 2');
 await enterScan(island.getByRole('textbox'),'9999999999999');await expect(island.locator('.managed-loose-product')).toContainText('New product C');
 await enterScan(island.getByRole('textbox'),'0002001');await expect(island).toBeHidden();await expect(count).toContainText('7 / 11');
 const read=async kind=>page.evaluate(async kind=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>finish(request.result.find(row=>kind==='checkpoint'?row.kind==='inventory-checkpoint':row.status==='complete'&&row.managedInventory));
  });
 },kind);
 const record=await read('checkpoint');expect(record.schemaVersion).toBe(4);expect(record.managedInventory.version).toBe(2);
 const original=record.managedInventory.audit.find(a=>a.event?.value==='9999999999999');expect(original.event.observation.product).toBeNull();
 const reclassified=record.managedInventory.audit.find(a=>a.kind==='reclassify');expect(reclassified.changes[0].scanId).toBe(original.event.id);
 expect(record.events.find(e=>e.id===original.event.id).observation.product.sku).toBe('PACK-C');
 expect(record.managedInventory.audit.filter(a=>a.kind==='box-close')).toHaveLength(1);
 await page.reload();await load(page,false);await expect(count).toContainText('7 / 11');await expect(scan).toBeEnabled();
 await enterScan(scan,'0002001');await expect(count).toContainText('8 / 11');await clickReceiptAction(page,'#cartonFinish');
 await expect.poll(async()=>Boolean(await read('completion'))).toBe(true);
 const complete=await read('completion');expect(complete.schemaVersion).toBe(4);expect(complete.managedReference.rows.find(r=>r.sku==='PACK-C').qty).toBe(1);
 expect(complete.managedInventory.audit.find(a=>a.kind==='reclassify')).toEqual(reclassified);
 await page.reload();await load(page,false);await expect(count).toContainText('8 / 11');await expect(scan).toBeDisabled();
});

test('selected Inventory carton RAW stays scoped and exact copy restores offline without original RAW',async({beam:page},testInfo)=>{
 await enable(page);await load(page,true,'BOX-1');
 const scan=page.locator('#cartonScan'),island=page.locator('.managed-loose-island'),count=page.locator('#cartonInspectionCount');
 await enterScan(scan,'0001001');await enterScan(scan,'9999999999999');await expect(island).toBeVisible();
 const updated=combinedWorkbook({inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],['PACK-LOC','BOX-1','9999999999999','PACK-C','New product C',1],
 ['PACK-LOC','BOX-2','7777777777777','SIBLING','Other carton only',9],
 ]});
 await island.locator('input[type=file]').setInputFiles(updated);
 await island.getByRole('button',{name:'선택한 RAW로 재검수'}).click();
 await enterScan(island.getByRole('textbox'),'0001001');await enterScan(island.getByRole('textbox'),'9999999999999');
 await expect(island).toBeHidden();await expect(count).toContainText('2 / 11');
 await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'PACK-LOC'});
 const download=page.waitForEvent('download');await row.getByRole('button',{name:'작업 사본 저장'}).click();
 const path=testInfo.outputPath('scoped-inventory.json');await (await download).saveAs(path);
 const original=JSON.parse(await readFile(path,'utf8'));expect(original.format).toBe('beam-scoped-inventory-work');expect(original.scope.box).toBe('BOX-1');
 expect(original.checkpoint.reference.rows.map(r=>r.sku)).not.toContain('SIBLING');
 await page.reload();await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readwrite',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>{const draft=request.result.find(row=>row.kind==='inventory-checkpoint');if(draft)records.delete(draft.key);finish();};
  });
 });
 await load(page,false,'BOX-1');await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 const modified=testInfo.outputPath('edited-scoped-copy.json'),altered=structuredClone(original);
 altered.checkpoint.reference.rows.find(r=>r.sku==='PACK-C').qty=2;await writeFile(modified,JSON.stringify(altered));
 await page.locator('#beamUnfinishedFile').setInputFiles(modified);await expect(page.locator('#beamUnfinishedStatus')).toContainText('열 수 없어요');
 await page.locator('#beamUnfinishedFile').setInputFiles(path);
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await expect(row.getByRole('button',{name:'이어서 작업'})).toBeVisible();
 await page.reload();await page.locator('#beamUnfinishedWork').click();await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(count).toContainText('2 / 11');await expect(scan).toBeEnabled();
 await enterScan(scan,'0002001');await expect(count).toContainText('3 / 11');
 await clickReceiptAction(page,'#cartonFinish');await expect(page.locator('#beamCommandCompletion')).toBeVisible();
});


test('selected RAW plan cannot release stale held Inventory tab after another tab reconciles',async({beam:page})=>{
 await enable(page);await load(page,true);
 const scan=page.locator('#cartonScan'),island=page.locator('.managed-loose-island');
 await enterScan(scan,'0001001');await enterScan(scan,'9999999999999');await expect(island).toBeVisible();
 const updated=combinedWorkbook({inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],['PACK-LOC','BOX-1','9999999999999','PACK-C','New product C',1],
 ]});
 await island.locator('input[type=file]').setInputFiles(updated);await island.getByRole('button',{name:'선택한 RAW로 재검수'}).click();
 const other=await page.context().newPage();
 try{
  await other.goto(page.url());await load(other,false);
  const second=other.locator('.managed-loose-island');await second.getByRole('button',{name:'현재 RAW 확인'}).click();
  await enterScan(second.getByRole('textbox'),'0001001');await enterScan(second.getByRole('textbox'),'9999999999999');
  await second.getByRole('button',{name:'분리 완료'}).click();await expect(second).toBeHidden();
  await enterScan(island.getByRole('textbox'),'0001001');await enterScan(island.getByRole('textbox'),'9999999999999');
  await expect(island.getByRole('button',{name:'저장 다시 시도'})).toBeVisible();await expect(scan).toBeDisabled();
  await expect(island.locator('[role=status]')).toContainText('잠금은 유지');
  await expect(other.locator('#cartonInspectionCount')).toContainText('1 / 10');
 }finally{await other.close();}
});
