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


test('preflight matches encoded JSON across UTF-8 boundaries and escaped surrogates', () => {
 const data=['ASCII', '\0', '\n', '\u007f', '\u0080', '\u07ff', '\u0800', '\ud800', '\udfff', '📦', '가상',
  {'한글📦': ['\r\n', 'a"b', '\\']}];
 assert.equal(checkedWorkJSONSize(data), Buffer.byteLength(JSON.stringify(data,null,2)));
});

test('size memoization respects indentation, limits and mutable descendants',()=>{
 const audit=Object.freeze({id:'A',events:Object.freeze([Object.freeze({id:'B',barcode:'가'})])});
 for(const work of [audit,[audit],{a:{b:[audit]}},[audit,audit]]){
  const expected=Buffer.byteLength(JSON.stringify(work,null,2));
  assert.equal(checkedWorkJSONSize(work),expected);
  assert.throws(()=>checkedWorkJSONSize(work,expected-1),error=>error.code==='WORK_SIZE_LIMIT');
 }
 const child={code:'a'},snapshot=Object.freeze({events:[child]});
 const before=checkedWorkJSONSize(snapshot);
 child.code='a📦';
 assert.equal(checkedWorkJSONSize(snapshot),before+4);
});
