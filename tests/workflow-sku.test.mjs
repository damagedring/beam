import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCartonScan} from '../src/domain/carton-verification.js';
import {cartonSheetChoice,inspectCartonColumns,liveCartonIndex,populatedBarcodes,resolveCartonColumns} from '../src/features/cartons/reference.js';
import {captureInventoryWorkingReference,inventoryRecoveryIndex} from '../src/features/cartons/recovery-copy.js';

const sku='000017',barcode='00012345678901234567';
const master={sku,barcode,unitsPerCase:'6'};
const line={group:'L',box:'A',sku,barcode:'',name:'Piece',qty:2};
const groupFor=(rows,catalog)=>liveCartonIndex('inventory',rows,catalog).groups.get('L');

test('live Inventory resolves exact catalog pieces within scope without a case multiplier or RAW edits',()=>{
 const group=groupFor([line,{...line,box:'B',barcode:'EXPLICIT'}],[master]);
 assert.equal(matchCartonScan(group,'A',barcode).status,'accepted');
 assert.equal(matchCartonScan(group,'B',barcode).status,'unexpected');
 assert.equal(matchCartonScan(group,'B','EXPLICIT').status,'accepted');
 assert.equal(matchCartonScan(group,null,barcode).expected,2);
 assert.equal(matchCartonScan(group,'A',barcode,0,'case').status,'wrong-unit');
 assert.equal(line.barcode,'');
 const outbound=liveCartonIndex('outbound',[line],[master]).groups.get('L');
 assert.equal(matchCartonScan(outbound,'A',barcode,0,'case').qty,6);
});

test('missing, divergent and cross-owner catalog identities do not expand inventory coverage',()=>{
 for(const catalog of [[],[{...master,sku:'17'}],[master,{...master,barcode:'OTHER'}],[master,{...master,sku:'OTHER'}]]){
  const group=groupFor([line],catalog);
  assert.equal(matchCartonScan(group,'A',barcode).status,'unexpected');
  assert.equal(matchCartonScan(group,'A',sku).status,'accepted');
 }
 const group=groupFor([line,{...line,group:'OTHER',sku:'OTHER',barcode}],[master]);
 assert.equal(matchCartonScan(group,'A',barcode).status,'unexpected');
});

test('retained unresolved and resolved working references replay their own identities',()=>{
 for(const catalog of [[],[master]]){
  const saved=captureInventoryWorkingReference(groupFor([line],catalog),'A');
  const recovered=inventoryRecoveryIndex({groupId:'L',box:'A'},saved).groups.get('L');
  assert.deepEqual(captureInventoryWorkingReference(recovered,'A'),saved);
  assert.equal(matchCartonScan(recovered,'A',barcode).status,catalog.length?'accepted':'unexpected');
 }
});

test('unique picking sheets, saved choices, strict mappings and competing carton sheets remain distinct',()=>{
 const picking={name:'Picking Results'},legacy={name:'Outbound Carton'};
 const headers=['Order ID','Carton ID','SKU','Product Name','Picked Units'];
 const saved={sheet:legacy.name,headers:{receipt:'Order ID',id:'Carton ID',sku:'SKU',name:'Product Name',qty:'Picked Units'}};
 const choose=(sheets,profile,strict)=>cartonSheetChoice('outbound',sheets,profile,strict);
 assert.equal(choose([picking,{name:'Inventory Cartons'}]).sheet,picking);
 assert.equal(choose([legacy,picking]).status,'mapping');
 assert.equal(choose([picking,{name:'Picking Export'}]).status,'mapping');
 assert.equal(choose([legacy,picking],saved).sheet,legacy);
 assert.equal(choose([picking],saved,true).status,'mapping');
 const resolve=(rows,chosen={},strict=false)=>resolveCartonColumns('outbound',rows,chosen,strict);
 assert.equal(resolve([headers]).mapping.columns.sku,2);
 const updated=[[...headers,'Product Barcode'],['NEXT','BOX',sku,'Piece','2','000777']];
 for(const strict of [false,true]){
  assert.equal(resolve(updated,{saved},strict),null);
  assert.equal(resolve([updated[0],updated[1].slice(0,5)],{saved},strict).mapping.columns.barcode,undefined);
  const explicit={...saved,headers:{...saved.headers,barcode:'Product Barcode'}};
  assert.equal(resolve(updated,{saved:explicit},strict).mapping.columns.barcode,5);
 }
 assert.equal(resolve([headers,headers]),null);
 assert.equal(resolve([headers.slice(1)]),null);
 assert.equal(resolve([[...headers,'Units per Case','Units per Case']]),null);
 assert.equal(resolve([[...headers,'Picked Qty']]),null);
 assert.equal(resolve([headers.map(x=>x.toLowerCase())],{saved},true),null);
 assert.equal(resolve([headers.map(x=>x==='Picked Units'?'Qty':x)],{saved}),null);
});

test('ordinary Location punctuation stays literal and composite Location needs a confirmed separator',()=>{
 const head=['Location','SKU','Product Name','Expected Units'];
 const resolve=(id,saved)=>resolveCartonColumns('inventory',[head,[id,sku,'Piece','2']],{saved});
 assert.equal(resolve('A-02/C#1').separator,'');
 assert.equal(resolve('A | BOX'),null);
 const saved={separator:'|',headers:{receipt:'Location',sku:'SKU',name:'Product Name',qty:'Expected Units'}};
 assert.equal(resolve('A | BOX',saved).separator,'|');
});

test('late evidence is checked against the selected header and remains available for manual header changes',async()=>{
 const saved={headers:{receipt:'Order ID',id:'Carton ID',sku:'SKU',name:'Product Name',qty:'Picked Units'}};
 const rows=[['Order ID','Carton ID','SKU','Product Name','Picked Units','Barcode'],['','','','','','','Scan Code']];
 const inspect=values=>inspectCartonColumns('outbound',{rows,populatedAfterPreview:async columns=>{
  assert.deepEqual([...columns],[5,6]);
  return new Set(values);
 }},{saved});
 assert.equal((await inspect([6])).resolved.mapping.headerRow,0);
 const {resolved,later}=await inspect([5,6]);
 assert.equal(resolved,null);
 assert.deepEqual(populatedBarcodes(rows,1,later),[6]);
});
