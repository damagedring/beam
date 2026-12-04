import { test } from 'node:test';
import assert from 'node:assert/strict';
import { innerCartonMixRows } from '../src/features/returns/inner-carton-mix.js';
import { reviewReturnWork, exportReturnWork } from '../src/features/returns/work-management.js';

const scans=[
  {id:'s1',qty:13,sku:'A',storeCode:'0007',observedAsn:'03',assignedAsn:'03'},
  {id:'s2',qty:1,sku:'C',storeCode:'0007',observedAsn:'03',assignedAsn:'01'},
];
const reference=[{sku:'A',asn:'03'},{sku:'C',asn:'01'},{sku:'C',asn:'02'}];
const decisions=new Map(scans.map(e=>[e.id,{grades:[{code:'DP',condition:'NON_SELLABLE',qty:e.qty}]}]));
const carton={id:'inner-1',label:'A 라벨',labeledSku:'A',markedQty:14,outerBox:'0031',waybill:'00001234',confirmed:true,
  entries:[{id:'s1',qty:13},{id:'s2',qty:1}]};
const selection={observations:scans,reference};
const layout={header:['Store Code','SKU','Expected Units','Return Reason Code'],columns:{storeCode:0,sku:1,qty:2,returnReasonCode:3}};

test('an inner carton mixed-in item remains one physical unit even when assigned or listed in other ASNs',async()=>{
  const physical=reviewReturnWork(selection,decisions);
  assert.deepEqual(physical.lines.map(r=>[r.sku,r.qty]),[['A',13],['C',1]]);
  assert.deepEqual(innerCartonMixRows([carton],scans,physical.accepted,reference),
    [['00001234','0031','A 라벨','A',14,13,'C',1,'01 / 02']]);
  const plain=await exportReturnWork(selection,decisions,layout).text();
  const annotated=await exportReturnWork(selection,decisions,layout,false,{innerCartons:[carton]}).text();
  assert.match(annotated,/name="소박스 혼입"/);
  const firstSheet=xml=>xml.match(/<worksheet[^>]*>[\s\S]*?<\/worksheet>/)?.[0];
  assert.equal(firstSheet(annotated),firstSheet(plain));
});

test('do not infer physical mixes and reject unconfirmed or double-attributed contents',()=>{
  const accepted=reviewReturnWork(selection,decisions).accepted;
  assert.deepEqual(innerCartonMixRows([],scans,accepted,reference),[]);
  assert.throws(()=>innerCartonMixRows([{...carton,confirmed:false}],scans,accepted,reference),/Confirm/);
  assert.throws(()=>innerCartonMixRows([carton,{...carton,id:'second'}],scans,accepted,reference),/exceed/);
  assert.throws(()=>innerCartonMixRows([carton],scans,new Map([['s1','A']]),reference),/Review/);
  const variant=innerCartonMixRows([carton],scans,new Map([['s1','A'],['s2',"A'"]]),reference);
  assert.equal(variant[0][6],"A'");
  const outerOnly=innerCartonMixRows([{...carton,waybill:undefined}],scans.map(e=>({...e,waybill:'987654'})),accepted,reference);
  assert.deepEqual(outerOnly[0].slice(0,2),['','0031']);
  const waybillOnly=innerCartonMixRows([{...carton,outerBox:undefined}],scans,accepted,reference);
  assert.deepEqual(waybillOnly[0].slice(0,2),['00001234','']);
  assert.throws(()=>innerCartonMixRows([{...carton,outerBox:'',waybill:''}],scans,accepted,reference),/physical waybill/);
});
