import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';
import { chooseReferenceFile, expectImported, mapConfirm, referenceSettings } from './reference-fixture.mjs';
import { zip } from '../fixtures/scan-workload.mjs';

const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationship='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function workbook(headers, rows, name='recognized.xlsx'){
 const sheet=(r,i)=>`<row r="${i+1}">${r.map((v,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`;
 return {name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
  'xl/workbook.xml':`<workbook xmlns="${spreadsheet}" xmlns:r="${relationship}"><sheets><sheet name="Returns" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationship}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${spreadsheet}"><sheetData>${[headers,...rows].map(sheet).join('')}</sheetData></worksheet>`,
 })};
}
const saved=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')));
async function chooseFirstReturns(page,file){
 await chooseReferenceFile(page,await referenceSettings(page),file);
 const role=page.getByRole('dialog',{name:'시트 연결'});
 await role.getByRole('combobox',{name:'Return ASN'}).selectOption({label:'Returns'});
 await mapConfirm(role).click();
}

test('recognized headers skip the column dialog and safe renames preserve the previous profile',async({beam:page})=>{
 await chooseFirstReturns(page,workbook(['Return Order ID','SKU','Expected Units','Return Channel','Return Tracking'],
  [['RETURN-1','SKU-A','4','B2C','1111-2222-3333']]));
 await expectImported(page);
 const before=await saved(page);
 const current=before.active;
 expect(before.profiles[current].file.raw.headerNames.qty).toBe('Expected Units');
 await page.locator('[data-beam-mode=b2c]').click();
 await page.locator('#beamQuery').fill('1111-2222-3333');
 await expect(page.locator('#beamSearchStatus')).toHaveText('검색 결과 1건');
 await chooseReferenceFile(page,await referenceSettings(page),workbook(['SKU','ASN ID','Expected Quantity','Return Channel','Return Tracking'],
  [['SKU-A','RETURN-1','5','B2C','1111-2222-3333']],'renamed.xlsx'));
 await expectImported(page);
 const after=await saved(page);
 expect(after.profiles[current]).toEqual(before.profiles[current]);
 expect(after.profiles[after.active].file.raw.headerNames.qty).toBe('Expected Quantity');
});

test('ambiguous product columns and custom channel codes still require review',async({beam:page})=>{
 await chooseFirstReturns(page,workbook(['Return Order ID','SKU','Product Code','Expected Units','Return Channel'],
  [['RETURN-1','SKU-A','SKU-B','4','HOME']]));
 const dialog=page.getByRole('dialog',{name:'Return ASN · 열 연결'});
 await expect(dialog.getByRole('combobox',{name:'주문 식별자',exact:true})).toHaveValue('0');
 await expect(dialog.getByRole('combobox',{name:'상품 코드',exact:true})).toHaveValue('');
 await expect(dialog.getByRole('combobox',{name:'예정 수량',exact:true})).toHaveValue('3');
 await expect(dialog.getByRole('textbox',{name:'B2C 원본 값'})).toBeVisible();
 await page.keyboard.press('Escape');
 expect(await saved(page)).toBeNull();
});

for(const [role,headers,values,kind,field,index] of [
 ['SKU Master',['SKU','Product Barcode','Product Name'],['SKU-A','00000033','Demo item'],'sku','barcode',1],
 ['Inventory Locations',['Location Code','SKU'],['R-001','SKU-A'],'loc','loc',0],
])test(`recognized ${role} headers do not need a column dialog`,async({beam:page})=>{
 await chooseReferenceFile(page,await referenceSettings(page),workbook(headers,[values],kind+'.xlsx'));
 const dialog=page.getByRole('dialog',{name:'시트 연결'});
 await dialog.getByRole('combobox',{name:role}).selectOption({label:'Returns'});
 await mapConfirm(dialog).click();
 await expectImported(page);
 const profile=await saved(page);
 expect(profile.profiles[profile.active].file[kind].headerNames[field]).toBe(headers[index]);
});
