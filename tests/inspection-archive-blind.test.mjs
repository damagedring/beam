import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveCanonicalBytes,readArchiveCanonical } from '../src/inspection-archive/canonical-json.js';
import { portableSelection,preparePortableBlind,validatePortableBlind } from '../src/inspection-archive/blind-returns.js';

const at='2026-12-14T00:00:00.000Z',later='2026-12-14T00:03:00.000Z';
const waybill='00000123',key='physical-return-v1:'+waybill;
const mk=(id,sku='SKU-A',qty=1,grade='양호')=>({id,sku,qty,grade,at,code:'UNVERIFIED-TRACKING-CANARY'});
const original={key,waybill,store:'가상 매장',version:2,revision:2,finishedAt:at,
 gradeSheets:[{code:'양호',condition:'SELLABLE'},{code:'반품',condition:'NON_SELLABLE'}],
 events:[mk('scan-1','SKU-A',2),mk('scan-2','SKU-B',1,'반품'),{...mk('scan-3'),source:'known-import-event'}],
 customer:'CONTACT-CANARY',raw:'RAW-CANARY',provider:'PROVIDER-CANARY'};
const correction={...original,revision:4,key:'attempt-1',predecessor:key,finishedAt:later,events:original.events.slice(0,2)};

function repository(){
 let latest=original, records=new Map([[key,original]]);
 return {
  install(record){latest=record;records.set(record.key,record);},
  async readPortableSelection({key:chosen,waybill:scope,revision,historical}){
   if(scope!==waybill)return {status:'missing'};
   if(!historical&&chosen!==latest.key)return {status:'changed'};
   const record=records.get(chosen);
   if(!record)return {status:'missing'};
   if(record.revision!==revision)return {status:'changed'};
   const parent=record.predecessor?records.get(record.predecessor):null;
   return parent===undefined?{status:'damaged'}:structuredClone({status:'ready',record,original, parent});
  },
 };
}
const select=(port,record=original,extra={})=>portableSelection({
 repository:port,waybill,key:record.key,revision:record.revision,...extra,
});

test('Blind round trip keeps approved actuals, same-time order and grade meanings without RAW',async()=>{
 const source=await select(repository());
 assert.equal(source.status,'ready');
 assert.equal(await source.isCurrent(),true);
 const opened=preparePortableBlind(readArchiveCanonical(archiveCanonicalBytes(source.record)));
 assert.deepEqual(opened,source.record);
 assert.equal(opened.waybill,waybill);
 assert.equal(opened.store,'가상 매장');
 assert.deepEqual(opened.items,[
  {sku:'SKU-A',grade:'양호',condition:'SELLABLE',quantity:3},
  {sku:'SKU-B',grade:'반품',condition:'NON_SELLABLE',quantity:1},
 ]);
 assert.deepEqual(opened.events.map(e=>[e.id,e.sequence,e.at]),[
  ['scan-1',1,at],['scan-2',2,at],['scan-3',3,at],
 ]);
 assert.equal(opened.events[2].sourceEventId,'known-import-event');
 assert.ok(Object.isFrozen(opened)&&Object.isFrozen(opened.events[0]));
 const bytes=JSON.stringify(opened);
 for(const forbidden of ['CANARY','expected','ASN-','matched','"code":','productName'])assert.ok(!bytes.includes(forbidden));
 assert.ok(opened.omissions.includes('actionHistory')&&opened.omissions.includes('localTimeZone'));
});

test('Blind corrections retain true first completion and revision parent; stale current is refused',async()=>{
 const store=repository(),opened=await select(store);
 assert.equal(opened.status,'ready');
 store.install(correction);
 assert.equal(await opened.isCurrent(),false);
 const revised=await select(store,correction);
 assert.equal(revised.status,'ready');
 assert.equal(revised.record.workId,opened.record.workId);
 assert.deepEqual(revised.record.parentRevisionIds,[opened.record.revisionId]);
 assert.notEqual(revised.record.revisionId,opened.record.revisionId);
 assert.equal(revised.record.originalCompletedAt,at);
 assert.equal(revised.record.completedAt,later);
 assert.equal(revised.record.items.reduce((sum,row)=>sum+row.quantity,0),3);
 const prior=await select(store,original,{historical:true});
 assert.deepEqual(prior.record,opened.record);
 assert.equal(await prior.isCurrent(),true);
});

test('Blind admission refuses missing, damaged, changed selections and unsupported original grade evidence',async()=>{
 const port=repository();
 assert.equal((await select(port,{...original,revision:12})).status,'changed');
 assert.equal((await select(port,original,{waybill:'other'})).status,'missing');
 assert.equal((await select({readPortableSelection:async()=>({status:'damaged'})})).status,'damaged');
 for(const bad of [{...original,gradeSheets:[]},{...original,partial:true},{...original,clipped:true},
  {...original,events:[mk('dup'),mk('dup')]},
  {...original,events:[{...mk('bad-date'),at:'2026-02-30T00:00:00.000Z'}]}]){
  port.install(bad);
  assert.equal((await select(port,bad)).status,'unsupported');
 }
 const abort=new AbortController();abort.abort();
 await assert.rejects(portableSelection({}, {signal:abort.signal}),{name:'AbortError'});
});

test('Blind verification refuses changed evidence and scope before byte handoff',async()=>{
 const store=repository();
 let active=true;
 const snapshot=await select(store,original,{isSelected:()=>active});
 active=false;assert.equal(await snapshot.isCurrent(),false);
 active=true;
 store.install({...original,events:[mk('scan-1','SKU-A',5)]});
 assert.equal(await snapshot.isCurrent(),false);
});

test('Blind payload rejects fabricated plan, ambiguous grade, duplicate ID and altered totals',async()=>{
 const {record}=await select(repository());
 for(const invalid of [{...record,expected:0},{...record,events:record.events.map((e,i)=>({...e,id:i===1?'scan-1':e.id}))},
  {...record,events:record.events.map((e,i)=>({...e,sequence:i+2}))},
  {...record,items:record.items.map(row=>({...row,quantity:row.quantity+1}))},
  {...record,items:record.items.map(row=>({...row,condition:'invented'}))},
  {...record,parentRevisionIds:[record.revisionId]},
  {...record,events:record.events.map(e=>({...e,code:'ambiguous'}))},
  {...record,omissions:record.omissions.slice(1)}]){
  assert.equal(validatePortableBlind(invalid),false);
  assert.equal(preparePortableBlind(invalid),null);
 }
});

test('Blind checked workbook snapshot preserves zero, missing and source separately without embedding workbook',async()=>{
 const legacyReference={file:'RAW-PRIVATE-CANARY.xlsx',rows:[
  {sku:'SKU-A',checked:0,source:'11월!C2',unused:'RAW-PRIVATE-CANARY'},
  {sku:'SKU-B',checked:null,source:'11월!C3'},
  {sku:'000083',checked:5,source:'12월!C9'},
 ]};
 const legacy={...original,legacyReference};
 const old=repository();old.install(legacy);
 assert.equal((await select(old,legacy)).record.comparison,undefined);
 const donor={...original,fieldInspection:true,legacyReference,operator:'PRIVATE-OPERATOR-CANARY'};
 const store=repository();store.install(donor);
 const s=await select(store,donor);
 assert.equal(s.status,'ready');
 const restored=preparePortableBlind(readArchiveCanonical(archiveCanonicalBytes(s.record)));
 assert.deepEqual(restored.comparison,{basis:'legacy-checked-xlsx',rows:legacyReference.rows.map(({sku,checked,source})=>({sku,checked,source}))});
 assert.ok(Object.isFrozen(restored.comparison.rows[0]));
 assert.equal(restored.events.length,3);
 assert.ok(restored.omissions.includes('referenceWorkbook'));
 assert.ok(!JSON.stringify(restored).includes('CANARY'));
 store.install({...donor,fieldInspection:true,legacyReference:{...legacyReference,rows:[{sku:'SKU-A',source:'11월!C2',checked:1}]}});
 assert.equal(await s.isCurrent(),false);
 for(const rows of [[{sku:'X',source:'s',checked:null}],
  [{sku:'X',source:'s',checked:-1}],
  [{sku:'X',source:'s',checked:1},{sku:'X',source:'t',checked:2}],
  [{sku:'X',source:'s',checked:1,bytes:'not included'}]]){
  assert.equal(validatePortableBlind({...restored,comparison:{basis:'legacy-checked-xlsx',rows}}),false);
 }
});

test('portable store comparison retains a 2,200-item reference and rejects over-limit evidence',async()=>{
 const rows=Array.from({length:2200},(_,i)=>({sku:'SKU-'+(i+1),checked:1,source:'기준!C'+(i+2)}));
 const donor={...original,fieldInspection:true,legacyReference:{file:'synthetic.xlsx',rows}};
 const store=repository();store.install(donor);
 const s=await select(store,donor);
 assert.equal(s.status,'ready');
 const restored=preparePortableBlind(readArchiveCanonical(archiveCanonicalBytes(s.record)));
 assert.deepEqual(restored.comparison.rows,rows);
 const tooMany=Array.from({length:3001},(_,i)=>({sku:'SKU-'+(i+1),checked:1,source:'기준!C'+(i+2)}));
 assert.equal(validatePortableBlind({...restored,comparison:{...restored.comparison,rows:tooMany}}),false);
});
