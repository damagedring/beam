import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identifierValue,orderIdentifierValue,quantityValue} from '../src/import/cell-values.js';
test('long order IDs preserve the exact stored integer as a string with a precision warning',()=>{
 const first='12345678901234500001',second='12345678901234500002';
 for(const value of [first,second,'9'.repeat(64)]){
  assert.deepEqual(orderIdentifierValue(value,true,'@'),{value,precisionRisk:true});
  assert.deepEqual(orderIdentifierValue(value,false),{value,precisionRisk:false});
 }
 assert.notEqual(orderIdentifierValue(first,true).value,orderIdentifierValue(second,true).value);
 assert.deepEqual(orderIdentifierValue('1.2345678901234500001e19',true),{value:first,precisionRisk:true});
 assert.deepEqual(orderIdentifierValue('1234',true,'000000'),{value:'001234',precisionRisk:false});
 assert.deepEqual(orderIdentifierValue('0001234567890123456789012',false),{value:'0001234567890123456789012',precisionRisk:false});
 assert.throws(()=>orderIdentifierValue('9'.repeat(65),true),/너무 큽니다/);
 assert.throws(()=>orderIdentifierValue('1.6e-1',true),/소수/);
 assert.throws(()=>orderIdentifierValue('1.23456789e19',false),/원래 식별자/);
 assert.throws(()=>identifierValue(first,true,'@'),/15자리/);
 assert.throws(()=>quantityValue(first,true));
});
