import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decodeInspectionCompletion,encodeInspectionCompletion,completionSummary,isCompletionSummary} from '../src/platform/inspection-completion-record.js';
import {createInspectionCompletionStore} from '../src/platform/inspection-completions.js';
import {createInspectionHistory} from '../src/platform/inspection-history.js';
import {actionSize,inspectionActionPageKey} from '../src/platform/inspection-action-history.js';
import {outboundWorkingReferenceDigest} from '../src/platform/outbound-working-reference.js';

const at=Date.UTC(2026,11,30),scope={workspaceId:'workspace',workflow:'outbound',referenceId:'reference',workbookId:'workbook',runId:'run',generation:'generation',groupId:'ORDER',box:'BOX',legacy:false};
const key=kind=>JSON.stringify([kind,scope.workspaceId,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]);
const known={sku:'SKU-A',barcode:'A',name:'Product A',known:true},added={sku:'SKU-B',barcode:'B',name:'Product B',known:true};
const row=product=>({group:'ORDER',box:'BOX',external:'external',store:'',country:'',sku:product.sku,barcode:product.barcode,name:product.name,qty:1});
async function fixture(){
 const rows=[row(known),row(added)],scopedReference={version:1,before:await outboundWorkingReferenceDigest(rows.slice(0,1)),after:await outboundWorkingReferenceDigest(rows),rows};
 const actions=[
  {kind:'box-open',innerBox:1},
  {kind:'scan',scanId:'original',input:'A',unit:'each',quantity:1,product:known,outcome:'accepted',innerBox:1},
  {kind:'box-close',innerBox:1},
  {kind:'box-open',innerBox:2},
  {kind:'scan',scanId:'held',input:'B',unit:'each',quantity:1,product:{sku:'',barcode:'B',name:'',known:false},outcome:'unexpected',innerBox:2},
  {kind:'reclassify',scanId:'held',scanSequence:5,innerBox:2,product:added,outcome:'accepted',reference:{before:scopedReference.before,after:scopedReference.after}},
  {kind:'box-close',innerBox:2},
 ].map((action,i)=>({...action,sequence:i+1,id:`action-${i+1}`,at:at+i}));
 const events=[{id:'original',value:'A',at:actions[1].at,unit:'each',innerBox:1,product:known},{id:'held',value:'B',at:actions[4].at,unit:'each',innerBox:2,product:added}];
 const evidence={version:2,count:actions.length,bytes:actions.reduce((sum,a)=>sum+actionSize(a),0),lastId:actions.at(-1).id,workId:'work',partial:false,capped:false};
 const archive={version:5,external:'external',items:[['SKU-A','A','Product A',1,1,''],['SKU-B','B','Product B',1,1,'']],rules:[['',null,null,null],['',null,null,null]]};
 const completion={id:'completed',revision:'revision',completedAt:new Date(at+60).toISOString(),outcome:'matched',events,archive,evidence,scopedReference,drafts:[{key:'draft',revision:'owned'}]};
 const progress={covered:2,excess:0,unverified:0};
 return{completion,actions,evidence,progress};
}

function memory(){
 const map=new Map([[JSON.stringify(['inspection-run',scope.workspaceId,'outbound',scope.referenceId]),{run:scope}]]);
 const request=result=>{const req={result};queueMicrotask(()=>req.onsuccess?.());return req;};
 const store={
  transact(mode,operation){return new Promise(resolve=>operation({get:k=>request(map.get(k)),getAll:range=>request([...map].filter(([k])=>!range||k>=range[0]&&k<=range[1]).map(([,v])=>v)),put:r=>map.set(r.key,structuredClone(r)),add:r=>map.set(r.key,structuredClone(r))},resolve));},
  read:async k=>map.get(k),
 };
 return {map,store};
}

test('scoped Outbound completion has strict schema, owner, comparison, and expected summary',async()=>{
 const {completion,progress}=await fixture();
 const record=encodeInspectionCompletion(key('inspection-record'),completion);
 assert.equal(record.schemaVersion,5);
 assert.equal(decodeInspectionCompletion(record,'outbound').status,'ready');
 for(const edited of [
  {...record,schemaVersion:2}, {...record,key:key('inspection-record').replace('"BOX"','"OTHER"')},
  {...record,evidence:{...record.evidence,version:1}}, {...record,evidence:{...record.evidence,partial:true}},
  {...record,archive:{...record.archive,version:2}}, {...record,archive:{...record.archive,items:record.archive.items.map((item,i)=>i===1?[...item.slice(0,3),2,1,'']:item)}},
  {...record,archive:{...record.archive,rules:[['',null,null,null],['wrong',1,1,1]]}},
 ])assert.equal(decodeInspectionCompletion(edited,'outbound').status,'unsupported');
 assert.equal(decodeInspectionCompletion(record,'inventory').status,'unsupported');
 const summary=completionSummary(key('inspection-summary'),scope,completion,progress);
 assert.equal(summary.scopedExpected,2);assert.equal(isCompletionSummary(summary),true);
 assert.equal(isCompletionSummary({...summary,scopedExpected:undefined}),false);
 assert.equal(isCompletionSummary({...summary,scopedExpected:-1}),false);
});

test('scoped completion writer, historical read and history export refuse changed reference or missing action evidence',async()=>{
 const {completion,actions,evidence,progress}=await fixture();
 const {map,store}=memory();
 const repo=createInspectionCompletionStore({store,now:()=>at+1000,keyRange:(a,b)=>[a,b]});
 await assert.rejects(()=>repo.commit(scope,completion,progress,[],{evidence:{...evidence,version:1},actions}));
 await assert.rejects(()=>repo.commit(scope,completion,{...progress,covered:1,excess:1},[],{evidence,actions}));
 await assert.rejects(()=>repo.commit(scope,{...completion,scopedReference:{...completion.scopedReference,after:'a'.repeat(64)}},progress,[],{evidence,actions}));
 assert.equal(await repo.commit(scope,completion,progress,[],{evidence,actions}),'saved');
 const read=await repo.readHistorical(scope);assert.equal(read.schemaVersion,5);
 assert.equal((await repo.inspect(scope)).record.schemaVersion,5);
 const history=createInspectionHistory(scope.workspaceId,{store,now:()=>at+1000,range:(a,b)=>[a,b]});
 const [entry]=await history.list();assert.equal((await history.read(entry)).snapshot.version,5);
 assert.equal((await history.portableSelection(entry)).status,'ready');
 const summaryKey=key('inspection-summary'),summary=map.get(summaryKey);
 for(const modified of [{...summary,scopedExpected:3},{...summary,progress:{covered:1,excess:1,unverified:0}}]){
  map.set(summaryKey,modified);
  assert.equal(await repo.readHistorical(scope),null);assert.equal((await repo.inspect(scope)).issue,'invalid');
  assert.equal(await history.read(entry),null);assert.equal((await history.portableSelection(entry)).status,'unsupported');
 }
 map.set(summaryKey,summary);
 const pageKey=inspectionActionPageKey(read.key,read.revision,0),saved=map.get(pageKey);map.delete(pageKey);
 assert.equal(await repo.readHistorical(scope),null);assert.equal((await repo.inspect(scope)).issue,'invalid');
 assert.equal(await history.read(entry),null);map.set(pageKey,saved);
 const record=map.get(read.key);record.scopedReference.after='c'.repeat(64);
 assert.equal(await repo.readHistorical(scope),null);assert.equal((await repo.inspect(scope)).issue,'invalid');
 assert.equal(await history.read(entry),null);
});
