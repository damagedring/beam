import assert from 'node:assert/strict';
import test from 'node:test';
import {checkedWorkJSONSize} from '../src/features/returns/work-size.js';

test('formatted work size counts UTF-8 bytes and enforces the restore boundary',()=>{
 const data={name:'가상 작업',values:[1,null,undefined,'📦'],nested:{keep:true,omit:undefined}};
 const expected=new TextEncoder().encode(JSON.stringify(data,null,2)).byteLength;
 assert.equal(checkedWorkJSONSize(data,expected),expected);
 assert.throws(()=>checkedWorkJSONSize(data,expected-1,true),error=>error.code==='WORK_SIZE_LIMIT');
});

test('unsupported cyclic or custom JSON values are rejected',()=>{
 const cyclic={};cyclic.self=cyclic;
 assert.throws(()=>checkedWorkJSONSize(cyclic),/Unsupported work-file structure/);
 assert.throws(()=>checkedWorkJSONSize({toJSON(){return {};}}),/Unsupported work-file structure/);
});
