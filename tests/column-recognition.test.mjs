import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MappingCore } from '../src/import/mapping/profiles.js';
import { recognizedColumns, recognizeHeader, hasStandardReturnChannels, planColumnRecognition } from '../src/import/mapping/column-recognition.js';

test('exact role headings resolve complete layouts, including bilingual spellings', () => {
 const headers=['반품 주문번호','Expected Units','Product Barcode','Return Channel','Product Name'];
 const rows=[['title'],headers,['A','2','0001','B2C','Demo']];
 const found=recognizeHeader('raw',rows,null,MappingCore);
 assert.deepEqual(found,{headerRow:1,complete:true,columns:{barcode:2,name:4,receipt:0,qty:1,returnChannel:3}});
 assert.equal(hasStandardReturnChannels(rows,1,3),true);
 assert.equal(hasStandardReturnChannels([...rows,['B','1','0001','B-2-B']],1,3),false);
 assert.equal(hasStandardReturnChannels([...rows,['B','1','0001','']],1,3),false);
 assert.equal(recognizeHeader('raw',[headers,headers],null,MappingCore),null);
 assert.deepEqual(recognizeHeader('loc',[['SKU','Location Code']],null,MappingCore).columns,{sku:0,loc:1});
});

test('saved mappings outrank aliases and missing custom roles are not guessed', () => {
 const first=['Return Order ID','Expected Units','SKU','Custom tracking'];
 const known=MappingCore.makeProfile('raw','Return Orders',[first],{headerRow:0,columns:{receipt:0,qty:1,sku:2,returnTracking:3}});
 const moved=['상품 코드','ASN ID','예정 수량','Return Waybill','Customer Name','Phone'];
 const inferred=recognizeHeader('raw',[moved],known,MappingCore);
 assert.deepEqual(inferred,{headerRow:0,complete:false,columns:{sku:0,receipt:1,qty:2}});
 assert.deepEqual(recognizedColumns('raw',['SKU','Item Code','Item Barcode','Barcode','Qty','Order ID','Customer Name']),{});
 const reordered=['SKU','Expected Quantity','Return Order ID','Custom tracking','ASN ID','Item Code'];
 const found=recognizeHeader('raw',[reordered],known,MappingCore);
 assert.deepEqual(found,{headerRow:0,complete:true,columns:{receipt:2,sku:0,returnTracking:3,qty:1}});
 assert.deepEqual(recognizedColumns('raw',['Return Order ID','Expected Units','Product Code'],{headerNames:{receipt:'Expected Units'}},{receipt:1}),{receipt:1});
});

test('column detection never skips review for explicit operational metadata it cannot safely map', () => {
 for(const [role,headers] of [
  ['sku',['SKU','Product Barcode','Units per Case']],
  ['loc',['Location','SKU','Location Type']],
  ['raw',['Return Order ID','SKU','Expected Units','Return Channel','Intake Item Type']],
 ]){
  const plan=planColumnRecognition(role,[headers,['A','1','2','B2C','PRODUCT']],null,MappingCore);
  assert.equal(plan.inferred.complete,true);
  assert.equal(plan.canApply,false);
 }
});

test('SKU Master suggests a unique pack heading without bypassing the mapping review', () => {
 const headers=['SKU','Product Barcode','입수 단위'];
 const plan=planColumnRecognition('sku',[headers,['SKU-1','001','IN10']],null,MappingCore);
 assert.equal(plan.inferred.columns.unitsPerCase,2);
 assert.equal(plan.canApply,false);
 const reviewed=MappingCore.makeProfile('sku','SKU Master',[headers],{headerRow:0,columns:{sku:0,barcode:1,unitsPerCase:2}});
 assert.equal(planColumnRecognition('sku',[headers],reviewed,MappingCore).canApply,true);
 assert.equal(recognizedColumns('sku',[...headers,'Units per Case']).unitsPerCase,undefined);
});
