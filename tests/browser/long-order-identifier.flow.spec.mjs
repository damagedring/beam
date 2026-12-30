import {expect} from '@playwright/test';
import {test,enterScan} from './beam-fixture.mjs';
import {chooseReferenceFile,referenceSettings,mapWorkbook,mapConfirm,expectImported} from './reference-fixture.mjs';
import {zip} from '../fixtures/scan-workload.mjs';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const ids=['12345678901234500001','12345678901234500002'];
const barcode=['0012345678901','0012345678902'];
const headers=['Order Number','Product Barcode','SKU','Product Name','Expected units','Store','Return Tracking','Segment'];
const mapping={'주문 식별자':'A · Order Number','상품 바코드':'B · Product Barcode','상품 코드':'C · SKU','상품명':'D · Product Name','예정 수량':'E · Expected units','매장명':'F · Store','반송장번호 (선택)':'G · Return Tracking','B2B/B2C 구분 열':'H · Segment'};
function raw({numericOrder=false,longBarcode=false}={}){
 const rows=[['Synthetic test only'],headers,...ids.map((id,i)=>[id,longBarcode?ids[i]:barcode[i],'ITEM-'+i,'Synthetic product '+i,String(i+2),'Synthetic store','1234-5678-900'+i,'B2B'])];
 const xml=rows.map((values,i)=>'<row r="'+(i+1)+'">'+values.map((value,j)=>{
   const coord=String.fromCharCode(65+j)+(i+1),numeric=i>1&&(numericOrder&&j===0||longBarcode&&j===1);
   return numeric?'<c r="'+coord+'" t="n" s="1"><v>'+value+'</v></c>':'<c r="'+coord+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
 }).join('')+'</row>').join('');
 return {name:'synthetic-order-ids.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
  'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Fictional Orders" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/styles.xml':'<styleSheet xmlns="'+ns+'"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="49"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+xml+'</sheetData></worksheet>'
 })};
}
async function input(page,file,first){
 const settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,file);
 if(first){const columns=await mapWorkbook(page,'Fictional Orders',mapping);await mapConfirm(columns).click();}
}
async function openAndScan(page,index){
 const query=page.locator('#beamQuery');
 if(!await query.isVisible())await page.locator('#beamEditSearch').click();
 await query.fill(ids[index]);await query.press('Enter');
 const card=page.locator('#beamStage [data-id="'+ids[index]+'"]');
 await expect(card).toHaveCount(1);
 await expect(page.locator('#beamStage [data-id]')).toHaveCount(1);
 for(let step=0;step<2&&!await page.locator('#barcode').isVisible();step++)await page.locator('#beamStart').click();
 await expect(page.locator('#barcode')).toBeVisible();
 await expect(page.locator('#orderTabs [aria-current=true]')).toHaveAttribute('data-order-tab',ids[index]);
 await enterScan(page.locator('#barcode'),barcode[index]);
 await expect(page.locator('#lastScannedProgress')).toHaveText(new RegExp('1\\s*/\\s*'+(index+2)));
 await expect(page.locator('#lastname')).toHaveText('Synthetic product '+index);
}
test('full text order numbers differing after digit 15 stay separate in RAW import and scan lookup',async({beam:page})=>{
 await page.locator('#beamCommandBrowse').click();
 await input(page,raw(),true);await expectImported(page);
 await openAndScan(page,0);
 await page.locator('#beamBack').click();if(!await page.locator('#beamSearch').isVisible())await page.locator('#beamCommandBrowse').click();await expect(page.locator('#beamSearch')).toBeVisible();
 await openAndScan(page,1);
});
test('numeric order IDs formatted as text require source verification; cancellation retains current data and profile',async({beam:page})=>{
 await page.locator('#beamCommandBrowse').click();
 await input(page,raw(),true);await expectImported(page);
 await openAndScan(page,0);
 const profile=()=>page.evaluate(()=>localStorage.getItem('logistics-local-mapping-v1'));
 const before=await profile();
 await input(page,raw({numericOrder:true}),false);
 const dialog=page.getByRole('dialog',{name:'긴 주문번호 확인'});
 await expect(dialog).toBeVisible();await expect(dialog).toContainText('Fictional Orders · 3행 A열');
 await expect(dialog).toContainText('Excel은 15자리');
 const reject=dialog.getByRole('button',{name:'취소'});await expect(reject).toBeFocused();
 await page.keyboard.press('Enter');await expect(dialog).toBeVisible();
 await reject.click();await expect(dialog).toBeHidden();
 await expect(page.locator('#beamRawMessage')).toContainText('[MAP-CANCEL]');
 expect(await profile()).toEqual(before);
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*2/);
 await input(page,raw({numericOrder:true}),false);
 await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'원본 대조 완료 · 연결'}).click();
 await expect(page.locator('#beamRawAnnounce')).toContainText('RAW 저장값 그대로 연결');
 await expect(page.locator('dialog[open]')).toHaveCount(0);
 await openAndScan(page,1);
});
test('a long numeric product barcode remains rejected even if formatted as Text',async({beam:page})=>{
 await page.locator('#beamCommandBrowse').click();
 await input(page,raw({longBarcode:true}),true);
 await expect(page.locator('#beamRawMessage')).toContainText('3행 B열: Excel 숫자 셀의 15자리');
 await expect(page.getByRole('dialog',{name:'긴 주문번호 확인'})).toHaveCount(0);
});
