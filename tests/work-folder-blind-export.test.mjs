import test from 'node:test';
import {entryChanges} from '../src/domain/scan-history.js';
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
  assert.deepEqual(result.sku,[['0008',4,4,1,1,0,'']]);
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
  assert.deepEqual(result.sku,[['0008',null,1,0,0,1,'']]);
});

test('barcode column is text, distinguishes raw scans and grades, and does not guess ambiguous totals',async()=>{
  const evidence={
    ...selection,
    blindChecks:[
      {...checks[0],productBarcodes:[['0008','000099']],reference:{...checks[0].reference,
        order:{grade:'B'},rows:[...checks[0].reference.rows,{sku:'PLAN',checked:2,source:'12월!C5'}]}},
      {...checks[1],productBarcodes:[['0008','000088'],['PLAN','000011']]},
    ],
    observations:[{...observations[0],physicalGrade:{code:'C'}},...observations.slice(1)],
  };
  evidence.blindChecks[0].productBarcodes.push(['PLAN','000011']);
  const selected=new Set(selection.batches), result=projectBlindFolder(evidence,selected);
  assert.deepEqual(result.stores.find(r=>r[2]==='PLAN').slice(9),['000011','B']);
  assert.equal(result.sku.find(r=>r[0]==='0008')[6],'');
  assert.equal(result.sku.find(r=>r[0]==='PLAN')[6],'000011');
  assert.deepEqual(result.scans[0].slice(9),['000099','B','C']);
  assert.equal(result.scans[0][4],'0008');
  assert.equal(result.scans[2][9],'');
  const workbook=await exportBlindFolderXlsx(evidence,selected).text();
  assert.match(workbook,/<c r="J2" t="inlineStr"><is><t xml:space="preserve">000099<\/t>/);
});

test('direct ASN-less XLSX fallback appends barcode without changing the Return Orders schema', async()=>{
  const {downloadPhysicalCounts}=await import('../src/features/returns/physical-count-export.js');
  const record={store:'한남',waybill:'0000042',fieldInspection:true,finishedAt:'2026-12-16T00:00:01.000Z',
    legacyCodes:[['0000099','0008']],events:[{sku:'0008',qty:1,grade:'B'}]};
  let blob;
  const host={append(){},ownerDocument:{
    createElement:()=>({click(){},remove(){}}),
    defaultView:{URL:{createObjectURL(value){blob=value;return 'blob:unit';}},setTimeout(){}},
  }};
  const run=async raw=>{
    await downloadPhysicalCounts({saved:[record],isCurrent:()=>true,host,getData:()=>({raw}),
      language:()=> 'ko',getIndex:()=>({raw:[],skuBySku:new Map(),skuByBarcode:new Map()})});
    return blob.text();
  };
  assert.match(await run({}),/<c r="F2" t="inlineStr"><is><t xml:space="preserve">0000099<\/t>/);
  const ordered=await run({returnOrderLayout:{header:['SKU','수량','사유'],columns:{sku:0,qty:1,returnReasonCode:2}}});
  assert.doesNotMatch(ordered,/상품바코드/);
  assert.match(ordered,/sheet name="Return Orders"/);
});

test('same-store worksheet grades remain distinct when SKU, barcode, physical grade and total match',()=>{
  const same={
    ...selection,
    blindChecks:checks.map((c,i)=>({...c,store:'엑셀 매장',productBarcodes:[['0008','000099']],
      reference:{file:'레거시.xlsx',order:{grade:i?'B':'A'},rows:[{sku:'0008',checked:i?7:2,source:'기준!C'+(i+2)}]}})),
    observations:observations.slice(0,2).map((o,i)=>({...o,qty:i?8:1,physicalGrade:{code:'정상'}})),
  };
  const result=projectBlindFolder(same,new Set(same.batches));
  assert.deepEqual(result.stores.map(r=>r.slice(3,7)),[[2,1,1,0],[7,8,0,1]]);
  assert.deepEqual(result.stores.map(r=>r.slice(9)),[['000099','A'],['000099','B']]);
  assert.deepEqual(result.sku,[['0008',9,9,1,1,0,'000099']]);
  assert.deepEqual(result.scans.map(r=>r.slice(9)),[['000099','A','정상'],['000099','B','정상']]);
  const update=entryChanges(same.observations,[
    {id:'grade',type:'enum',options:['C']},{id:'f-serial',name:'Serial',type:'code'}
  ],[{id:'scan-a',values:[['grade','C'],['f-serial','000042']]}]).get('scan-a');
  const edited={...same,observations:[{...update,physicalGrade:{code:update.grade}},same.observations[1]]};
  const after=projectBlindFolder(edited,new Set(same.batches));
  assert.deepEqual(after.stores,result.stores);
  assert.deepEqual(after.sku,[['0008',9,9,1,1,0,'000099']]);
  assert.deepEqual(after.scans.map(r=>r.slice(9)),[['000099','A','C','000042'],['000099','B','정상','']]);
});
