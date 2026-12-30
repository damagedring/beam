import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inventoryWorkingReferenceDigest,managedInventoryReferenceMatchesArchive} from '../src/platform/inventory-working-reference.js';
import {decodeInventoryCheckpoint,inventoryCheckpointKey,inventoryCheckpointKind} from '../src/platform/inventory-checkpoint-record.js';
import {decodeInspectionCompletion,encodeInspectionCompletion} from '../src/platform/inspection-completion-record.js';
import {readInventoryCopy,readOutboundCopy} from '../src/features/cartons/recovery-copy.js';

const at=Date.UTC(2026,0,1);
const scope={workspaceId:'w',workflow:'inventory',referenceId:'1'.repeat(64),workbookId:'2'.repeat(64),runId:'run',generation:'gen',groupId:'LOC',box:null,legacy:false};
const originalReference={version:1,rows:[{sku:'A',barcode:'A1',name:'A',brand:'',qty:1}]};
const reference={version:1,rows:[...originalReference.rows,{sku:'B',barcode:'B1',name:'B',brand:'',qty:1}]};
const observation=(recordedAt,name)=>({method:'field',recordedAt,physicalAt:null,importId:null,importRow:null,timeZone:'UTC',result:name?'accepted':'unexpected',product:name?{sku:name,barcode:name+'1',name}:null});
const a={id:'a',value:'A1',at:at+1,unit:'each',innerBox:1,observation:observation(at+1,'A')};
const b={id:'b',value:'B1',at:at+2,unit:'each',innerBox:1,observation:observation(at+2,null)};
const changed={...b,observation:observation(b.at,'B')};
const archive={version:4,external:'',items:[['A','A1','A',1,1,''],['B','B1','B',1,1,'']]};
async function fixture(){
 const transition={kind:'reclassify',innerBox:1,at:at+3,reference:{before:await inventoryWorkingReferenceDigest(originalReference),after:await inventoryWorkingReferenceDigest(reference)},changes:[{scanId:'b',observation:changed.observation}]};
 const managedInventory={version:2,workId:'work',settings:{capacity:20,command:'NEXT BOX'},innerOpen:0,innerNext:2,audit:[
  {kind:'box-open',innerBox:1,at},{kind:'scan',event:a},{kind:'scan',event:b},transition,{kind:'reconcile',innerBox:1,kept:['a','b'],separated:[],at:at+4},{kind:'box-close',innerBox:1,at:at+5}]};
 const events=[a,changed],checkpoint={revision:'revision',savedAt:at+6,events,reference,managedInventory};
 const completion={id:'complete',revision:'revision',completedAt:new Date(at+6).toISOString(),outcome:'matched',events,managedInventory,managedReference:reference,archive};
 return {checkpoint,completion};
}
test('scoped reference digest uses only validated canonical rows and archive matches all expected quantities exactly',async()=>{
 assert.equal(await inventoryWorkingReferenceDigest({...reference,notPersisted:'ignored'}),await inventoryWorkingReferenceDigest(reference));
 assert.notEqual(await inventoryWorkingReferenceDigest(originalReference),await inventoryWorkingReferenceDigest(reference));
 assert.equal(managedInventoryReferenceMatchesArchive(reference,archive),true);
 assert.equal(managedInventoryReferenceMatchesArchive(reference,{...archive,items:archive.items.slice(0,1)}),false);
 assert.equal(managedInventoryReferenceMatchesArchive(reference,{...archive,items:[...archive.items,['A','A1','A',1,1,'']]}),false);
});
test('scoped local checkpoint requires version4, whole or carton/local scope, and distinct copy with verified candidate hash',async()=>{
 const {checkpoint}=await fixture();
 const raw={key:inventoryCheckpointKey(scope),kind:inventoryCheckpointKind,schemaVersion:4,...checkpoint};
 assert.deepEqual(decodeInventoryCheckpoint(scope,raw).managedInventory,checkpoint.managedInventory);
 for(const malformed of [{...raw,schemaVersion:3},{...raw,reference:undefined},{...raw,recoveryBinding:'f'.repeat(64)}])
  assert.throws(()=>decodeInventoryCheckpoint(scope,malformed));
 const part={...scope,box:'carton'};
 assert.deepEqual(decodeInventoryCheckpoint(part,{...raw,key:inventoryCheckpointKey(part)}).reference,reference);
 const file=payload=>new Blob([JSON.stringify({format:'beam-scoped-inventory-work',version:1,scope,checkpoint:payload})]);
 assert.equal(await readOutboundCopy(file(checkpoint),'w'),null);
 assert.deepEqual((await readInventoryCopy(file(checkpoint),'w')).record.reference,reference);
 await assert.rejects(readInventoryCopy(file({...checkpoint,reference:originalReference}),'w'));
});
test('scoped completion requires version4, effective reference and exact expected comparison; v1 and Outbound cannot reinterpret it',async()=>{
 const {completion}=await fixture();
 const raw=encodeInspectionCompletion('key',completion);
 assert.equal(raw.schemaVersion,4);
 const decoded=decodeInspectionCompletion(raw,'inventory');
 assert.equal(decoded.status,'ready');
 assert.deepEqual(decoded.completion.managedReference,reference);
 assert.equal(decoded.completion.managedInventory.audit[2].event.observation.product,null);
 for(const candidate of [{...raw,schemaVersion:3},{...raw,managedReference:undefined},{...raw,managedReference:originalReference}])
  assert.equal(decodeInspectionCompletion(candidate,'inventory').status,'unsupported');
 assert.equal(decodeInspectionCompletion(raw,'outbound').status,'unsupported');
});

test('history cannot expose a modified scoped reference with unchanged comparison rows',async()=>{
 const {completion}=await fixture();
 const {createInspectionHistory}=await import('../src/platform/inspection-history.js');
 const {completionSummary}=await import('../src/platform/inspection-completion-record.js');
 const keyFor=kind=>JSON.stringify([kind,scope.workspaceId,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]);
 const raw=encodeInspectionCompletion(keyFor('inspection-record'),completion);
 const summary=completionSummary(keyFor('inspection-summary'),scope,completion,{covered:2,excess:0,unverified:0});
 const reader=body=>createInspectionHistory('w',{now:()=>at+1000,range:()=>null,store:{
  read:async requested=>requested===raw.key?body:null,
  transact(_,op){return new Promise(resolve=>{const request={result:[summary]};op({getAll:()=>request},resolve);request.onsuccess();});},
 }});
 const [entry]=await reader(raw).list();
 assert.deepEqual((await reader(raw).read(entry)).managedReference,reference);
 const tampered={...raw,managedReference:{version:1,rows:reference.rows.map(row=>({...row,brand:'tampered'}))}};
 // Brand is not represented in the display comparison and alone does not
 // change quantities, so this specifically tests the independent digest.
 assert.equal(decodeInspectionCompletion(tampered,'inventory').status,'ready');
 assert.equal(await reader(tampered).read(entry),null);
});
