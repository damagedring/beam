import { expect } from '@playwright/test';
import { goBeamHome, clickReceiptAction, chooseInventoryScope, enterScan, openCartons, test } from './beam-fixture.mjs';
import { annexMapping, chooseReferenceFile, combinedWorkbook, expectImported, mapConfirm, mapWorkbook, referenceSettings } from './reference-fixture.mjs';

const source=combinedWorkbook({catalog:[
 ['Product Barcode','SKU','Product Name','Units per Case'],['0001001','PACK-A','Pack A','4'],['0002001','PACK-B','Pack B','1'],['0003001','PACK-C','Pack C','A2/B3'],
],inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Quantity'],['PACK-LOC','BOX-1','0001001','PACK-A','Pack A',7],
 ['PACK-LOC','BOX-1','0002001','PACK-B','Pack B',3],['PACK-LOC','BOX-1','0003001','PACK-C','Pack C',2],
 ['OTHER-LOC','BOX-2','0002001','PACK-B','Pack B',2],
]});
async function load(page,first){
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
async function checkpoints(page){
 return page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  const store=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
  return store.transact('readonly',(records,finish)=>{const req=records.getAll();req.onsuccess=()=>finish(req.result.filter(row=>row.kind==='inventory-checkpoint').map(row=>row.events.length).sort());});
 });
}

test('available location inventory pack locks reject different SKUs with no count, restore, undo and release final partial group',async({beam:page})=>{
 await page.locator('#beamCommandBrowse').click();await load(page,true);
 const scan=page.locator('#cartonScan'),count=page.locator('#cartonInspectionCount'),toggle=page.locator('#availabilityToggle'), feedback=page.locator('#cartonFeedback');
 const enter=code=>enterScan(scan,code),qty=n=>expect(count).toContainText(`${n} / 12`);
 await expect(toggle).toHaveAttribute('aria-checked','false');await toggle.click();
 await page.evaluate(()=>{
  window.packCueEvents=[];
  for(const proto of [AudioBufferSourceNode.prototype,OscillatorNode.prototype]){const start=proto.start;proto.start=function(...args){window.packCueEvents.push({frames:this.buffer?.length??0,frequency:this.frequency?.value??0});return start.apply(this,args);};}
 });
 const reject=async(code,n,remaining)=>{
  await enter(code);await expect(scan).toHaveAttribute('data-scan-format-warning','');
  await expect(feedback).toContainText('현재 묶음 '+remaining+'개');await expect(scan).toHaveValue('');
  await expect(scan).toBeEnabled();await qty(n);await expect(page.locator('#inventoryOverCount')).toHaveText('0');
  await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
 };
 await enter('0001001');await qty(1);
 await expect.poll(()=>page.evaluate(()=>window.packCueEvents.length)).toBeGreaterThan(0);
 const normal=await page.evaluate(()=>window.packCueEvents.at(-1).frames);
 await reject('0002001',1,3);
 await expect.poll(()=>page.evaluate(frames=>window.packCueEvents.some(event=>event.frequency===480||event.frames>frames),normal)).toBe(true);
 await expect(scan).not.toHaveAttribute('data-scan-format-warning','');
 await enter('PACK-A');await qty(2);await reject('0009999',2,2);
 await enter('0001001');await qty(3);await reject('0002001',3,1);
 await enter('PACK-A');await qty(4);await enter('0002001');await qty(5);
 await enter('0001001');await qty(6);await reject('0002001',6,2);
 await enter('0001001');await qty(7);await page.locator('#cartonUndo').click();await qty(6);
 await expect.poll(()=>checkpoints(page)).toEqual([6]);
 await chooseInventoryScope(page,'OTHER-LOC');await expect(scan).toBeEnabled();await enter('0002001');
 await chooseInventoryScope(page,'PACK-LOC');await qty(6);await reject('0002001',6,2);
 await page.reload();await page.locator('#beamCommandBrowse').click();await load(page,false);
 if(await toggle.getAttribute('aria-checked')!=='true')await toggle.click();
 await qty(6);await reject('0002001',6,2);
 await enter('0001001');await qty(7);await reject('0002001',7,1);
 await enter('0001001');await qty(8);await enter('0002001');await qty(9);
 await enter('0003001');await qty(10);await enter('0002001');await qty(11);
 await enter('0003001');await qty(12);
 await expect(page.locator('#inventoryShortCount')).toHaveText('0');
});

test('inventory OFF preserves previous interleaving; paste ON declines wrong SKU without extra count',async({beam:page})=>{
 await page.locator('#beamCommandBrowse').click();await load(page,true);
 const scan=page.locator('#cartonScan'),toggle=page.locator('#availabilityToggle'),count=page.locator('#cartonInspectionCount');
 await enterScan(scan,'0001001');await enterScan(scan,'0002001');await expect(count).toContainText('2 / 12');
 await enterScan(scan,'0001001');await toggle.click();
 await clickReceiptAction(page,'#cartonPasteScans');await page.locator('#inventoryScanPasteInput').fill('0002001\n0001001\n0001001\n0002001');
 await page.locator('#inventoryScanPasteApply').click();
 await expect(count).toContainText('6 / 12');await expect(page.locator('#inventoryOverCount')).toHaveText('0');
 await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
});
