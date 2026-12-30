import assert from 'node:assert/strict';
import {test} from 'node:test';
import {outboundWorkingReferenceDigest,decodeOutboundScopedReference,outboundScopedReferenceProof} from '../src/platform/outbound-working-reference.js';
import {decodeOutboundDraft,outboundDraftKey} from '../src/features/cartons/draft-record.js';
import {writeOutboundCheckpoint,readOutboundCheckpoint,outboundDraftSummaryKey,restoreOutboundCopy} from '../src/features/cartons/draft-evidence.js';
import {readOutboundCopy,outboundCopyFormat} from '../src/features/cartons/recovery-copy.js';
import {actionSize} from '../src/platform/inspection-action-history.js';

const order='ORDER',box='BOX',workspaceId='workspace',key=outboundDraftKey(workspaceId,order,box),at=1000;
const row={group:order,box,external:'external',store:'',country:'',sku:'A',barcode:'A1',name:'A',qty:1};
const rows=[row],candidateRows=[row,{...row,sku:'B',barcode:'B1',name:'B'}];
const unknown={known:false,sku:'',barcode:'',name:''},known={known:true,sku:'B',barcode:'B1',name:'B'};
const oldEvent={id:'scan',value:'B1',at:at+1,unit:'each',innerBox:1,product:unknown};
const newEvent={...oldEvent,product:known};
const manifest=(actions,version)=>({version,count:actions.length,bytes:actions.reduce((n,a)=>n+actionSize(a),0),partial:false,capped:false,lastId:actions.at(-1).id});
function capture(actions,version){
 return {manifest:manifest(actions,version),idAt:n=>actions[n-1]?.id,tail:start=>actions.slice(start)};
}
async function fixture(){
 const before=await outboundWorkingReferenceDigest(rows),after=await outboundWorkingReferenceDigest(candidateRows);
 const scopedReference=decodeOutboundScopedReference({version:1,before,after,rows:candidateRows},order,box);
 const originalActions=[{kind:'box-open',id:'open',sequence:1,at,innerBox:1},{kind:'scan',id:'obs',sequence:2,at:at+1,scanId:'scan',input:'B1',unit:'each',quantity:1,product:unknown,outcome:'unexpected',innerBox:1}];
 const actions=[...originalActions,{kind:'reclassify',id:'reclassify',sequence:3,at:at+2,scanId:'scan',scanSequence:2,innerBox:1,product:known,outcome:'accepted',reference:{before,after}}];
 const prior={schemaVersion:4,key,workspaceId,order,box,jobId:'job',revision:'old',savedAt:at,rows,localRecovery:true,managedLoose:true,looseBoxSettings:{capacity:20,command:'NEXT BOX'},innerOpen:1,innerNext:2,events:[oldEvent],run:{referenceId:'ref',runId:'run'},actionManifest:manifest(originalActions,1)};
 const entry={...prior,schemaVersion:5,revision:'new',savedAt:at+2,events:[newEvent],scopedReference,actionManifest:manifest(actions,2)};
 return {prior,entry,originalActions,actions};
}
const actionKey=n=>JSON.stringify(['outbound-actions',workspaceId,'job',String(n).padStart(8,'0')]);
function memoryStore(prior,actions){
 const values=new Map(),writes=[];
 if(prior)values.set(key,prior);
 for(const action of actions)values.set(actionKey(action.sequence),{key:actionKey(action.sequence),action});
 const request=result=>{const r={result};queueMicrotask(()=>r.onsuccess());return r;};
 return {values,writes,transact(_mode,op){return new Promise(resolve=>{
  op({
   get:k=>request(values.get(k)),
   getAll:(_range,count)=>request([...values.values()].filter(v=>v.action).sort((a,b)=>a.action.sequence-b.action.sequence).slice(0,count)),
   put:v=>{writes.push(v);values.set(v.key,v);},
   add:v=>{if(values.has(v.key))throw Error('duplicate');writes.push(v);values.set(v.key,v);},
   delete:k=>values.delete(k),
   transaction:{abort:()=>resolve(false)},
  },resolve);
 });}};
}

test('scoped Outbound immutable original/candidate digests and copy proof reject wrong schema or modified evidence',async()=>{
 const {entry,actions}=await fixture();
 assert.ok(decodeOutboundDraft(entry,workspaceId,key));
 assert.ok(await outboundScopedReferenceProof(entry.scopedReference,entry.rows));
 assert.equal(decodeOutboundDraft({...entry,schemaVersion:4},workspaceId,key),null);
 assert.equal(decodeOutboundDraft({...entry,localRecovery:false},workspaceId,key),null);
 assert.equal(decodeOutboundDraft({...entry,actionManifest:{...entry.actionManifest,partial:true}},workspaceId,key),null);
 const file=(draft=entry,evidence=actions)=>new Blob([JSON.stringify({format:outboundCopyFormat,version:1,runGeneration:'gen',draft,actions:evidence})]);
 assert.deepEqual((await readOutboundCopy(file(),workspaceId)).entry.scopedReference,entry.scopedReference);
 await assert.rejects(readOutboundCopy(file({...entry,rows:[{...row,name:'edited'}]}),workspaceId));
 await assert.rejects(readOutboundCopy(file({...entry,scopedReference:{...entry.scopedReference,rows}}),workspaceId));
 await assert.rejects(readOutboundCopy(file(entry,actions.map(a=>a.kind==='reclassify'?{...a,reference:{...a.reference,before:'7'.repeat(64)}}:a)),workspaceId));
});

test('scoped CAS requires exact managed prior, revision, original action prefix, and complete readback',async()=>{
 const previous=globalThis.IDBKeyRange;globalThis.IDBKeyRange={bound:()=>null};
 try{
  const {prior,entry,originalActions,actions}=await fixture(),state=capture(actions,2);
  const missing=memoryStore(null,[]);
  assert.equal(await writeOutboundCheckpoint(missing,entry,'old',state),false);
  const stale=memoryStore({...prior,revision:'another'},originalActions);
  assert.equal(await writeOutboundCheckpoint(stale,entry,'old',state),false);
  const tampered=memoryStore(prior,originalActions.map(a=>a.kind==='scan'?{...a,at:a.at+1}:a));
  assert.equal(await writeOutboundCheckpoint(tampered,entry,'old',state),false);
  assert.equal(tampered.writes.length,0);
  const store=memoryStore(prior,originalActions);
  assert.equal(await writeOutboundCheckpoint(store,entry,'old',state),true);
  assert.deepEqual((await readOutboundCheckpoint(store,entry)).actionCapture.tail(0),actions);
  assert.equal(store.values.get(outboundDraftSummaryKey(key)).revision,'new');
  const attemptedDowngrade={...prior,revision:'downgrade'};
  assert.equal(await writeOutboundCheckpoint(store,attemptedDowngrade,'new',capture(originalActions,1)),false);
  store.values.delete(actionKey(3));
  assert.equal(await readOutboundCheckpoint(store,entry),null);
 }finally{globalThis.IDBKeyRange=previous;}
});


test('sealed scoped copy only accepts an exact existing body and complete action stream',async()=>{
 const previous=globalThis.IDBKeyRange;globalThis.IDBKeyRange={bound:()=>null};
 try{
  const {entry,actions}=await fixture();
  const store=memoryStore(entry,actions);
  const summaryKey=outboundDraftSummaryKey(key);
  store.values.set(summaryKey,{key:summaryKey,revision:entry.revision,copyJob:entry.jobId,copyDigest:'sealed',localRecovery:true});
  const restore=()=>restoreOutboundCopy(store,entry,actions,'sealed',()=>true);
  assert.equal(await restore(),true);
  store.values.set(key,{...entry,innerOpen:0});
  assert.equal(await restore(),false);
  assert.equal(store.values.get(key).innerOpen,0);
  store.values.set(key,entry);
  store.values.delete(actionKey(3));
  assert.equal(await restore(),false);
  assert.equal(store.values.has(actionKey(3)),false);
  store.values.set(actionKey(3),{key:actionKey(3),action:{...actions[2],at:9999}});
  assert.equal(await restore(),false);
  assert.equal(store.writes.length,0);
 }finally{globalThis.IDBKeyRange=previous;}
});
