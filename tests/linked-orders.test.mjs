import assert from 'node:assert/strict';
import test from 'node:test';
import {createOriginalOrderLookup} from '../src/domain/original-order-lookup.js';
import {validateOrderLinks,linkedHeader,linkedRecords,joinOrderLinks} from '../src/import/linked-orders.js';
import {profileConnectionSignature} from '../src/import/mapping/profiles.js';
const core=createOriginalOrderLookup(String);
const entry={sheetName:'Dispatch',headerNames:{id:'Key',orderId:'Number',originalTracking:'Parcel'}};
const base=()=>({raw:[{receipt:'R1',sku:'SKU-1'}]});

test('linked profiles require one key namespace per sheet and unambiguous exact headings within the first 100 rows',()=>{
 const six=Array.from({length:6},(_,i)=>({...entry,sheetName:'Sheet '+i}));
 assert.deepEqual(validateOrderLinks(six),six);
 assert.notEqual(profileConnectionSignature({file:{},orderLinks:six}),profileConnectionSignature({file:{}}));
 for(const invalid of [[...six,entry],[entry,entry],...[{}, {phone:'Contact'},{receipt:'Key',sku:'Item'},{id:'Key',receipt:'ASN'},{id:'Key',sku:'Key'},{id:'Key',unknown:'Item'}].map(headerNames=>[{...entry,headerNames}])])
  assert.throws(()=>validateOrderLinks(invalid));
 const header=['Parcel','Key','Number'];
 assert.deepEqual(linkedHeader(entry,[...Array(99).fill([]),header]),{headerRow:99,columns:{id:1,orderId:2,originalTracking:0}});
 for(const rows of [[...Array(100).fill([]),header],[header,header],[[...header,'Key']],[['Parcel','key','Number']]])
  assert.throws(()=>linkedHeader(entry,rows));
});

test('stable joins exclude aliases shared by two keys and multiple shipments on one key',()=>{
 const ids=[['1','0001','A0000001'],['1','0001','A0000002'],['2','0002','A0000003'],['3','0002','A0000004'],['4','0004','A0000005']];
 const parts=[{entry,rows:linkedRecords(ids,{id:0,orderId:1,originalTracking:2},core)},
  {entry:{headerNames:{id:'Key',phone:'Phone',sku:'Item'}},rows:linkedRecords(['1','2','3','4','04'].map(key=>[key,'01000001234','SKU-1']),{id:0,phone:1,sku:2},core)}];
 const result=base();
 assert.equal(joinOrderLinks(result,parts),true);
 assert.deepEqual([...new Set(result.linkedOrders.map(row=>row.id))],['0004']);
 assert.throws(()=>linkedRecords([['','01000001234']],{id:0,phone:1},core));
});

test('supplemental contacts stay local and cannot populate the display sidecar or resolve nonmatching receipts',async()=>{
 const result=base(),rows=linkedRecords([['R1','01000001234'],['R2','01000002345']],{receipt:0,phone:1},core);
 assert.equal(joinOrderLinks(result,[{entry:{headerNames:{receipt:'ASN',phone:'Contact'}},rows}]),true);
 const index=await core.build('returns',result.reverseContacts,new Set(['R1']));
 assert.equal(index.count,1);
 assert.ok(!core.displayDetails(index,'R1').phone);
 assert.equal(JSON.stringify([...index.byId]).includes('01000001234'),false);
});

test('every alias remains claimed even when its owner is rejected',()=>{
 const shared='12345678901234567890',adjacent='12345678901234567891';
 const rows=[['A','00042','ABC123'],['A',shared,'ABC123'],['B',shared,'ABC124'],['C',adjacent,'ABC125']];
 const details={entry:{headerNames:{id:'Key',phone:'Contact',sku:'Product'}},
  rows:linkedRecords(['A','B','C'].map(key=>[key,'01000001234','SKU-1']),{id:0,phone:1,sku:2},core)};
 for(const ledger of [rows,[...rows].reverse()]){
  const result=base();
  assert.equal(joinOrderLinks(result,[{entry,rows:linkedRecords(ledger,{id:0,orderId:1,originalTracking:2},core)},details]),true);
  assert.deepEqual(new Set(result.linkedOrders.map(row=>row.id)),new Set([adjacent]));
  assert.deepEqual(result.orderConflicts.unresolvedShipments,new Set(['ABC123','ABC124']));
 }
});

test('searchable alias collisions use launcher spelling while source keys and leading zeros stay exact',()=>{
 const result=base();
 const ids=[['K1','ab007'],['K1','ａｂ００７'],['K2','AB007'],['k2','AB07']];
 const ledger=linkedRecords(ids,{id:0,orderId:1},core);
 const lines=linkedRecords([['K2','01000001234','A'],['k2','01000002345','B']],{id:0,phone:1,sku:2},core);
 assert.equal(joinOrderLinks(result,[{entry,rows:ledger},{entry:{headerNames:{id:'Key',phone:'Phone',sku:'SKU'}},rows:lines}]),true);
 assert.deepEqual(new Set(result.linkedOrders.map(row=>row.id)),new Set(['AB07']));
});

test('fallback IDs count every searchable owner without merging distinct stable keys',()=>{
 const result=base();
 const rows=linkedRecords([['Key007','','A'],['KEY007','01000001234','B'],['key07','01000002345','B']],{id:0,phone:1,sku:2},core);
 assert.equal(joinOrderLinks(result,[{entry:{headerNames:{id:'Key',phone:'Phone',sku:'SKU'}},rows}]),true);
 assert.deepEqual(result.linkedOrders.map(row=>row.id),['key07']);
});

test('a rejected exact merge consumes its legacy rows and retains both shipment claims',()=>{
 const legacy={id:'K1',originalTracking:'000088887654',sku:'A',phoneKey:'same'};
 const result={...base(),phoneOrders:[legacy,{...legacy,id:'GoodOrder',originalTracking:'000088889998'}]};
 const rows=[{id:'K1',originalTracking:'000088881234',phoneKey:'same'}];
 assert.equal(joinOrderLinks(result,[{entry:{headerNames:{id:'Key',originalTracking:'Parcel'}},rows}]),true);
 assert.deepEqual(result.linkedOrders.map(row=>row.id),['GoodOrder']);
 assert.deepEqual(result.orderConflicts.unresolvedShipments,new Set(['000088887654','000088881234']));
 assert.equal(result.phoneOrders.length,2);
});
