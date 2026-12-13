import { expect } from '@playwright/test';
import { goBeamHome, clickReceiptAction, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, test } from './beam-fixture.mjs';

import { zip } from '../fixtures/scan-workload.mjs';

function newOutboundReference() {
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const row=(number,cells)=>'<row r="'+number+'">'+cells.map((cell,i)=>
  '<c r="'+String.fromCharCode(65+i)+number+'" t="inlineStr"><is><t>'+cell+'</t></is></c>').join('')+'</row>';
 return {name:'new-outbound.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
  'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Outbound Carton" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${ns}"><sheetData>${row(1,['Order ID','Carton ID','Barcode','SKU','Product Name','Quantity'])}${row(2,['OUT-NEW','BOX-NEW','0001234567890','SKU-1','New catalog name',32])}</sheetData></worksheet>`,
 })};
}

for(const {kind,scope,count} of [
 {kind:'Outbound',scope:'출고 · OUT-1 · BOX-1',count:3},
 {kind:'Inventory',scope:'재고 · LOC-1 · BOX-1',count:3},
 {kind:'Inventory',scope:'재고 · LOC-1 · Location 전체',count:5},
]){
 test(scope+' remains read-only with the original comparison independent of the active workbook',async({beam:page},info)=>{
  await loadCartons(page,kind);
  if(kind==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseInventoryScope(page,'LOC-1',count===3?'BOX-1':'');
  for(let i=0;i<count;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
  page.once('dialog',dialog=>dialog.accept());
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toContainText(/검수를 완료했어요|실물 확인/);
  await page.reload();
  if(kind==='Outbound'){
   await loadCartons(page,'Outbound',newOutboundReference());
   await chooseOutboundCarton(page,'OUT-NEW','BOX-NEW');
   await expect(page.locator('#cartonRows')).toContainText('New catalog name');
   await page.locator('#cartonBack').click();
   await goBeamHome(page);
  }
  if(kind==='Inventory'&&count===5)await page.setViewportSize({width:390,height:844});
  await page.locator('#beamWorkFolder').press('Enter');
  const screen=page.locator('#workFolderDialog');
  await screen.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
  const search=screen.getByRole('textbox',{name:'오더 · 박스 · 위치 검색'});
  const row=screen.locator('.work-folder-row').filter({hasText:scope.split(' · ')[1]});
  await search.fill('no record');
  await expect(row).toHaveCount(0);
  await search.fill(kind==='Outbound'?'OUT-1':'LOC-1');
  await expect(row).toContainText(kind==='Outbound'?'출고검수':'재고검수');
  await expect(row).toContainText('실물 수량 '+count+' EA');
  await expect(row).toContainText(/\d{4}/);
  await expect(row).toContainText('수량 일치');
  await row.click();
  await expect(screen.getByRole('heading',{name:scope,exact:true})).toBeVisible();
  await expect(screen.getByText('읽기 전용 기록')).toBeVisible();
  await expect(screen.getByText('예정 '+count+' · 실물 '+count,{exact:true})).toBeVisible();
  await expect(screen.getByText(/Field jacket/)).toBeVisible();
  await expect(page.locator('#cartonScan')).toBeHidden();
  await expect(page.locator('#cartonFinish')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await page.screenshot({path:info.outputPath('saved-result.png'),animations:'disabled'});
  await screen.getByRole('button',{name:'뒤로',exact:true}).click();
  await expect(search).toHaveValue(kind==='Outbound'?'OUT-1':'LOC-1');
 });
}

test('saved Inventory history row displays exact shortage without calling it a match',async({beam:page})=>{
 await page.setViewportSize({width:390,height:844});
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toContainText(/실물 확인|검수를 완료/);
 await page.reload();
 await page.locator('#beamWorkFolder').press('Enter');
 const screen=page.locator('#workFolderDialog');
 await screen.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
 const row=screen.locator('.work-folder-row').filter({hasText:'LOC-1'});
 await expect(row).toContainText('실물 수량 1 EA');
 await expect(row).toContainText('부족 2 EA');
 await expect(row).not.toContainText('수량 일치');
 expect(await row.evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(await row.evaluate(node=>node.clientWidth));
});
