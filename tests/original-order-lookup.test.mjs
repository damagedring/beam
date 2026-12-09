import assert from 'node:assert/strict';
import test from 'node:test';
import {createOriginalOrderLookup} from '../src/domain/original-order-lookup.js';

const core=createOriginalOrderLookup(String);
const shipment=(id,clue,sku)=>({...core.contactRecord(id,clue),id,sku});
const seed=async()=>{
 const returns=await core.build('returns',[
  shipment('RET-1',{phone:'010-2345-6789',address:'77 Fiction Road, Unit 2',originalTracking:'0012-3456-7890'}),
  shipment('RET-2',{address:'77 Fiction Road Unit 12'}),
 ]);
 const orders=await core.build('orders',[
  shipment('F-1',{phone:'+82 10 2345 6789',address:'７７ Fiction Road Unit 2',originalTracking:'X001234567890X'},'A'),
  {id:'F-1',sku:'B'},
  shipment('F-2',{phone:'01023456789',originalTracking:'001299999990'},'A'),
  shipment('F-3',{address:'77 Fiction Road Unit 12'},'C'),
  shipment('F-4',{originalTracking:'001234567890'},'D'),
 ]);
 return {returns,orders};
};
test('original tracking ranks first, contact-only orders remain candidates, and split product rows count',async()=>{
 const {returns,orders}=await seed();
 const result=await core.find(returns,orders,'RET-1',[{sku:'A'},{sku:'B'}]);
 assert.deepEqual(result.candidates.map(x=>x.id),['F-1','F-4','F-2']);
 const [first,,third]=result.candidates;
 assert.deepEqual(new Set(first.evidence),new Set(['phone','address','tracking']));
 assert.equal(first.matched,2);
 assert.equal(third.contradictsTracking,true);
});
test('manual tracking never guesses from contact, preserves zero, and keeps duplicate waybills reviewable',async()=>{
 const {returns,orders}=await seed();
 assert.deepEqual((await core.find(returns,orders,'RET-1',[],'0012-3456-7890')).candidates.map(x=>x.id),['F-1','F-4']);
 assert.equal((await core.find(returns,orders,'RET-1',[],'01234567890')).status,'no-match');
 assert.equal((await core.find(returns,orders,'RET-1',[],'X001234567890Y')).status,'no-match');
 assert.equal((await core.find(returns,orders,'RET-1',[],'invalid')).status,'invalid-tracking');
});
test('address-only rows and manually entered contact work without storing contact values in safe indexes',async()=>{
 const {returns,orders}=await seed();
 assert.deepEqual((await core.find(returns,orders,'RET-2')).candidates.map(x=>x.id),['F-3']);
 assert.deepEqual((await core.find(null,orders,'RET-3',[],{address:'77 FICTION ROAD, UNIT 12'})).candidates.map(x=>x.id),['F-3']);
 const data=JSON.stringify([...orders.byId]);
 assert.doesNotMatch(data,/Fiction Road|23456789|001234567890/i);
 const cols={headerRow:0,columns:{id:2,address:0,name:1}};
 assert.equal(core.table('orders',[['Route','Item','Order'],['77 Fiction Road, Unit 12','Sample','F-3']],cols)[0].id,'F-3');
});

test('automatic linking needs phone, name and sufficient units, while a unique exact waybill remains independent',async()=>{
 const contact={customerName:' Sample   Customer ',phone:'010-2345-6789',address:'77 Fiction Road, Unit 2'};
 const returned=(...records)=>core.build('returns',records.map(record=>shipment('RET-1',record)));
 const ordered=(...records)=>core.build('orders',records.map(([id,record,sku='A',qty=1])=>({...shipment(id,record,sku),qty})));
 const returns=await returned(contact),products=[{sku:'A',qty:1}];
 const matching={customerName:'sample customer',phone:'+82 10 2345 6789',address:'７７ Fiction Road Unit 2'};
 const orders=await ordered(['F-1',matching],['F-unrelated',{customerName:matching.customerName}]);
 assert.deepEqual(core.automaticMatch(returns,orders,'RET-1',products),{id:'F-1',reason:'phoneItems'});
 assert.deepEqual((await core.find(returns,orders,'RET-1')).candidates[0].evidence.sort(),['address','customerName','phone']);
 assert.doesNotMatch(JSON.stringify([...orders.byId]),/sample customer/i);
 for(const override of [{customerName:'Sample'}, {customerName:''}, {address:'77 Fiction Road Unit 12'}, {phone:''}]){
  assert.equal(core.automaticMatch(returns,await ordered(['F-1',{...matching,...override}]),'RET-1',products),null);
 }
 assert.equal(core.automaticMatch(returns,orders,'RET-1',[]),null);
 assert.equal(core.automaticMatch(returns,orders,'RET-1',[{sku:'A',qty:2}]),null);
 assert.equal(core.automaticMatch(returns,orders,'RET-1',[...products,{sku:'OTHER',qty:1}]),null);
 assert.equal(core.automaticMatch(returns,await ordered(['F-1',matching],['F-1',{address:'77 Fiction Road Unit 12'}]),'RET-1',products),null);
 const ambiguous=await ordered(['F-1',matching],['F-2',{phone:matching.phone}]);
 assert.equal(core.automaticMatch(returns,ambiguous,'RET-1',products),null);
 assert.equal(core.automaticMatch(await returned(contact,{customerName:'Other Customer'}),orders,'RET-1',products),null);
 const phoneOnly={phone:contact.phone};
 assert.equal(core.automaticMatch(await returned(phoneOnly),await ordered(['F-1',phoneOnly]),'RET-1',products),null);
 const tracked=await returned({...contact,originalTracking:'0012-3456-7890'});
 assert.equal(core.automaticMatch(tracked,await ordered(['F-1',{...matching,originalTracking:'001299999990'}]),'RET-1',products),null);
 assert.deepEqual(core.automaticMatch(tracked,await ordered(['F-1',{...matching,originalTracking:'X001234567890X'}]),'RET-1',products),{id:'F-1',reason:'phoneItems'});
 const waybillOnly=await returned({originalTracking:'0012-3456-7890'}),tracking={originalTracking:'001234567890'};
 assert.deepEqual(core.automaticMatch(waybillOnly,await ordered(['F-1',tracking]),'RET-1'),{id:'F-1',reason:'tracking'});
 assert.equal(core.automaticMatch(waybillOnly,await ordered(['F-1',tracking],['F-2',tracking]),'RET-1'),null);
 assert.equal(core.automaticMatch(waybillOnly,await ordered(['F-1',tracking,'B']),'RET-1',products),null);
 const conflictingTracking=await returned({...contact,originalTracking:'0012-3456-7890'},{originalTracking:'999900000001'});
 assert.equal(core.automaticMatch(conflictingTracking,await ordered(['F-1',{...matching,originalTracking:'X001234567890X'}]),'RET-1',products),null);
});

test('a unique partial basket matches duplicate lines by quantity; exact vs subset or uncertain competing baskets remain unresolved',async()=>{
 const contact={customerName:'Sample Customer',phone:'010-2345-6789'};
 const returns=await core.build('returns',[shipment('RET',contact)]);
 const lines=(id,items)=>items.map(([sku,qty])=>({...shipment(id,contact,sku),qty}));
 const products=[{sku:'A',qty:1},{sku:'B',qty:1}];
 const full=[['A',1],['B',1],['C',1],['D',1]],complete=lines('FULL',full);
 const pick=async competitor=>core.automaticMatch(returns,await core.build('orders',[...complete,...competitor]),'RET',products);
 assert.deepEqual(await pick(lines('OTHER',[['C',4]])),{id:'FULL',reason:'phoneItems'});
 assert.equal(await pick(lines('EXACT',[['A',1],['B',1]])),null);
 assert.equal(await pick(lines('UNKNOWN',[['A',null],['B',1]])),null);
 assert.equal(await pick(lines('UNKNOWN',[['A',1],['',1]])),null);
 const sum=core.itemCoverage([...complete,...lines('FULL',[['A',1]])],[{sku:'A',qty:1},{sku:'A',qty:1}]);
 assert.deepEqual(sum,{status:'match',ordered:5,returned:2});
 const partial=core.itemCoverage(complete,products);
 assert.equal(core.partialReturnLabel(partial,false),'4 EA 중 2 EA 부분반품');
 assert.equal(core.partialReturnLabel(partial,true),'Partial return: 2 of 4 EA');
 assert.equal(core.partialReturnLabel(core.itemCoverage([...complete,...lines('FULL',[['A',null]])],products),false),'');
 assert.equal(core.partialReturnLabel(core.itemCoverage(complete,full.map(([sku,qty])=>({sku,qty}))),false),'');
 assert.equal(core.itemCoverage([{sku:'A',barcode:'0001',qty:1}],[{sku:'A',qty:1},{barcode:'0001',qty:1}]).status,'mismatch');
 assert.equal(core.itemCoverage([{sku:'A',barcode:'0001',qty:1},{sku:'B',barcode:'0001',qty:1}],[{barcode:'0001',qty:1}]).status,'unknown');
 const sheet=[['Order','Phone','Qty'],['ORD',contact.phone,' 1,024 ']];
 assert.equal(core.table('orders',sheet,{headerRow:0,columns:{id:0,phone:1,qty:2}})[0].qty,1024);
 assert.equal(core.table('orders',sheet,{headerRow:0,columns:{id:0,phone:1}})[0].qty,null);
});

test('repeat Cry Later customer: shared identity keeps distinct orders reviewable, not distinct product lines',async()=>{
 // Mirrors two bundled demo orders; use an invented complete address to exercise auto-link.
 const contact={customerName:'임민서 (데모)',address:'77 Fiction Road, Unit 2'};
 const raw=[['ID','Buyer','Phone','Address','Return Waybill'],
  ['CL-RC-0001',contact.customerName,'+1 (202) 555-0101',contact.address,'9003-0001-7001'],
  ['CL-RC-0070',contact.customerName,'+12025550101',contact.address,'9003-0070-7070'],
  ['CL-RC-0070',contact.customerName,'+12025550101',contact.address,'9003-0070-7070']];
 const original=[['ID','Buyer','Phone','Address','SKU','Barcode','Date','Units'],
  ['CL-OC-0001',contact.customerName,'+1 (202) 555-0101',contact.address,'CL-HS-08-01','CLB00801','2026-10-13','2'],
  ['CL-OC-0070',contact.customerName,'+1 (202) 555-0101',contact.address,'CL-HS-09-03','CLB00903','2026-10-28','1'],
  ['CL-OC-0070',contact.customerName,'+1 (202) 555-0101',contact.address,'CL-AV-20-01','CLB02001','2026-10-28','2']];
 const contactColumns={id:0,customerName:1,phone:2,address:3};
 const returns=await core.build('returns',core.table('returns',raw,{headerRow:0,columns:contactColumns}));
 const orders=rows=>core.build('orders',core.table('orders',rows,{headerRow:0,columns:{...contactColumns,sku:4,barcode:5,date:6,qty:7}}));
 const all=await orders(original);
 const items=[{sku:'CL-HS-09-03',barcode:'CLB00903',qty:1},{sku:'CL-AV-20-01',barcode:'CLB02001',qty:2}];
 const {candidates}=await core.find(returns,all,'CL-RC-0070',items);
 assert.deepEqual(candidates.map(({id,matched,date})=>[id,matched,date]),[
  ['CL-OC-0070',2,'2026-10-28'],['CL-OC-0001',0,'2026-10-13']]);
 assert.equal(core.automaticMatch(returns,all,'CL-RC-0070'),null);
 assert.equal(core.automaticMatch(returns,all,'CL-RC-0001'),null);
 assert.equal(core.automaticMatch(returns,await orders([original[0],...original.slice(2)]),'CL-RC-0070'),null);
 assert.deepEqual(core.automaticMatch(returns,all,'CL-RC-0070',items),{id:'CL-OC-0070',reason:'phoneItems'});
 const ambiguousItems=await orders([...original,...original.slice(1).map(row=>['CL-OC-0001',...row.slice(1,6),'2026-10-13',row[7]])]);
 assert.equal(core.automaticMatch(returns,ambiguousItems,'CL-RC-0070',items),null);
 const unknownItems=await orders([...original.slice(0,1),...original.slice(2),[...original[1].slice(0,4),'','','2026-10-13','1']]);
 assert.equal(core.automaticMatch(returns,unknownItems,'CL-RC-0070',items),null);
 assert.equal((await core.find(returns,all,'CL-RC-0070',items,'9003-0070-7070')).status,'no-match');
});

test('display details are session-only and suppress conflicting contact values', async () => {
 const core = createOriginalOrderLookup(String);
 const one = core.contactRecord('RET', {phone:'010-0000-1234',address:'77 Fiction Road Unit 11',originalTracking:'0000-1000-2000'});
 const two = core.contactRecord('RET', {phone:'010-0000-1234',address:'77 Fiction Road Unit 12',originalTracking:'0000-1000-2000'});
 const index = await core.build('returns',[one,two]);
 const display = core.displayDetails(index,'RET');
 assert.equal(display.phone,'010-0000-1234');
 assert.equal(display.address,'');
 assert.equal(display.originalTracking,'0000-1000-2000');
 assert.equal(JSON.stringify([...index.byId]).includes('010-0000-1234'),false);
 assert.deepEqual(core.displayDetails(null,'RET'),{});
});
