import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appendPhysicalEvents, correctPhysicalAllocations, newPhysicalCount}
  from '../src/features/returns/physical-count-model.js';
import {finishedCountParts} from '../src/features/returns/work-folder-sources.js';
import {createReturnWorkStore, exportReturnWork, overlappingReturnScan, reviewReturnWork, selectReturnWork}
  from '../src/features/returns/work-management.js';

const when='2026-04-20T02:30:00.000Z';
const catalog={
  raw:[
    {seller:'Store',storeCode:'007',returnReasonCode:'A',returnReason:'Sellable'},
    {seller:'Store',storeCode:'007',returnReasonCode:'D',returnReason:'Damage'},
  ],
  sku:[{sku:'SKU-7',barcode:'01'}],loc:[],
};
const original={id:'original-scan',batch:'original-work',sku:'SKU-7',qty:4,at:when,code:'01',store:'Store',storeCode:'007'};
const originalPart={batch:original.batch,observations:[original]};
const layout={header:['SKU','Qty','Reason','Store Code','Tracking'],columns:{sku:0,qty:1,returnReasonCode:2,storeCode:3,returnTracking:4}};
const batchOf=part=>part.batch;

function inspection(waybill='000009', id='observed-physical') {
  const base=newPhysicalCount(waybill,'Store');
  const added={id,source:original.id,code:'01',sku:'SKU-7',qty:4,grade:'A',at:when};
  const repeat={id:id+'-repeat',code:'01',sku:'SKU-7',qty:1,grade:'A',at:when};
  const first=appendPhysicalEvents(base,[added,repeat]);
  const record={...first,gradeSheets:[{code:'A',condition:'SELLABLE'},{code:'D',condition:'NON_SELLABLE'}],finishedAt:when,
    events:correctPhysicalAllocations(first.events,[id],{sku:'SKU-7',grade:'D',qty:1},()=>id+'-remainder')};
  assert.equal(appendPhysicalEvents(record,[added]),record);
  return record;
}

const review=selection=>new Map(selection.observations.map(e=>[e.id,{waybill:e.physicalWaybill,grades:[e.physicalGrade]}]));

test('a partly corrected imported scan preserves both allocations, grade and a genuine repeat in the workbook',async()=>{
  const [part]=finishedCountParts(catalog,[inspection()]);
  const selection=selectReturnWork([part,part],[part.batch]);
  assert.deepEqual(selection.observations.map(e=>[e.id,e.sourceScanId,e.qty]),[
    ['observed-physical','original-scan',1],['observed-physical-remainder','original-scan',3],['observed-physical-repeat',undefined,1],
  ]);
  const result=reviewReturnWork(selection,review(selection));
  assert.deepEqual(result.lines.map(line=>[line.waybill,line.returnReasonCode,line.expectedInventoryStatus,line.qty]),[
    ['000009','D','NON_SELLABLE',1],['000009','A','SELLABLE',4],
  ]);
  assert.equal(result.observed,5);
  assert.deepEqual(result.unresolved,[]);
  const text=Buffer.from(await exportReturnWork(selection,review(selection),layout,true).arrayBuffer()).toString();
  assert.ok(text.includes('<c r="B2" t="n"><v>1</v>'));
  assert.ok(text.includes('<c r="B3" t="n"><v>4</v>'));
  assert.ok(text.includes('<c r="E2" t="inlineStr"><is><t xml:space="preserve">000009</t>'));
});

test('original and derived evidence are rejected in either order, and separately completed imports cannot overlap',()=>{
  const [left,right]=finishedCountParts(catalog,[inspection(),inspection('000010','other-count')]);
  const overlapping=error=>error.message===overlappingReturnScan;
  for (const parts of [[left,originalPart],[originalPart,left],[left,right]]) {
    assert.throws(()=>selectReturnWork(parts,parts.map(batchOf)),overlapping);
  }
  assert.equal(selectReturnWork([left,originalPart],[originalPart.batch]).observations.length,1);
  assert.throws(()=>reviewReturnWork({observations:[original,...left.observations]}),overlapping);
  assert.equal(finishedCountParts(catalog,[inspection()], 'other-workspace')[0].batch===left.batch,false);
});

test('the durable folder validates known versions and blocks an overlap move before any transaction',async()=>{
  const [part]=finishedCountParts(catalog,[inspection()]);
  const selected=selectReturnWork([part],[part.batch]);
  const records=new Map();
  let transactions=0;
  const fake={
    read:key=>records.get(key),
    transact(mode, run){
      assert.equal(mode,'readwrite');transactions++;
      const requests=[];
      run({
        get(key){const request={result:records.get(key)};requests.push(request);return request;},
        put(record){records.set(record.key,record);},
      },()=>{});
      for(const request of requests)request.onsuccess();
    },
  };
  const store=createReturnWorkStore('workspace',fake);
  store.save({id:'physical',name:'Physical',selection:selected,decisions:review(selected)},null,when);
  const physical=await store.read('physical');
  assert.equal(physical.version,2);
  store.save({id:'original',name:'Original',selection:selectReturnWork([originalPart],[original.batch])},null,when);
  const raw=await store.read('original');
  records.set(raw.key,{...raw,version:1});
  assert.equal((await store.read('original')).version,1);
  const beforeMove=transactions;
  assert.throws(()=>store.move(physical,raw,new Set([part.batch]),when),error=>error.message===overlappingReturnScan);
  assert.equal(transactions,beforeMove,'An invalid merge must never begin a transaction');
  records.set(raw.key,{...raw,version:42});
  await assert.rejects(store.read('original'),/Invalid return work/);
  records.set(raw.key,{...raw,selection:{...raw.selection,observations:[{...original,qty:-1}]}});
  await assert.rejects(store.read('original'),/Invalid return work/);
  assert.equal((await store.read('physical')).selection.observations.length,3);
});
