import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localInspectionJSON } from '../src/export/local-inspection-json.js';

const date='2026-12-07T01:00:00.000Z';
const scan={id:'scan-1',at:date,barcode:'4500123456789',sku:'A-01',qty:3,receipt:'ASN-1',internalName:'PRIVATE-PII'};
const saved={currentBatch:'batch-1',scans:[scan],confirmations:[{receipt:'ASN-1',at:date,outcome:'matched',signature:'PRIVATE-PII'}]};
const bd={id:'scan-b',at:date,value:'4500123456789',unit:'case',caseUnitsOverride:6,product:{sku:'A-01',untrustedField:'PRIVATE-PII'}};

test('local review JSON has allowlisted workflow data and no duplicate source records',()=>{
 const result=localInspectionJSON({
  at:date, active:{...saved,data:{raw:[{name:'PRIVATE-PII'}]},storeSelection:{address:'PRIVATE-PII'}},
  recovered:{...saved,workSheets:[{...saved,currentBatch:'batch-2',searchMode:'b2c',scans:[{...scan,id:'b2c'}]}]},
  folders:[{name:'PRIVATE-PII',selection:{observations:[scan,{...scan,id:'folder-only',waybill:'PRIVATE-PII'}]}}],
  blind:[{finishedAt:date,waybill:'PRIVATE-PII',publication:{token:'PRIVATE-PII'},events:[{...scan,id:'blind',code:'4500123456789',source:'scan-1',grade:'A'}]}],
  completed:['outbound','inventory'].map(kind=>({entry:{kind,group:'SCOPE',box:'BOX',revision:'r1'},record:{
   completedAt:date,outcome:'difference',events:[bd],snapshot:{items:[['A-01','4500123456789','PRIVATE-PII',7,6,'short']]}
  }})),
  drafts:[{order:'AS-1',box:'BOX',savedAt:Date.parse(date),events:[bd],rows:[{name:'PRIVATE-PII'}]}],
  intake:[{receipt:'RET-1',at:date,waybill:'PRIVATE-PII',expected:2,recorded:1,counts:[['4500123456789',1]]}],
 });
 const archive=JSON.parse(result.json),r=archive.records;
 assert.equal(result.size,8);
 assert.equal(archive.importSupported,false);
 assert.equal(archive.format,'beam-local-inspection-report');
 assert.equal(r.returns.length,2);
 assert.equal(r.returns[0].scans.length,1);
 assert.equal(r.returns[0].confirmations[0].outcome,'matched');
 assert.equal(r.folderEvidence[0].id,'folder-only');
 assert.equal(r.blindReturns[0].scans[0].sourceScanId,'scan-1');
 assert.equal(r.completedOutbound[0].scans[0].quantity,6);
 assert.equal(r.completedInventory[0].comparison[0].expected,7);
 assert.equal(r.outboundDrafts[0].scans[0].quantity,6);
 assert.equal(r.intake[0].counted,1);
 assert(!result.json.includes('PRIVATE-PII'));
});

test('an empty current copy does not resurrect the same saved batch, and partial coverage is explicit',()=>{
 const result=localInspectionJSON({active:{currentBatch:'batch-1',scans:[]},recovered:saved,failures:['completed-cartons'],at:date});
 assert.equal(result.size,0);
 assert.equal(result.partial,true);
 assert.deepEqual(JSON.parse(result.json).unavailableSources,['completed-cartons']);
});

test('FULL export distinguishes captured physical quantity from unknown old quantities',()=>{
 const events=[
  {id:'captured',at:Date.parse(date),value:'CASE',unit:'case',recordedCaseQuantity:6},
  {id:'legacy',at:Date.parse(date),value:'CASE',unit:'case'},
  {id:'each',at:Date.parse(date),value:'ITEM',unit:'each'},
 ];
 const result=localInspectionJSON({completed:[{entry:{kind:'outbound'},record:{
  events, snapshot:{items:[['A','ITEM','Example',7,7,'']]}, completedAt:date,outcome:'matched',
 }}],at:date});
 const record=JSON.parse(result.json).records.completedOutbound[0];
 assert.deepEqual(record.scans.map(scan=>scan.quantity),[6,null,1]);
 assert.equal(record.comparison[0].actual,7);
});

test('review JSON keeps accepted identifiers verbatim and discloses omitted fields',()=>{
 const exact=['00123','SYNTHETIC SKU 01','SYNTHETIC(01)','품목(01)'];
 const result=localInspectionJSON({at:date,active:{scans:[
  ...exact.map((value,index)=>({...scan,id:'id-'+index,barcode:value,sku:value})),
  {...scan,id:'invalid',barcode:'UNSUPPORTED\nFIELD',sku:''},
 ]}});
 const data=JSON.parse(result.json);
 assert.deepEqual(data.records.returns[0].scans.slice(0,4).map(row=>[row.code,row.sku]),exact.map(value=>[value,value]));
 assert.equal(data.records.returns[0].scans[4].code,null);
 assert.equal(data.omittedIdentifierFields,1);
 assert.equal(result.partial,true);
});
