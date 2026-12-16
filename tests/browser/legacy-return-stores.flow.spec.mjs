import {test,expect} from '@playwright/test';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {workbook} from '../../src/export/physical-returns-xlsx.js';
import {zip} from '../fixtures/scan-workload.mjs';
const folder = new URL('../fixtures/',import.meta.url);
let body;
test.beforeAll(async()=>{
 const compiled=await build({stdin:{contents:"export {readLegacyReturnStores} from './src/import/legacy-return-stores.js';",resolveDir:process.cwd()},format:'iife',globalName:'legacyRead',bundle:true,write:false,platform:'browser'});
 body=compiled.outputFiles[0].text;
});
async function importFixture(page,name){
 const bytes=[...await readFile(new URL('legacy-return-stores-'+name+'.xlsx',folder))];
 await page.addScriptTag({content:body});
 return page.evaluate(async values=>{
  const file=new File([new Uint8Array(values)],'반품.xlsx');
  try{return {stores:await window.legacyRead.readLegacyReturnStores(file)};}
  catch(error){return {message:error.message};}
 },bytes);
}

test('legacy Returns discovers stores across two month sheets with merged headers and store cells',async({page})=>{
 const {stores}=await importFixture(page,'valid');
 expect(stores).toEqual([
  {store:'한남',reference:{file:'반품.xlsx',rows:[{sku:'DM-044',checked:3,source:'11월 반품!D3 · 12월 반품!D3'},{sku:'0008',checked:1,source:'11월 반품!D4'}]}},
  {store:'성수',reference:{file:'반품.xlsx',rows:[{sku:'DM-044',checked:5,source:'12월 반품!D4'}]}},
 ]);
});

test('legacy Returns rejects a duplicate month and keeps a partly missing quantity unknown',async({page})=>{
 expect((await importFixture(page,'duplicate')).message).toContain('합산할 시기');
 const {stores}=await importFixture(page,'missing');
 expect(stores[0].reference.rows[0].checked).toBeNull();
});

test('legacy Returns preserves the explicit barcode mask and rejects conflicting aliases',async({page})=>{
 const {stores}=await importFixture(page,'barcode');
 expect(stores[0].codes).toEqual([['00012345','DM-044']]);
 expect(stores[1].codes).toBeUndefined();
 expect((await importFixture(page,'barcode-conflict')).message).toContain('여러 SKU');
});

test('linked legacy grade orders stay separate within one store and preserve local item evidence',async({page})=>{
 const {stores}=await importFixture(page,'linked-valid');
 expect(stores.map(r=>[r.store,r.orderId,r.grade,r.reference.rows.map(s=>[s.sku,s.checked]),r.codes])).toEqual([
  ['한남','ORD-001','A',[['0008',4],['DM-044',2]],[['0012345678901','0008'],['0012345678910','DM-044']]],
  ['한남','ORD-002','B',[['DM-044',3]],[['0012345678910','DM-044']]],
  ['성수','ORD-003','C',[['DM-071',5]],[['0012345678999','DM-071']]],
 ]);
 expect(stores[0].reference.rows[0].source).toBe('한남 상세!E2');
});

test('linked grade import rejects external destinations, grade mismatch, and duplicate order IDs',async({page})=>{
 for(const name of ['mismatch','external','duplicate']){
  await page.reload();
  expect((await importFixture(page,'linked-'+name)).message).toContain('오더 요약 링크');
 }
});

test('a checked quantity stays authoritative when the same profile also recognizes a planned column',async({page})=>{
 const file=workbook([{name:'합친 데이터',header:['납품처별칭','제품관리 번호','반품예정수량','확인수량','표시 이름'],
  rows:[['한남','00X',90,0,'샘플 실물'],['한남','01X',8,3,'다른 실물']],numeric:new Set([2,3])}]);
 const bytes=[...new Uint8Array(await file.arrayBuffer())];
 await page.addScriptTag({content:body});
 const rows=await page.evaluate(async data=>{
  const input=new File([new Uint8Array(data)],'가상 대조.xlsx');
  const [{reference}]=await window.legacyRead.readLegacyReturnStores(input,undefined,
   {seller:'납품처별칭',sku:'제품관리 번호',qty:'반품예정수량',name:'표시 이름'});
  return reference.rows;
 },bytes);
 expect(rows.map(({sku,checked,name})=>[sku,checked,name])).toEqual([['00X',0,'샘플 실물'],['01X',3,'다른 실물']]);
});

test('Excel number display may differ from the stored count without masking real errors',async({page})=>{
 await page.addScriptTag({content:body});
 const cells=[
  '<c r="C2" s="1"><v>2200</v></c>',
  '<c r="C2" s="1"><v>2.5</v></c>',
  '<c r="C2" s="2"><v>0.05</v></c>',
  '<c r="C2" s="1"><f>100+50</f><v>150</v></c>',
 ];
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const text=(address,value)=>'<c r="'+address+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
 const files=cells.map(qty=>[...zip({
  'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="가상 대조" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/styles.xml':`<styleSheet xmlns="${ns}"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="4"/><xf numFmtId="9"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${ns}"><sheetData>
    <row r="1">${text('A1','목적지')}${text('B1','코드값')}${text('C1','대조수량')}</row>
    <row r="2">${text('A2','한남')}${text('B2','00000-A')}${qty}</row>
   </sheetData></worksheet>`,
 })]);
 const results=await page.evaluate(async fixtures=>Promise.all(fixtures.map(async bytes=>{
  const input=new File([new Uint8Array(bytes)],'number-format.xlsx');
  try{
   const [{reference}]=await window.legacyRead.readLegacyReturnStores(input,undefined,
    {manual:true,seller:'목적지',sku:'코드값',qty:'대조수량'},{sheet:'가상 대조',row:1});
   return reference.rows[0];
  }catch(error){return {issue:error.issue,row:error.row,role:error.role};}
 })),files);
 expect(results).toEqual([
  {sku:'00000-A',checked:2200,source:'가상 대조!C2'},
  {issue:'invalid',row:2,role:'qty'},
  {issue:'number-format',row:2,role:'qty'},
  {issue:'formula',row:2,role:'qty'},
 ]);
});
