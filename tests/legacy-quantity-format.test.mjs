import {test} from 'node:test';
import assert from 'node:assert/strict';
import {legacyBuiltinNumberFormats,readCell} from '../src/import/legacy-checked-workbook.js';
const numeric=(value,style=0,formula=false)=>({type:'n',s:String(style),formula,v:{value}});
test('legacy Excel quantities use the stored integer with ordinary decimal display masks',()=>{
 const formats=['General',legacyBuiltinNumberFormats.get(2),legacyBuiltinNumberFormats.get(4),'#,##0.##'];
 for(const style of [0,1,2,3]){
  assert.equal(readCell(numeric('2200',style),[],formats,true),2200);
  assert.equal(readCell(numeric('4.000',style),[],formats,true),4);
  assert.throws(()=>readCell(numeric('4.2',style),[],formats,true),/소수/);
 }
});
test('a formula, non-quantity format or cell type cannot impersonate a quantity',()=>{
 for(const format of ['0%','yyyy-mm-dd','#,##0,','$#,##0.00',undefined]){
  assert.throws(()=>readCell(numeric('5',1),[],['General',format],true),{legacyCellIssue:'number-format'});
 }
 assert.throws(()=>readCell(numeric('5',0,true),[],['General'],true),{legacyCellIssue:'formula'});
 assert.throws(()=>readCell({type:'e',v:{value:'#N/A'}},[],['General'],true),{legacyCellIssue:'cell-type'});
 assert.equal(readCell(numeric('5',1),[],['General','000'],false),'005');
 assert.throws(()=>readCell(numeric('5',1),[],['General','0.00'],false),{legacyCellIssue:'number-format'});
});

test('ordinary Excel Number display does not alter a barcode or loosen other identifiers',()=>{
 const formats=['General','0.00','#,##0.00','000000','0%','yyyy-mm-dd','000000.00'];
 const barcode={numericBarcode:true};
 for(const style of [1,2])assert.equal(readCell(numeric('1234567890123',style),[],formats,false,barcode),'1234567890123');
 assert.equal(readCell(numeric('1234',3),[],formats,false,barcode),'001234');
 for(const style of [4,5,6])assert.throws(()=>readCell(numeric('1234',style),[],formats,false,barcode),{legacyCellIssue:'number-format'});
 assert.throws(()=>readCell(numeric('12.5',1),[],formats,false,barcode),/소수/);
 assert.throws(()=>readCell(numeric('1234567890123456',1),[],formats,false,barcode),/15자리/);
 assert.throws(()=>readCell(numeric('1234',1),[],formats,false),{legacyCellIssue:'number-format'});
});
