import {expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {chooseInventoryScope,chooseOutboundCarton,clickReceiptAction,enterScan,loadCartons,returnsInspection,test} from './beam-fixture.mjs';
async function readScanWorkbook(page,download){
 const bytes=[...await readFile(await download.path())];
 return page.evaluate(async bytes=>{
  const {createWorkbookSource}=await import(new URL('import/workbook-source.js',document.baseURI));
  const reader=await createWorkbookSource(new File([new Uint8Array(bytes)],'history.xlsx')).openRead({language:'en',MetadataParser:DOMParser});
  const result=[];
  for(let i=1;i<=4;i++){
   const sheet=await reader.xml('xl/worksheets/sheet'+i+'.xml');
   if(sheet.getElementsByTagNameNS('*','f').length)throw Error('Unexpected formula');
   result.push([...sheet.getElementsByTagNameNS('*','row')].map(r=>[...r.children].map(c=>c.textContent)));
  }
  return result;
 },bytes);
}
async function download(page,share,action){
 await page.locator(share).click();const promise=page.waitForEvent('download');await page.locator(action).click();
 return readScanWorkbook(page,await promise);
}
test('returns Share exports active accepted rows, exceptions and audit cancellation',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode');
 await enterScan(scan,'0012345678901');await enterScan(scan,'0012345678901');await page.locator('#undo').click();
 for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
 const [accepted,exceptions,audit]=await download(page,'#asnShare','#asnScanXlsx');
 expect(accepted.slice(1).map(x=>[x[3],x[5]])).toEqual(Array(3).fill(['0012345678901','1']));
 expect(exceptions.slice(1).map(x=>x[5])).toEqual(['1']);
 expect(audit.some(x=>x[12].includes('취소'))).toBe(true);
 const ids=accepted.slice(1).map(x=>x[7]);expect(new Set(ids).size).toBe(3);
 const canceled=audit.filter(x=>x[12].includes('취소')).map(x=>x[7]);expect(ids.some(x=>canceled.includes(x))).toBe(false);
});
for(const mode of ['Outbound','Inventory'])test(mode+' Share exports surviving scans and precise evidence status',async({beam:page})=>{
 await page.setViewportSize({width:1440,height:900});await loadCartons(page,mode);
 if(mode==='Inventory')await chooseInventoryScope(page,'LOC-1','BOX-1');else await chooseOutboundCarton(page,'OUT-1','BOX-1');
 const scan=page.locator('#cartonScan');await enterScan(scan,'0001234567890');await enterScan(scan,'0001234567890');await page.locator('#cartonUndo').click();
 for(let i=0;i<3;i++)await enterScan(scan,'0001234567890');
 const [accepted,exceptions,audit,scope]=await download(page,'#cartonReport','#cartonScanXlsx');
 expect(accepted.slice(1).map(x=>[x[3],x[5]])).toEqual(Array(3).fill(['0001234567890','1']));
 expect(exceptions.slice(1).map(x=>x[5])).toEqual(['1']);
 if(mode==='Outbound')expect(audit.some(x=>x[12]==='undo')).toBe(true);
 else{expect(audit.length).toBe(1);expect(scope[1][0]).toContain('취소 이력을 저장하지 않음');}
});

test('completed outbound Share exports durable undo evidence after reopening',async({beam:page,context})=>{
 await page.setViewportSize({width:1440,height:900});await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');
 const scan=page.locator('#cartonScan');await enterScan(scan,'0001234567890');await page.locator('#cartonUndo').click();
 for(let i=0;i<3;i++)await enterScan(scan,'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');await expect(page.locator('#cartonScan')).toBeDisabled();
 const reopened=await context.newPage();
 try{
  await reopened.clock.setFixedTime(new Date('2026-04-20T02:30:00Z'));
  await reopened.setViewportSize({width:1440,height:900});await reopened.goto('./');await loadCartons(reopened,'Outbound');await chooseOutboundCarton(reopened,'OUT-1','BOX-1');
  await expect(reopened.locator('#cartonScan')).toBeDisabled();
  await expect(reopened.locator('#cartonReport')).toBeEnabled();
  const [accepted,exceptions,audit]=await download(reopened,'#cartonReport','#cartonScanXlsx');
  expect(accepted.slice(1)).toHaveLength(3);expect(exceptions).toHaveLength(1);
  expect(audit.some(x=>x[12]==='undo')).toBe(true);
 }finally{await reopened.close();}
});
