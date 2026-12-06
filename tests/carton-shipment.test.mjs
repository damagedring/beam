import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartonAdapter, cartonShipmentInfo, createCartonIndex } from '../src/domain/carton-verification.js';

test('only the verified parcel carton exposes its own waybills',()=>{
 const lines=[
  ['same-order','C1','A','Product A','1','택배','000012345678'],
  ['same-order','C1','B','Product B','1','PARCEL','0000-1234-5678'],
  ['same-order','C2','A','Product A','1','별도 배차','DO-NOT-SHOW'],
  ['same-order','C3','A','Product A','1','','NO-METHOD'],
  ['same-order','C4','A','Product A','1','PARCEL','DEMO-ONLY'],
  ['same-order','C4','B','Product B','1','DEDICATED',''],
  ['same-order','C5','A','Product A','1','PARCEL',''],
 ];
 const fields=['receipt','id','sku','name','qty','shippingMethod','trackingNo'];
 const mapping={columns:Object.fromEntries(fields.map((name,i)=>[name,i]))};
 const {table}=cartonAdapter('outbound');
 const {groups}=createCartonIndex(table('cartonLines',[fields,...lines],mapping));
 const group=groups.get('same-order');
 assert.deepEqual(cartonShipmentInfo(group,'C1'),{method:'parcel',tracking:['0000-1234-5678']});
 assert.deepEqual(cartonShipmentInfo(group,'C2'),{method:'dedicated',tracking:[]});
 assert.equal(cartonShipmentInfo(group,'C3'),null);
 assert.equal(cartonShipmentInfo(group,'C4'),null);
 assert.deepEqual(cartonShipmentInfo(group,'C5'),{method:'parcel',tracking:[]});
 assert.equal(group.qty,7);
});
