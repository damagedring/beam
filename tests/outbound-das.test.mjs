import assert from 'node:assert/strict';
import test from 'node:test';
import {cartonAdapter,createCartonIndex,dasFolders,outboundCandidates} from '../src/domain/carton-verification.js';
import {matchCartonHeaders,validateCartonMappings,cartonSheetChoice,cartonMappingFor} from '../src/features/cartons/reference.js';
import {exactOutboundCarton} from '../src/domain/outbound-order-search.js';
import {createCartonWork} from '../src/features/cartons/model.js';

const heading=['Sort key','Item','Actual units','Tote','Internal order','Product'];
const row=(id,tote,sku,batch='')=>[batch,sku,'1',tote,id,sku];
const rows=[heading,row('A','T1','01','RUN-7'),row('A','T1','02'),row('B','T1','03','RUN-7'),row('C','T3','04'),row('D','T4','05','RUN-9')];
const profile=validateCartonMappings({outbound:{sheet:'Fulfillment data',headers:{das:'Sort key',receipt:'Internal order',id:'Tote',qty:'Actual units',sku:'Item',name:'Product'}}}).outbound;
const parse=(data,p=profile)=>{
 const {table}=cartonAdapter('outbound');
 return createCartonIndex(table('cartonLines',data,matchCartonHeaders('outbound',data,p)));
};

test('DAS assignment is optional and follows saved headers even if workbook columns move',()=>{
 const shuffled=rows.map(r=>[r[3],r[1],r[0],r[4],r[2],r[5]]);
 const index=parse(shuffled);
 assert.deepEqual([...index.groups.keys()],['A','B','C','D']);
 assert.deepEqual(dasFolders(index.groups.values()).map(f=>[f.label,f.orders.map(o=>o.id)]),[['RUN-7',['A','B']],['RUN-9',['D']]]);
 const batch=outboundCandidates(index,'RUN-7');
 assert.deepEqual(batch.groups.map(g=>g.id),['A','B']);
 assert.equal(batch.exactBatch,true);
 assert.equal(batch.exact,null);
 assert.equal(outboundCandidates(index,'T1').exact,null);
 assert.equal(exactOutboundCarton(index,'T1').kind,'ambiguous');
 assert.equal(exactOutboundCarton(index,'T3').group.id,'C');
 assert.equal(exactOutboundCarton(index,'Ｔ４').group.id,'D');
 assert.equal(exactOutboundCarton(index,'05').kind,'missing');
 const {das:ignored,...headers}=profile.headers;
 const legacy=parse(rows.map(r=>r.slice(1)),{...profile,headers});
 assert.equal(dasFolders(legacy.groups.values()).length,0);
 assert.equal(legacy.groups.size,4);
 assert.throws(()=>parse([...rows,row('A','T2','06','RUN-8')]),/Conflicting DAS/);
});

test('shared carton captions and DAS membership do not share inspection records',()=>{
 const index=parse(rows);
 const [a,b]=outboundCandidates(index,'RUN-7').groups;
 assert.equal(a,index.groups.get('A'));
 const work=createCartonWork(()=>0);
 work.connect('outbound','Fixture',index);
 work.scan('outbound',a,'T1','01');
 work.finish('outbound',a,'T1');
 assert.equal(work.locked('outbound',a,'T1'),true);
 assert.equal(work.locked('outbound',b,'T1'),false);
 assert.deepEqual(work.rows('outbound',b,'T1').map(r=>[r.sku,r.actual]),[['03',0]]);
});

test('order demand evaluates matching SKUs across cartons without using picked totals as demand', async()=>{
 const { applyOutboundDemand }=await import('../src/features/cartons/reference.js');
 const index=createCartonIndex([
  {group:'O-1',box:'A',sku:'SKU-1',barcode:'001',name:'First item',qty:40},
  {group:'O-1',box:'B',sku:'SKU-1',barcode:'001',name:'First item',qty:20},
  {group:'O-1',box:'B',sku:'SKU-2',barcode:'002',name:'Second item',qty:40},
  {group:'O-2',box:'C',sku:'SKU-1',barcode:'001',name:'First item',qty:90},
 ]);
 const order=index.groups.get('O-1'),other=index.groups.get('O-2');
 const lines=(sku,units)=>[{group:'O-1',sku,units}];
 applyOutboundDemand(index,[]);
 assert.equal(order.pickingIncomplete,undefined);
 applyOutboundDemand(index,lines('SKU-1',100));
 assert.equal(order.pickingIncomplete,true);
 assert.equal(other.pickingIncomplete,undefined);
 applyOutboundDemand(index,lines('SKU-1',60));
 assert.equal(order.pickingIncomplete,false);
 applyOutboundDemand(index,lines('SKU-3',1));
 assert.equal(order.pickingIncomplete,true);
 applyOutboundDemand(index,[]);
 assert.equal(order.pickingIncomplete,undefined);
});

test('saved carton mappings directly resolve reordered unique headings without widening optional fields',()=>{
 const saved={sheet:'Picking Results',headers:{receipt:'Order ID',id:'Carton ID',sku:'SKU',qty:'Picked Units',name:'Product Name'}};
 assert.equal(cartonSheetChoice('outbound',[{name:'Other',index:1},{name:'picking results',index:2}],saved).sheet.index,2);
 assert.equal(cartonSheetChoice('outbound',[{name:'picking results',index:2}],saved,true).sheet,undefined);
 assert.deepEqual(cartonSheetChoice('outbound',[{name:'Picking Results',index:1},{name:'Picking Results',index:2},{name:'Outbound Cartons',index:3}],saved),{status:'mapping'});
 const rows=[['Notes'],['Product Name','Picked Units','SKU','Carton ID','Order ID','Brand'],['Jacket',2,'A','B','ORDER','x']];
 const mapped=matchCartonHeaders('outbound',rows,saved);
 assert.equal(mapped.headerRow,1);assert.deepEqual(mapped.columns,{receipt:4,id:3,name:0,sku:2,qty:1});
 assert.deepEqual(cartonMappingFor('Picking Results',rows,mapped),saved);
 assert.equal(matchCartonHeaders('outbound',[['Product Name','Picked Units','SKU','Carton ID','Order ID','Picked Units']],saved),null);
 assert.equal(matchCartonHeaders('outbound',[['Product Name','Quantity','SKU','Carton ID','Order ID']],saved),null);
});
