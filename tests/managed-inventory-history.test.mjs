import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readInventoryCopy,readOutboundCopy} from '../src/features/cartons/recovery-copy.js';
import {captureInventoryInspection,createInspectionHistory,readInspectionSnapshot} from '../src/platform/inspection-history.js';
import {encodeInspectionCompletion,completionSummary} from '../src/platform/inspection-completion-record.js';
import {cartonScanHistory,scanHistoryWorkbook} from '../src/export/scan-history-xlsx.js';
import {cartonArchiveEntry} from '../src/app/archive-delivery.js';

const at=Date.UTC(2026,1,1),scope={workspaceId:'w',workflow:'inventory',referenceId:'1'.repeat(64),workbookId:'2'.repeat(64),runId:'run',generation:'gen',groupId:'LOC',box:null,legacy:false};
const observation=(recordedAt,name)=>({method:'field',recordedAt,physicalAt:null,importId:null,importRow:null,timeZone:'UTC',result:name?'accepted':'unexpected',product:name?{sku:name,barcode:name+'1',name}:null});
const full={id:'a',value:'A1',at,unit:'case',caseUnitsOverride:4,observation:observation(at,'A')};
const each={id:'b',value:'B1',at:at+2,unit:'each',innerBox:1,observation:observation(at+2,'B')};
const wrong={id:'x',value:'UNKNOWN-RAW',at:at+3,unit:'each',innerBox:1,observation:observation(at+3,null)};
const audit=[{kind:'scan',event:full},{kind:'box-open',innerBox:1,at:at+1},{kind:'scan',event:each},{kind:'scan',event:wrong},
 {kind:'reconcile',innerBox:1,kept:['b'],separated:['x'],at:at+4},{kind:'box-close',innerBox:1,at:at+5}];
const managedInventory={version:1,workId:'work',settings:{capacity:20,command:'NEXT BOX'},innerOpen:0,innerNext:2,audit};
const events=[full,each],reference={version:1,rows:[{sku:'A',barcode:'A1',name:'A',brand:'',qty:4},{sku:'B',barcode:'B1',name:'B',brand:'',qty:1}]};
const rows=reference.rows.map(row=>({...row,expected:row.qty,actual:row.qty}));
const snapshot=captureInventoryInspection({group:{id:'LOC'},box:null,rows,managedInventory}).archive;
const checkpoint={revision:'revision',savedAt:at+6,events,reference,managedInventory};
const key=kind=>JSON.stringify([kind,scope.workspaceId,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]);
const completion={id:'complete',revision:'revision',completedAt:new Date(at+6).toISOString(),outcome:'matched',events,archive:snapshot,managedInventory};

test('managed work copy has distinct format; exact original audit survives decoding and legacy readers cannot reinterpret it',async()=>{
 const file=new Blob([JSON.stringify({format:'beam-managed-inventory-work',version:1,scope,checkpoint})]);
 assert.equal(await readOutboundCopy(file,'w'),null);
 const parsed=await readInventoryCopy(file,'w');
 assert.deepEqual(parsed.record.managedInventory,managedInventory);
 assert.deepEqual(parsed.record.events,events);
 await assert.rejects(readInventoryCopy(new Blob([JSON.stringify({format:'beam-inventory-work',version:1,scope,checkpoint})]),'w'));
 const malformed={...checkpoint,managedInventory:{...managedInventory,audit:audit.slice(0,-2)}};
 await assert.rejects(readInventoryCopy(new Blob([JSON.stringify({format:'beam-managed-inventory-work',version:1,scope,checkpoint:malformed})]),'w'));
});

test('version4 snapshot and exact validated managed state reach local history and queued archive',async()=>{
 assert.equal(snapshot.version,4);
 assert.equal(captureInventoryInspection({group:{id:'LOC'},box:null,rows}).archive.version,3);
 assert.equal(readInspectionSnapshot({...snapshot,rules:[]}),null);
 const raw=encodeInspectionCompletion(key('inspection-record'),completion);
 const summary=completionSummary(key('inspection-summary'),scope,completion,{covered:5,excess:0,unverified:0});
 const reader=record=>createInspectionHistory('w',{now:()=>at+1000,range:()=>null,store:{
  read:async requested=>requested===raw.key?record:null,
  transact(_,op){return new Promise(resolve=>{const request={result:[summary]};op({getAll:()=>request},resolve);request.onsuccess();});},
 }});
 const [entry]=await reader(raw).list();
 const value=await reader(raw).read(entry);
 assert.equal(value.snapshot.version,4);
 assert.deepEqual(value.managedInventory,managedInventory);
 assert.equal(await reader({...raw,archive:{...snapshot,version:3}}).read(entry),null);
 const forgedItems=snapshot.items.map((item,i)=>i===0?[...item.slice(0,4),item[4]+1,item[5]]:item);
 assert.equal(await reader({...raw,archive:{...snapshot,items:forgedItems}}).read(entry),null);
 const delivery=cartonArchiveEntry({provider:'archive-inbox',destination:'d',generation:'g'},scope,completion);
 assert.deepEqual(JSON.parse(delivery.text).source.managedInventory,managedInventory);
 assert.throws(()=>cartonArchiveEntry({provider:'archive-inbox',destination:'d',generation:'g'},scope,{...completion,managedInventory:undefined}));
 assert.throws(()=>cartonArchiveEntry({provider:'archive-inbox',destination:'d',generation:'g'},scope,{...completion,managedInventory:{...managedInventory,audit:audit.slice(0,-1)}}));
});

test('managed XLSX first sheet retains only accepted counts, separated input remains explicit in action history',async()=>{
 const projected=events.map(event=>({...event,sku:event.observation.product.sku,barcode:event.value,qty:event.caseUnitsOverride??1,covered:event.caseUnitsOverride??1,key:event.id,coverageEligible:true}));
 const result=cartonScanHistory({mode:'inventory',scope:'LOC',events:projected,managedInventory});
 assert.equal(result.coverage,'managedInventory');
 assert.deepEqual(result.accepted.map(row=>[row.id,row.quantity]),[['a',4],['b',1]]);
 assert.equal(result.exceptions.length,0);
 assert.equal(result.audit.find(row=>row.id==='x'&&row.action==='scan').status,'removed');
 const separated=result.audit.find(row=>row.id==='x'&&row.action==='reconcile');
 assert.equal(separated.status,'separated');
 assert.equal(separated.input,'UNKNOWN-RAW');
 assert.equal(separated.note,'Inner carton: 1');
 const bytes=Buffer.from(await scanHistoryWorkbook(result,true).arrayBuffer());
 assert.ok(bytes.includes('Recorded managed inventory action history'));
 assert.throws(()=>cartonScanHistory({mode:'inventory',scope:'LOC',events:projected,managedInventory:{...managedInventory,audit:audit.slice(0,-1)}}));
});

test('managed v2 XLSX preserves original unknown and explicit reference reclassification in audit; accepted sheet contains projected SKU only',async()=>{
 const known={...wrong,observation:observation(wrong.at,'C')};
 const changes=[{scanId:wrong.id,observation:known.observation}];
 const scoped={...managedInventory,version:2,audit:[
  ...audit.slice(0,4),
  {kind:'reclassify',innerBox:1,at:at+4,reference:{before:'a'.repeat(64),after:'b'.repeat(64)},changes},
  {...audit[4],kept:['b','x'],separated:[]},
  audit[5],
 ]};
 const projected=[...events,known].map(event=>({...event,sku:event.observation.product.sku,barcode:event.observation.product.barcode,
  qty:event.caseUnitsOverride??1,covered:event.caseUnitsOverride??1,key:event.id,coverageEligible:true}));
 const result=cartonScanHistory({mode:'inventory',scope:'LOC',events:projected,managedInventory:scoped});
 assert.deepEqual(result.accepted.map(row=>[row.id,row.sku,row.quantity]),[['a','A',4],['b','B',1],['x','C',1]]);
 assert.deepEqual(result.audit.filter(row=>row.id==='x').map(row=>[row.action,row.observed,row.sku,row.input]),[
  ['scan','unexpected',undefined,'UNKNOWN-RAW'],['reclassify','accepted','C','UNKNOWN-RAW'],['reconcile','accepted','C','UNKNOWN-RAW'],
 ]);
 const bytes=Buffer.from(await scanHistoryWorkbook(result,true).arrayBuffer());
 assert.ok(bytes.includes('reclassified'));
 assert.ok(bytes.includes('reclassify'));
});
