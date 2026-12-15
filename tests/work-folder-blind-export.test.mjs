import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBlindFolder,exportBlindFolderXlsx} from '../src/features/returns/work-folder-blind-export.js';
import {combineFolderReferences,selectFolderSubset,validateFolderReferences} from '../src/features/returns/work-folder-reference.js';

const checks=['a','b'].map((batch,index)=>({batch,store:['한남','여의도'][index],waybill:'LOCAL-'+batch,
  recordKey:'physical:'+batch,revision:1,untracked:true,reference:{file:'레거시.xlsx',rows:[{sku:'0008',checked:2,source:'12월!C4'}]}}));
const observations=[{batch:'a',sku:'0008',qty:1,id:'scan-a',at:'2026-12-16T00:00:01.000Z',code:'0008'},
  {batch:'b',sku:'0008',qty:3,id:'scan-b',at:'2026-12-16T00:00:02.000Z',code:'0008'},
  {batch:'b',sku:'',qty:1,id:'scan-c',at:'2026-12-16T00:00:03.000Z',code:'0009'}];
const selection={batches:['a','b'],observations,blindChecks:checks};

test('combined Blind workbook keeps short and excess separate and preserves text identifiers and scan order',async()=>{
  const selected=new Set(selection.batches);
  const result=projectBlindFolder(selection,selected);
  assert.deepEqual(result.stores.map(row=>row.slice(0,7)),[
    ['한남','','0008',2,1,1,0],['여의도','','0008',2,3,0,1],['여의도','','',null,1,null,null],
  ]);
  assert.deepEqual(result.sku,[['0008',4,4,1,1,0]]);
  assert.deepEqual(result.scans.map(row=>[row[0],row[2],row[4]]),[['한남',1,'0008'],['여의도',1,'0008'],['여의도',2,'0009']]);
  const xlsx=await exportBlindFolderXlsx(selection,selected).text();
  assert.match(xlsx,/t="inlineStr"><is><t xml:space="preserve">0008</);
  assert.match(xlsx,/sheet name="매장별 대조"/);
  assert.match(xlsx,/sheet name="SKU별 합산"/);
  assert.match(xlsx,/sheet name="개별 스캔 기록"/);
  assert.doesNotMatch(xlsx,/LOCAL-/);
});

test('folder selection and move preserve exact reference ownership, unknown planned quantities and source cells',()=>{
  const first=selectFolderSubset(selection,new Set(['a']));
  const second=selectFolderSubset(selection,new Set(['b']));
  assert.deepEqual(first.blindChecks,[checks[0]]);
  assert.deepEqual(second.blindChecks,[checks[1]]);
  const combined=combineFolderReferences(first,second);
  assert.deepEqual(combined.blindChecks,checks);
  assert.equal(validateFolderReferences({...selection,...combined}),true);
  assert.equal(validateFolderReferences({...first,blindChecks:[checks[1]]}),false);
  const changed={...first,blindChecks:[{...checks[0],reference:null}]};
  const result=projectBlindFolder(changed,new Set(['a']));
  assert.deepEqual(result.stores[0].slice(3,7),[null,1,null,null]);
  assert.deepEqual(result.sku,[['0008',null,1,0,0,1]]);
});
