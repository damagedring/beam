import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendPhysicalEvents, newPhysicalCount, physicalExportRows, physicalProduct, physicalWaybill, summarizePhysicalCount } from '../src/features/returns/physical-count-model.js';

test('physical returns preserve leading zeroes and distinguish catalog conflicts from verified packaging', () => {
  assert.equal(physicalWaybill('00012345678901234567'),'00012345678901234567');
  assert.equal(physicalWaybill('A001234567890A'),'001234567890');
  const barcode = new Map([['X',[{sku:'A',intakeItemType:'PACKAGING'}]]]);
  const sku = new Map([['X',[{sku:'X'}]]]);
  assert.deepEqual(physicalProduct('X',{skuByBarcode:barcode,skuBySku:sku}),{packaging:false,sku:''});
  assert.deepEqual(physicalProduct('X',{skuByBarcode:barcode,skuBySku:new Map()}),{packaging:true,sku:''});
});
test('import retries deduplicate by event, not by SKU, and do not count unreviewed drafts in export', () => {
  const base = newPhysicalCount('0123456','Store');
  const prior = { id:'a',source:'1',sku:'0000123',grade:'',qty:3 };
  const other = { ...prior,id:'b',source:'2',qty:1 };
  const record = appendPhysicalEvents(base,[prior,prior,other]);
  assert.equal(appendPhysicalEvents(record,[prior,other]),record);
  assert.equal(summarizePhysicalCount(record).review,4);
  assert.equal(physicalExportRows([record]).length,0);
  assert.throws(()=>physicalExportRows([{...record,finishedAt:'now'}]),/Incomplete/);
  const reviewed = {...record,finishedAt:'now',events:[{...prior,grade:'가용'},{...other,grade:'불용'}]};
  assert.deepEqual(physicalExportRows([reviewed]),[['Store','0123456','0000123','가용',3],['Store','0123456','0000123','불용',1]]);
});

test('physical product identity can use Return Orders without catalog and does not guess conflicting matches',()=>{
  const record={sku:'SKU-01',barcode:'000123',name:'Example coat',brand:'Example'};
  const index={skuByBarcode:new Map(),skuBySku:new Map(),rawByBarcode:new Map([['000123',[record]]]),
    rawBySku:new Map([['SKU-01',[record]]])};
  assert.deepEqual(physicalProduct('000123',index),{...record,packaging:false});
  assert.deepEqual(physicalProduct('SKU-01',index),{...record,packaging:false});
  index.rawByBarcode.get('000123').push({...record,sku:'SKU-02'});
  assert.deepEqual(physicalProduct('000123',index),{sku:'',packaging:false});
});
