import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPortableInventory, validatePortableInventory } from '../src/inspection-archive/inventory.js';
import { decodeInspectionEvents } from '../src/platform/inspection-completion-record.js';
import { captureInventoryInspection } from '../src/platform/inspection-history.js';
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
