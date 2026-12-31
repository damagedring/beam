import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createOriginalOrderLookup } from '../src/domain/original-order-lookup.js';
import { bindOrderConflicts, createOriginalOrderReturnSearch } from '../src/domain/original-order-return-candidates.js';
import { inferredReturnContacts, inferOriginalOrderMapping, looksLikeOriginalOrdersSheet } from '../src/import/original-order-inference.js';

test('exact combined-workbook headings do not mutate or guess profile roles', () => {
 const headers = ['ASN', '고객명', 'Customer Phone', 'SKU'], columns = {receipt:0, sku:3};
 assert.deepEqual(inferredReturnContacts(headers, columns), {customerName:1, customerPhone:2, originalTracking:undefined});
 assert.deepEqual(columns, {receipt:0, sku:3});
 assert.equal(inferredReturnContacts([...headers,'Buyer Name'], columns).customerName, undefined);
 const order = [['Report'], ['원주문번호','주문자명','상품코드']];
 assert.deepEqual(inferOriginalOrderMapping(order), {headerRow:1, columns:{id:0, customerName:1, sku:2}});
 assert.equal(inferOriginalOrderMapping([...order, order[1]]), null);
 assert.equal(inferOriginalOrderMapping([['Order ID','Customer Name','Phone']]), null);
 assert.equal(looksLikeOriginalOrdersSheet(' B2C Outbound Orders '), true);
 assert.equal(looksLikeOriginalOrdersSheet('Return Orders'), false);
});

test('original order lookup returns only in-scope, corroborated ASNs; it does not guess from a prefix or conflict', async () => {
 const core = createOriginalOrderLookup(String);
 const record = (id, customerName, phone) => core.contactRecord(id, {customerName, phone});
 const ret = await core.build('returns',[
  record('name','Demo Customer',''), record('phone','', '010-0000-1234'),
  record('both','Demo Customer','010-0000-1234'), record('bad-name','Another','010-0000-1234'),
  record('bad-phone','Demo Customer','010-0000-4321'), record('no-item','Demo Customer',''),
  record('other-mode','Demo Customer',''), record('collision','Demo Customer',''),
 ]);
 const original = await core.build('orders',[
  {...record('00042','Demo Customer','+82 10 0000 1234'), sku:'SKU-A', barcode:'000123'},
  {id:'00042',sku:'SKU-OTHER'},
  {id:'00043',sku:'SKU-A'},
 ]);
 const search = createOriginalOrderReturnSearch(ret, original);
 const byId = id => [{sku:id==='no-item'?'SKU-B':id==='collision'?'SKU-C':'SKU-A',barcode:id==='collision'?'000123':''}];
 const allowed = new Set([...ret.byId.keys()].filter(id=>id!=='other-mode'));
 assert.deepEqual([...search.candidates(' ０００４２ ',allowed,byId)].sort(), ['both','name','phone']);
 for(const query of ['42','0004','00043']) assert.equal(search.candidates(query,allowed,byId).size,0);
 assert.equal(JSON.stringify([...ret.byId]).includes('010-0000-1234'), false);
});

test('original waybills search both source sheets without treating partial input as an identifier', async () => {
 const core=createOriginalOrderLookup(String);
 const returns=[core.contactRecord('DIRECT',{originalTracking:'0001-2345-6789'}),core.contactRecord('JOIN',{customerName:'Demo'})];
 const orders=[{...core.contactRecord('ORIGINAL',{originalTracking:'0000-9988-7766',customerName:'Demo'}),sku:'SKU-A'}];
 const search=createOriginalOrderReturnSearch(await core.build('returns',returns),await core.build('orders',orders),returns,orders);
 const allowed=new Set(['JOIN','DIRECT']);
 const rawRows=()=>[{sku:'SKU-A'}];
 assert.deepEqual([...search.candidates('000123456789',allowed,rawRows)],['DIRECT']);
 assert.deepEqual([...search.candidates('000099887766',allowed,rawRows)],['JOIN']);
 assert.equal(search.candidates('99887766',allowed,rawRows).size,0);
 assert.equal(search.candidates('0000-9988-7766',allowed,()=>[{sku:'OTHER'}]).size,0);
});


test('explicit recorded original tracking outranks shared-contact fallback and Korean contact aliases remain exact', async()=>{
 const core=createOriginalOrderLookup(String);
 assert.equal(looksLikeOriginalOrdersSheet('원주문시트'),true);
 assert.deepEqual(inferredReturnContacts(['ASN','연락처'],{receipt:0}),{customerName:undefined,customerPhone:1,originalTracking:undefined});
 const records=[core.contactRecord('A',{phone:'010-8080-2020',originalTracking:'0000-1234-5678'}),core.contactRecord('B',{phone:'+82 10 8080 2020'})];
 const orders=[{...core.contactRecord('00007',{phone:1080802020,originalTracking:'000012345678'}),sku:'PRODUCT-A'}];
 const ret=await core.build('returns',records),order=await core.build('orders',orders);
 const search=createOriginalOrderReturnSearch(ret,order,core.trackingRecords(ret),core.trackingRecords(order));
 for(const query of ['00007','000012345678'])assert.deepEqual([...search.candidates(query,new Set(['A','B']),()=>[{sku:'PRODUCT-A'}])],['A']);
});

test('unresolved shipment ownership follows the order index across return refreshes only',async()=>{
 const core=createOriginalOrderLookup(String);
 const rows=[{...core.contactRecord('ORDER',{customerName:'Demo',originalTracking:'000088887655'}),sku:'B'}];
 const index=await core.build('orders',rows);
 bindOrderConflicts(index,{unresolvedShipments:['A0000-8888-7655A'],disputedIds:new Set()});
 const allowed=new Set(['A','B']),products=id=>[{sku:id}];
 async function search(orders,direct){
  const returns=[core.contactRecord('B',{customerName:'Demo'})];
  if(direct)returns.push(core.contactRecord('A',{originalTracking:'0000-8888-7655'}));
  return createOriginalOrderReturnSearch(await core.build('returns',returns),orders,returns,rows);
 }
 const first=await search(index,false);
 assert.equal(first.candidates('000088887655',allowed,products).size,0);
 const refreshed=await search(index,true);
 assert.deepEqual([...refreshed.candidates('000088887655',allowed,products)],['A']);
 assert.deepEqual([...refreshed.candidates('ORDER',allowed,products)],['B']);
 const replaced=await search(await core.build('orders',rows),false);
 assert.deepEqual([...replaced.candidates('000088887655',allowed,products)],['B']);
});

test('an unresolved receipt waybill blocks inference but leaves direct phone and tracking evidence intact',async()=>{
 const core=createOriginalOrderLookup(String),phone='01000001234';
 const receipts=[core.contactRecord('A',{phone,originalTracking:'0000-8888-7654'}),core.contactRecord('B',{phone})];
 const rows=[{...core.contactRecord('ORDER',{phone,originalTracking:'000088887655'}),sku:'ITEM'}];
 const index=await core.build('orders',rows);
 bindOrderConflicts(index,{unresolvedShipments:['A000088887654A'],disputedIds:new Set()});
 const search=createOriginalOrderReturnSearch(await core.build('returns',receipts),index,receipts,rows);
 const allowed=new Set(['A','B']),products=()=>[{sku:'ITEM'}];
 assert.deepEqual([...search.candidates('000088887654',allowed,products)],['A']);
 assert.deepEqual(search.phoneCandidates(await core.phoneSearchToken(phone),allowed,products),allowed);
 for(const query of ['ORDER','000088887655'])assert.deepEqual([...search.candidates(query,allowed,products)],['B']);
});
