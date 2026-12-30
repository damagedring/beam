import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPortableInventory, validatePortableInventory } from '../src/inspection-archive/inventory.js';
import { decodeInspectionEvents } from '../src/platform/inspection-completion-record.js';
import { captureInventoryInspection } from '../src/platform/inspection-history.js';
import { createInspectionFileCodec } from '../src/inspection-archive/protected-file.js';
import { captureInventoryObservation } from '../src/platform/inventory-observation.js';

const imported=Date.parse('2026-12-13T16:00:01.023Z');
const completedAt='2026-12-13T16:01:00.000Z';
const common={name:'재킷 ユニコード',sku:'000012',barcode:'0012345678901'};
const syntheticUnknown='PRIVATE_BADGE_NEVER_INCLUDE';
const importId='f927683d-6b19-4434-82c4-6b7b0ad592ca';
function source(carton=null){
 const items=[
  {...common,expected:1,actual:2},
  {sku:syntheticUnknown,barcode:syntheticUnknown,name:syntheticUnknown,expected:0,actual:1,unregistered:true},
 ];
 const raw=[{...common,key:'known',result:'accepted'},{...common,key:'known',result:'excess'},
    {key:null,result:'unexpected'}].map((event,i)=>({
      id:'count-'+(i+1),unit:'each',at:imported,
      value:i===2?syntheticUnknown:common.barcode,
      observation:captureInventoryObservation({...event,at:imported},{pasteId:importId,pasteRow:[1,3,5][i]}),
    }));
 const events=decodeInspectionEvents(raw,'inventory');
 return {snapshot:captureInventoryInspection({group:{id:'로케이션-001'},box:carton,rows:items}).archive,
  revision:'completed-0001',outcome:'difference',completedAt,events,
  lineage:{root:['synthetic-workspace','inventory','private-reference','round-0001','로케이션-001',carton],parent:null,originalCompletedAt:completedAt}};
}

test('selected Inventory count preserves paste rows, import time, overage and unregistered count without raw free-text',async()=>{
 const ready=await loadPortableInventory({source:source(),isCurrent:async()=>true});
 assert.equal(ready.status,'ready');
 const {record}=ready;
 assert.equal(record.location,'로케이션-001');
 assert.equal(record.method,'location');
 assert.equal(record.carton,null);
 assert.deepEqual(record.events.map(event=>[event.sequence,event.observation.importRow,event.observation.recordedAt,event.observation.physicalAt,event.observation.result]),
  [[1,1,imported,null,'accepted'],[2,3,imported,null,'excess'],[3,5,imported,null,'unexpected']]);
 assert.deepEqual(record.items,[[common.sku,common.barcode,common.name,1,2,''],['','','',0,1,'unknown']]);
 assert.ok(!JSON.stringify(record).includes(syntheticUnknown));
 assert.ok(!JSON.stringify(record).includes('private-reference'));
 assert.equal(validatePortableInventory(record),true);
 for(const change of [
  value=>{value.events[0].observation.physicalAt=imported;},
  value=>{value.events[1].observation.importRow=1;},
  value=>{value.events[1].sequence=1;},
  value=>{value.events[1].id=value.events[0].id;},
  value=>{value.events[2].input=syntheticUnknown;},
  value=>{value.carton='0007';},
  value=>{value.items[0][4]=1;},
 ]){
  const corrupted=structuredClone(record);change(corrupted);assert.equal(validatePortableInventory(corrupted),false);
 }
});

test('valid whole and carton completions remain separate and old records do not invent import time',async()=>{
 const make=source=>loadPortableInventory({source,isCurrent:async()=>true});
 const whole=await make(source()),carton=await make(source('0007'));
 assert.equal(carton.record.method,'carton');assert.equal(carton.record.carton,'0007');
 assert.notEqual(whole.record.workId,carton.record.workId);
 const legacy=source();legacy.snapshot.version=1;
 assert.equal((await make(legacy)).status,'unsupported');
 const missing=source();delete missing.events[0].observation;
 assert.equal((await make(missing)).status,'unsupported');
 let read=0;
 assert.equal((await loadPortableInventory({source:source(),isCurrent:async()=>++read===1})).status,'changed');
 const original=source('0007'), correction=source('0007');
 correction.revision='completed-0002';correction.lineage.parent=original.revision;
 correction.completedAt='2026-12-13T16:31:00.000Z';
 const corrected=await make(correction);
 assert.equal(corrected.record.workId,carton.record.workId);
 assert.deepEqual(corrected.record.parentRevisionIds,[original.revision]);
 assert.equal(corrected.record.originalCompletedAt,original.completedAt);
});

function managedSource(carton=null){
 const at=imported,known=(id,{unit='each',quantity=1,innerBox,source}={})=>({
  id,value:common.barcode,at,unit,...(unit==='case'?{caseUnitsOverride:quantity}:{}),
  ...(innerBox===undefined?{}:{innerBox}),observation:captureInventoryObservation({...common,key:'known',at,result:'accepted'},source),
 });
 const unknown={id:'separate-1',value:syntheticUnknown,at,unit:'each',innerBox:1,
  observation:captureInventoryObservation({key:null,at,result:'unexpected'},'camera')};
 const full=known('full-1',{unit:'case',quantity:4});
 const one=known('piece-1',{innerBox:1,source:{pasteId:importId,pasteRow:2}});
 const two=known('piece-2',{innerBox:1,source:{pasteId:importId,pasteRow:4}});
 const canceled=known('cancel-1',{innerBox:1});
 const audit=[
  {kind:'scan',event:full},{kind:'box-open',innerBox:1,at},
  {kind:'scan',event:one},{kind:'scan',event:two},{kind:'scan',event:unknown},
  {kind:'reconcile',innerBox:1,kept:[one.id,two.id],separated:[unknown.id],at},
  {kind:'scan',event:canceled},{kind:'undo',scanId:canceled.id,at},
  {kind:'box-close',innerBox:1,at},
 ];
 return {snapshot:{version:4,external:'',items:[[common.sku,common.barcode,common.name,6,6,'']]},
  revision:'managed-revision',outcome:'matched',completedAt,
  events:[full,one,two],
  managedInventory:{version:1,workId:'private-local-attempt',settings:{capacity:20,command:'PRIVATE_CUSTOM_COMMAND'},
   innerOpen:0,innerNext:2,audit},
  lineage:{root:['synthetic-workspace','inventory','private-reference','round-0001','로케이션-001',carton],
   parent:null,originalCompletedAt:completedAt},
 };
}

test('managed portable inventory preserves exact quantities, grouped original evidence, reconciliation and undo without raw unknowns',async()=>{
 const ready=await loadPortableInventory({source:managedSource(),isCurrent:async()=>true});
 assert.equal(ready.status,'ready');
 const {record}=ready;
 assert.equal(record.portableVersion,1);
 assert.deepEqual(record.events.map(event=>[event.id,event.sequence,event.unit,event.quantity,event.innerBox]),[
  ['full-1',1,'FULL',4,undefined],['piece-1',2,'EA',1,1],['piece-2',3,'EA',1,1],
 ]);
 assert.deepEqual(record.audit.map(action=>action.kind),['scan','box-open','scan','scan','scan','reconcile','scan','undo','box-close']);
 assert.equal(record.audit[4].event.input,null);
 assert.equal(record.audit[4].event.observation.method,'camera');
 assert.deepEqual(record.audit[5].separated,['separate-1']);
 assert.equal(record.audit[7].scanId,'cancel-1');
 assert.ok(record.omissions.includes('unverifiedInput'));
 assert.ok(record.omissions.includes('pastePhysicalTime'));
 assert.ok(!record.omissions.includes('undoActions'));
 const serialized=JSON.stringify(record);
 for(const privateText of [syntheticUnknown,'private-local-attempt','PRIVATE_CUSTOM_COMMAND','private-reference'])assert.ok(!serialized.includes(privateText));
 assert.equal(validatePortableInventory(record),true);
 const legacy=await loadPortableInventory({source:source(),isCurrent:async()=>true});
 assert.equal(record.workId,legacy.record.workId); // same lineage identity, not a second inspection
});

test('managed projection rejects forged effective observations, quantities, partitions, action order, privacy and downgrade',async()=>{
 const {record}=await loadPortableInventory({source:managedSource(),isCurrent:async()=>true});
 for(const change of [
  value=>{value.events[0].quantity=3;},
  value=>{value.events[1].innerBox=2;},
  value=>{value.events[1].input='different barcode';},
  value=>{value.events[1].observation.product.name='different product';},
  value=>{value.audit[0].event.quantity=3;},
  value=>{value.audit[0].event.innerBox=1;},
  value=>{value.audit[4].event.input=syntheticUnknown;},
  value=>{value.audit[5].kept.push('separate-1');value.audit[5].separated=[];},
  value=>{value.audit[5].kept=['piece-1'];},
  value=>{value.audit[7].scanId='piece-1';},
  value=>{value.audit.pop();},
  value=>{value.audit[2].event.observation.physicalAt=imported;},
  value=>{value.audit[3].event.observation.importRow=2;},
  value=>{value.items[0][4]=5;},
  value=>{value.omissions=value.omissions.filter(item=>item!=='unverifiedInput');},
  value=>{value.omissions.push('undoActions');},
  value=>{delete value.portableVersion;},
  value=>{value.settings={command:'secret'};},
 ]){
  const corrupted=structuredClone(record);change(corrupted);
  assert.equal(validatePortableInventory(corrupted),false);
 }
 const downgraded=managedSource();downgraded.snapshot.version=3;
 assert.equal((await loadPortableInventory({source:downgraded,isCurrent:async()=>true})).status,'unsupported');
 const forged=managedSource();forged.events[0]={...forged.events[0],caseUnitsOverride:3};
 assert.equal((await loadPortableInventory({source:forged,isCurrent:async()=>true})).status,'unsupported');
 let reads=0;
 assert.equal((await loadPortableInventory({source:managedSource(),isCurrent:async()=>++reads===1})).status,'changed');
});

test('managed Inventory portable evidence survives actual canonical frame and reopen',async()=>{
 const {record}=await loadPortableInventory({source:managedSource('BOX-1'),isCurrent:async()=>true});
 const codec=createInspectionFileCodec({validateProjection:validatePortableInventory});
 const packed=await codec.seal(record,{mode:'plain',authorize:()=>true});
 const opened=await codec.open(new Blob([packed.file]),{mode:'plain',authorize:()=>true});
 assert.deepEqual(opened.record,record);
 assert.equal(opened.record.audit[4].event.input,null);
});

function reclassifiedSource(){
 const source=managedSource();
 const {audit}=source.managedInventory;
 const original=audit[4].event;
 const observation={...original.observation,result:'accepted',product:{sku:'new-SKU',barcode:'new-barcode',name:'New authorized item'}};
 const changed={...original,observation};
 source.managedInventory.version=2;
 audit.splice(5,1,
  {kind:'reclassify',innerBox:1,at:imported,reference:{before:'a'.repeat(64),after:'b'.repeat(64)},changes:[{scanId:original.id,observation}]},
  {kind:'reconcile',innerBox:1,at:imported,kept:['piece-1','piece-2',original.id],separated:[]});
 source.events.push(changed);
 source.snapshot.items.push(['new-SKU','new-barcode','New authorized item',1,1,'']);
 return source;
}

test('managed v2 preserves original unknown observation and explicit new identity; raw input stays redacted after recognition',async()=>{
 const ready=await loadPortableInventory({source:reclassifiedSource(),isCurrent:async()=>true});
 assert.equal(ready.status,'ready');
 const {record}=ready;
 assert.equal(record.portableVersion,2);
 const original=record.audit[4].event,change=record.audit[5],projected=record.events[3];
 assert.equal(original.observation.result,'unexpected');
 assert.equal(original.observation.product,null);
 assert.equal(projected.observation.result,'accepted');
 assert.equal(projected.observation.product.sku,'new-SKU');
 assert.equal(projected.input,null);
 assert.equal(original.input,null);
 assert.deepEqual(change.changes,[{scanId:original.id,observation:projected.observation}]);
 assert.ok(record.omissions.includes('unverifiedInput'));
 assert.ok(!JSON.stringify(record).includes(syntheticUnknown));
 assert.ok(!JSON.stringify(record).includes('PRIVATE_CUSTOM_COMMAND'));
 assert.equal(validatePortableInventory(record),true);
 const codec=createInspectionFileCodec({validateProjection:validatePortableInventory});
 const packed=await codec.seal(record,{mode:'plain',authorize:()=>true});
 const opened=await codec.open(new Blob([packed.file]),{mode:'plain',authorize:()=>true});
 assert.deepEqual(opened.record,record);
});

test('managed v2 rejects modified original, fabricated reclassification, stale identity, invalid reference binding or raw input disclosure',async()=>{
 const {record}=await loadPortableInventory({source:reclassifiedSource(),isCurrent:async()=>true});
 for(const change of [
  value=>{value.portableVersion=1;},
  value=>{value.events[3].input=syntheticUnknown;},
  value=>{value.audit[4].event.input=syntheticUnknown;},
  value=>{value.audit[5].changes[0].observation.recordedAt+=1;},
  value=>{value.audit[5].changes[0].scanId='piece-1';},
  value=>{value.audit[5].changes.push(value.audit[5].changes[0]);},
  value=>{value.audit[5].changes[0].observation.product.name='Forged projection';},
  value=>{value.audit[5].reference.before='not-a-digest';},
  value=>{value.audit[5].reference.after=value.audit[5].reference.before;},
  value=>{value.audit[5].reference.filename='private-workbook';},
  value=>{value.audit.splice(5,1);},
  value=>{value.omissions=value.omissions.filter(item=>item!=='unverifiedInput');},
 ]){
  const corrupted=structuredClone(record);change(corrupted);
  assert.equal(validatePortableInventory(corrupted),false);
 }
});
