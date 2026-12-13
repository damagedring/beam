import assert from 'node:assert/strict';
import test from 'node:test';
import { attachReturnArchive,capturePortableReturns,createReturnPortableSource,returnArchiveMatchesConfirmation,
 splitReturnArchive,validatePortableReturns } from '../src/inspection-archive/returns.js';

const reference='a'.repeat(64),receipt='ASN-0004',batch='job-0008',at='2026-12-13T14:00:00.000Z';
const scope={workspace:'local',batch,receipt,completedAt:at};
const capturedScan={id:'e-0003',receipt,batch,barcode:'0012345',sku:'SKU-0002',qty:1,at,sequence:8,
 holdOrigin:'ASN-0002',inputSource:'scanner',grade:'A',boxLabel:'00031'};
const heldScan={id:'e-0004',batch,barcode:'UNKNOWN-SECRET-CANARY',qty:2,at,sequence:9,
 holdOrigin:receipt,inputSource:'camera'};
const siblingHeld={...heldScan,id:'sibling',holdOrigin:'ASN-SIBLING',barcode:'SIBLING-EVENT-CANARY'};
const rows=[{sku:'SKU-0002',barcode:'0012345',name:'Fictional 재킷',expected:1,actual:1}];
const original={receipt,batch,at,outcome:'difference',
 signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[capturedScan],[heldScan,siblingHeld]])};

function archived(){
 return capturePortableReturns({confirmation:original,reference,rows,assigned:[capturedScan],pending:[heldScan],
  audit:[{action:'ASN 밖 입력 보류',receipt:'ASN-0002',timezone:'Asia/Seoul',offsetMinutes:540,
   at,events:[capturedScan],note:'PRIVATE-AUDIT-CANARY'}],store:'Fictional 매장',waybills:{physical:'000123',asn:'000456'},
  revisionId:'revision-0001'});
}
function checkpoint(confirmation){
 return {revision:'durable-checkpoint',text:JSON.stringify({format:'beam-return-recovery',version:2,workspaceId:'local',
  source:'asn-baseline',envelope:{format:'logistics-work-delta',version:1,reference:{root:'b'.repeat(64)},
  work:{currentBatch:confirmation.batch,confirmations:[confirmation],scans:[capturedScan],customerNames:{secret:'CONTACT-CANARY'},
   workSheets:[{currentBatch:'SIBLING-CANARY',confirmations:[]}]}}})};
}

test('portable selected ASN preserves observed and assigned, holds pending outside count, and never includes sibling/contact/raw inputs',async()=>{
 const archive=archived();
 assert.ok(validatePortableReturns(archive));
 assert.ok(returnArchiveMatchesConfirmation(original,archive));
 const value=checkpoint({...original,archive});
 const repo=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>value});
 const selected=await repo.portableSelection(scope);
 assert.equal(selected.status,'ready');
 assert.equal(selected.record.physicalWaybill,'000123');
 assert.equal(selected.record.asnWaybill,'000456');
 assert.deepEqual(selected.record.items,[['SKU-0002','0012345','Fictional 재킷',1,1,'']]);
 assert.deepEqual(selected.record.events.map(event=>[event.observedAsn,event.assignedAsn,event.quantity,event.sequence]),
  [['ASN-0002',receipt,1,8],[receipt,null,2,9]]);
 assert.equal(selected.record.events[0].grade,'A');
 assert.equal(selected.record.events[0].carton,'00031');
 assert.equal(selected.record.events[0].timezone,'Asia/Seoul');
 assert.equal(selected.record.events[1].timezone,null);
 assert.ok(await selected.isCurrent());
 assert.ok(Object.isFrozen(selected.record.events[0]));
 assert.doesNotMatch(JSON.stringify(selected.record),/CANARY|ASN-SIBLING|SIBLING-EVENT|signature/);
});

test('missing, altered, unsupported, and changing exact selected archival evidence fail closed',async()=>{
 const archive=archived();
 let allowed=true, saved=checkpoint({...original,archive});
 const repo=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>saved,allowed:()=>allowed});
 const ready=await repo.portableSelection(scope);
 assert.equal((await repo.portableSelection({...scope,receipt:'OTHER'})).status,'missing');
 assert.equal((await repo.portableSelection({...scope,revisionId:'stale'})).status,'changed');
 const corrupt=structuredClone(archive);
 corrupt.events[0].quantity=9;
 assert.equal(validatePortableReturns(corrupt),false);
 const relabelled=structuredClone(archive);
 relabelled.items.push(['SKU-OTHER','000777','Unscanned',0,1,'']);
 relabelled.items[0][4]=0;
 assert.equal(validatePortableReturns(relabelled),false,'equal aggregate units cannot justify a different row distribution');
 saved=checkpoint({...original,archive:corrupt});
 assert.equal((await repo.portableSelection(scope)).status,'damaged');
 assert.equal(await ready.isCurrent(),false);
 saved=checkpoint(original);
 assert.equal((await repo.portableSelection(scope)).status,'unsupported');
 saved=checkpoint({...original,archive});
 allowed=false;
 assert.equal(await ready.isCurrent(),false);
 const controller=new AbortController();
 controller.abort();
 await assert.rejects(repo.portableSelection(scope,{signal:controller.signal}),{name:'AbortError'});
});

test('the saved confirmation does not disclose portable details through default JSON; a split retains its owning evidence and original signature',async()=>{
 const archive=archived();
 const attached=attachReturnArchive({...original},archive);
 assert.equal(JSON.stringify(attached),JSON.stringify(original));
 assert.deepEqual(Object.keys(attached),Object.keys(original));
 const split={...original,batch:'new-job-01',originalBatch:batch};
 const moved=splitReturnArchive(split,archive,'split-revision');
 assert.equal(moved.signature,original.signature);
 assert.equal(moved.archive.workId,archive.workId);
 assert.deepEqual(moved.archive.parentRevisionIds,[archive.revisionId]);
 assert.equal(moved.archive.originalCompletedAt,at);
 assert.equal(moved.archive.completedAt,at);
 assert.ok(returnArchiveMatchesConfirmation(moved));
 const repo=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>checkpoint({...moved,archive:moved.archive})});
 const selected=await repo.portableSelection({...scope,batch:split.batch});
 assert.equal(selected.status,'ready');
 assert.equal(selected.record.originalConfirmation.batch,batch);
 assert.equal(selected.record.batch,split.batch);
});

test('an archived correction names its parent, retains the initial observation, and changes only the selected effective count',()=>{
 const prior=archived();
 const scanned={...capturedScan,id:'e-0006',sequence:10,qty:1,at:'2026-12-13T14:05:00.000Z'};
 const correction={...original,at:scanned.at,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[capturedScan,scanned],[]])};
 const record=capturePortableReturns({confirmation:correction,reference,rows:[{...rows[0],actual:2}],
  assigned:[capturedScan,scanned],prior,revisionId:'revision-0002'});
 assert.ok(returnArchiveMatchesConfirmation(correction,record));
 assert.deepEqual(record.parentRevisionIds,[prior.revisionId]);
 assert.equal(record.originalCompletedAt,prior.completedAt);
 assert.equal(record.events[0].observedAsn,'ASN-0002');
 assert.equal(record.events.length,2);
 assert.equal(prior.events[1].result,'pending');
});

test('actual WorkDelta defaults keep archive out; local checkpoint persists it and reload hides it again',async()=>{
 const {createWorkDelta}=await import('../src/features/returns/work-delta.js');
 const {createReturnsRecoveryScope}=await import('../src/features/returns/recovery.js');
 const {workFields}=await import('../src/features/returns/work-session.js');
 const {boxLabel:_box,grade:_grade,...scan}=capturedScan;
 const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[scan],[heldScan]])};
 const archive=capturePortableReturns({confirmation,reference,rows,assigned:[scan],pending:[heldScan],
  store:'Fictional',revisionId:'revision-work-delta'});
 attachReturnArchive(confirmation,archive);
 const getConfirmation=x=>x.work.confirmations[0];
 let state={version:1,data:{raw:[{receipt,barcode:'0012345',sku:'SKU-0002',name:'Fictional jacket',qty:1}],sku:[],loc:[]},
  scans:[scan],pending:[heldScan],receipt,currentBatch:batch,confirmations:[confirmation],audit:[],customerNames:{}};
 const ready={status:'ready',root:reference},index={};
 const delta=createWorkDelta({getState:()=>state,isEnglish:()=>true,workFields,
  Engine:{getIndex:()=>index,validateSession(){}},
  MappingCore:{checkedCustomerNames:names=>names},ReferenceFingerprint:{request:()=>ready,domain:'reference-test'},
  awaitReferenceFingerprint:async()=>reference,checkedWorkJSONSize:JSON.stringify});
 const minimal=createReturnsRecoveryScope({workspaceId:'local',state:()=>state,preparePayload:delta.preparePayload,
  validateEnvelope:delta.validateEnvelope,validateSession(){},finish:next=>{state=next;}});
 const ordinary=JSON.parse((await delta.prepareSave({compact:true})).text);
 assert.deepEqual(Object.keys(getConfirmation(ordinary)).sort(),['at','batch','outcome','receipt','signature']);
 const checkpoint=JSON.parse((await minimal.prepare()).text);
 assert.equal(getConfirmation(checkpoint.envelope).archive.revisionId,'revision-work-delta');
 const rehydrated=minimal.prepareRestore(checkpoint);
 minimal.finishRestore(rehydrated);
 assert.equal(state.confirmations[0].archive.revisionId,'revision-work-delta');
 assert.equal(JSON.parse(JSON.stringify(state)).confirmations[0].archive,undefined);
 const defaultAgain=JSON.parse((await delta.prepareSave()).text);
 assert.equal(getConfirmation(defaultAgain).archive,undefined);
 const external=await delta.prepareRestore(checkpoint.envelope);
 assert.equal(delta.finalizeRestore(external).confirmations[0].archive,undefined);
});

test('new local Finish captures before reference replacement while configured delivery receives the old projection',async()=>{
 const {createReturnsCompletion}=await import('../src/features/returns/completion.js');
 const Engine=await import('../src/domain/reconcile.js');
 const {boxLabel:_box,grade:_grade,...scan}=capturedScan;
 async function run(provider){
  let state={version:1,data:{raw:[{receipt,barcode:'0012345',sku:'SKU-0002',name:'Original label',qty:1,
   seller:'Fictional',returnTracking:'000456'}],sku:[],loc:[]},scans:[scan],pending:[],receipt,currentBatch:batch,
   confirmations:[],audit:[],workWaybill:'000123',searchMode:'b2b'};
  let delivered;
  const ready={status:'ready',root:reference};
  const api=createReturnsCompletion({getState:()=>state,setState:s=>{state=s;},Engine,getLanguage:()=> 'en',
   getReadCache:()=>null,readScanIndex:Engine.readScanIndex,reconcileView:Engine.reconcile,
   selectedWorkStoreKey:()=> 'store',rawRows:()=>state.data.raw,receiptDisplay:x=>x,tr:x=>x,
   ReferenceFingerprint:{request:()=>ready},MappingUI:{},confirmationFingerprintGuard:()=>true,
   exactLegacyConfirmation:()=>false,asnStoreKey:()=> 'store',audit(){},changed(){},draw(){},focusBeamInput(){},
   delivery:{capture:()=>({routes:provider?[{provider:'drive-local'}]:[]}),
    async persist(_routes,record){delivered=structuredClone(record);return {enrolled:true,at:record.at};},queued(){}}});
  assert.equal(api.completeLocalInspection('matched'),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.confirmations.length,1);
  const saved=state.confirmations[0];
  state.data={...state.data,raw:[{...state.data.raw[0],name:'Replacement RAW canary'}]};
  if(provider) {
   assert.equal(delivered.archive,undefined);
   assert.deepEqual(Object.keys(delivered).sort(),['at','batch','outcome','receipt','signature']);
   assert.equal(saved.archive,undefined);
  } else {
   assert.equal(saved.archive.items[0][2],'Original label');
   assert.equal(saved.archive.physicalWaybill,'000123');
   assert.equal(saved.archive.asnWaybill,'000456');
   assert.ok(returnArchiveMatchesConfirmation(saved));
  }
 }
 await run(false);
 await run(true);
});

test('durable discrepancy follow-up extends the selected archive without reopening or altering physical Finish',async()=>{
 const {createWorkDelta}=await import('../src/features/returns/work-delta.js');
 const {createReturnsRecoveryScope}=await import('../src/features/returns/recovery.js');
 const {workFields}=await import('../src/features/returns/work-session.js');
 const {discrepancyReview,discrepancyReviewAction}=await import('../src/features/returns/discrepancy-review.js');
 const {boxLabel:_box,grade:_grade,...scan}=capturedScan;
 const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[scan],[heldScan]])};
 const archive=capturePortableReturns({confirmation,reference,rows,assigned:[scan],pending:[heldScan],revisionId:'rev-follow-up'});
 attachReturnArchive(confirmation,archive);
 let state={version:1,data:{raw:[{receipt,sku:scan.sku,barcode:scan.barcode,qty:1}],sku:[],loc:[]},
  scans:[scan],pending:[heldScan],receipt,currentBatch:batch,confirmations:[confirmation],audit:[],customerNames:{}};
 const index={}, ready={status:'ready',root:reference};
 const delta=createWorkDelta({getState:()=>state,isEnglish:()=>true,workFields,
  Engine:{getIndex:()=>index,validateSession(){}},MappingCore:{checkedCustomerNames:names=>names},
  ReferenceFingerprint:{request:()=>ready,domain:'reference-test'},
  awaitReferenceFingerprint:async()=>reference,checkedWorkJSONSize:JSON.stringify});
 const recovery=createReturnsRecoveryScope({workspaceId:'local',state:()=>state,preparePayload:delta.preparePayload,
  validateEnvelope:delta.validateEnvelope,validateSession(){},finish:next=>{state=next;}});
 let saved=await recovery.prepare();
 const source=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>saved});
 const before=await source.portableSelection(scope);
 assert.equal(before.status,'ready');
 assert.equal(before.record.followUp,undefined);
 let firstRevision;
 const steps=['reported','confirmed-original','adjustment-requested','adjusted'];
 for(const [i,stage] of steps.entries()){
  const review=discrepancyReview(confirmation,state.audit);
  const action=discrepancyReviewAction(review,stage);
  assert.ok(action);
  state.audit.push({id:'follow-up-'+i,at:'2026-12-13T14:0'+(i+1)+':00.000Z',action,receipt,note:review.note,events:[]});
  if(i===0) {
   const staged=await recovery.prepare();
   firstRevision=(await createReturnPortableSource({workspace:'local',readCheckpoint:async()=>staged})
    .portableSelection({...scope,revisionId:archive.revisionId})).record;
   assert.notEqual(firstRevision.revisionId,archive.revisionId);
   assert.deepEqual(firstRevision.parentRevisionIds,[archive.revisionId]);
  }
 }
 state.audit.push({...state.audit[0],id:'SIBLING-CANARY',receipt:'OTHER'});
 assert.equal(await before.isCurrent(),true,'unpersisted actions are never exported');
 saved=await recovery.prepare();
 assert.equal(await before.isCurrent(),false,'new durable evidence invalidates the previously selected snapshot');
 const envelope=JSON.parse(saved.text);
 assert.deepEqual(envelope.envelope.work.confirmations[0].archive,archive);
 recovery.finishRestore(recovery.prepareRestore(structuredClone(envelope)));
 assert.equal(discrepancyReview(state.confirmations[0],state.audit).stage,'adjusted');
 const selected=await source.portableSelection(scope);
 assert.equal(selected.status,'ready');
 const {followUp,revisionId,parentRevisionIds,...sealed}=selected.record;
 const {revisionId:baseRevision,parentRevisionIds:baseParents,...originalFields}=before.record;
 assert.deepEqual(sealed,originalFields);
 assert.notEqual(revisionId,firstRevision.revisionId);
 const predecessor=structuredClone(envelope);
 predecessor.envelope.work.audit.splice(3,1);
 const previous=(await createReturnPortableSource({workspace:'local',readCheckpoint:async()=>({...saved,text:JSON.stringify(predecessor)})})
  .portableSelection({...scope,revisionId:baseRevision})).record;
 assert.deepEqual(parentRevisionIds,[previous.revisionId]);
 assert.equal((await source.portableSelection({...scope,revisionId:baseRevision})).record.revisionId,revisionId);
 assert.deepEqual(followUp,steps.map((stage,i)=>({stage,id:'follow-up-'+i,at:state.audit[i].at})));
 assert.ok(Object.isFrozen(followUp[0]));
 assert.ok(await selected.isCurrent());
 assert.doesNotMatch(JSON.stringify(selected.record),/CANARY|note/);
 const ordinary=JSON.parse((await delta.prepareSave()).text);
 assert.equal(ordinary.work.confirmations[0].archive,undefined);
 assert.equal(ordinary.work.confirmations[0].followUp,undefined);
 assert.deepEqual(ordinary.work.audit,state.audit,'existing ordinary audit disclosure is unchanged');
 envelope.envelope.work.audit[0].at='2026-12-13T13:59:59.000Z';
 saved={...saved,text:JSON.stringify(envelope)};
 assert.equal((await source.portableSelection(scope)).status,'damaged');
 assert.equal(await selected.isCurrent(),false);
});

test('selected ASN only discloses supplied IDs independently confirmed on the same frozen product',async()=>{
 const second={sku:'SKU-OTHER',barcode:'000999',name:'Other planned item',expected:1,actual:0};
 for(const [kind,barcode,sku,want] of [
  ['sku','PRIVATE-BARCODE','SKU-0002',['','SKU-0002']],
  ['barcode','0012345','PRIVATE-SKU',['0012345','']],
  ['sku','000999','SKU-0002',['','SKU-0002']],
  ['barcode','0012345','SKU-OTHER',['0012345','']],
  ['sku','','SKU-0002',['','SKU-0002']],
  ['barcode','0012345','',['0012345','']],
  ['barcode','0012345','SKU-0002',['0012345','SKU-0002']],
 ]){
  const scans=[Object.freeze({...capturedScan,kind,barcode,sku})];
  const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,scans,[]])};
  const archive=capturePortableReturns({confirmation,reference,rows:[...rows,second],assigned:scans,revisionId:'minimized'});
  assert.ok(validatePortableReturns(archive));
  assert.deepEqual([archive.events[0].barcode,archive.events[0].sku],want);
  assert.deepEqual([scans[0].barcode,scans[0].sku],[barcode,sku]);
  const saved=checkpoint({...confirmation,archive});
  const source=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>saved});
  const selected=await source.portableSelection(scope);
  assert.equal(selected.status,'ready');
  assert.deepEqual(selected.record,archive);
  assert.doesNotMatch(JSON.stringify(selected.record),/PRIVATE/);
  for(const fields of [{sku:'PRIVATE-SKU'},{barcode:'PRIVATE-BARCODE'},{sku:'SKU-OTHER',barcode:'0012345'}]){
   const invalid=structuredClone(archive);
   Object.assign(invalid.events[0],fields);
   assert.equal(validatePortableReturns(invalid),false);
  }
 }
 const pending=structuredClone(archived());
 pending.events[1].barcode='0012345';
 pending.events[1].sku='PRIVATE-SKU';
 assert.equal(validatePortableReturns(pending),false);
});

test('standalone reader blocks a supplied companion that also identifies a frozen conflict row',()=>{
 for(const [field,row] of [
  ['sku',['SKU-0002','000989','Conflicting SKU',1,0,'conflict']],
  ['barcode',['SKU-CONFLICT','0012345','Conflicting barcode',1,0,'conflict']],
 ]){
  const record=structuredClone(archived());
  record.items.push(row);
  assert.equal(validatePortableReturns(record),false,'reader uses the same ambiguity boundary as capture');
  record.events[0][field]='';
  assert.ok(validatePortableReturns(record),'the distinct verified primary stays readable without the companion');
 }
});

test('durable source requires the signed scan kind’s primary identifier in either lane',async()=>{
 for(const kind of ['sku','barcode']){
  const assigned={...capturedScan,kind};
  const pending={...assigned,id:'held-known',receipt:'',holdOrigin:receipt,sequence:9};
  const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[assigned],[pending]])};
  const archive=capturePortableReturns({confirmation,reference,rows,assigned:[assigned],pending:[pending],revisionId:'signed-primary'});
  assert.ok(returnArchiveMatchesConfirmation(confirmation,archive));
  const primary=kind==='sku'?'sku':'barcode',companion=kind==='sku'?'barcode':'sku';
  for(const index of [0,1]){
   const minimized=structuredClone(archive);
   minimized.events[index][companion]='';
   assert.ok(returnArchiveMatchesConfirmation(confirmation,minimized),'only the companion may be omitted');
   const invalid=structuredClone(archive);
   invalid.events[index][primary]='';
   assert.ok(validatePortableReturns(invalid),'shape cannot infer the signed scan kind');
   assert.equal(returnArchiveMatchesConfirmation(confirmation,invalid),false);
   const source=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>checkpoint({...confirmation,archive:invalid})});
   assert.equal((await source.portableSelection(scope)).status,'damaged');
  }
 }
});

test('unified signed lexeme uses the exact unambiguous frozen alias in assigned and pending lanes',async()=>{
 for(const [row,raw,companion,want] of [
  [rows[0],'SKU-0002','PRIVATE-COMPANION',['','SKU-0002']],
  [{...rows[0],barcode:'SKU-0002'},'SKU-0002','',['SKU-0002','']],
  [rows[0],'0012345','SKU-0002',['0012345','SKU-0002']],
 ]){
  const scan={...capturedScan,kind:'code',barcode:raw,sku:companion};
  const pending={...scan,id:'unified-held',receipt:'',holdOrigin:receipt,sequence:9};
  const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[scan],[pending]])};
  const archive=capturePortableReturns({confirmation,reference,rows:[row],assigned:[scan],pending:[pending],revisionId:'unified'});
  assert.ok(returnArchiveMatchesConfirmation(confirmation,archive));
  assert.deepEqual(archive.events.map(e=>[e.barcode,e.sku]),[want,want]);
  const source=createReturnPortableSource({workspace:'local',readCheckpoint:async()=>checkpoint({...confirmation,archive})});
  assert.equal((await source.portableSelection(scope)).status,'ready');
  assert.equal(scan.barcode,raw);
 }
 const assigned={...capturedScan,kind:'barcode'};
 const pending={...capturedScan,id:'ambiguous',kind:'code',barcode:'SKU-0002',sku:'SKU-OTHER',receipt:'',holdOrigin:receipt,sequence:9};
 const other={sku:'SKU-OTHER',barcode:'SKU-0002',name:'Different item',expected:1,actual:0};
 const confirmation={...original,signature:'v2:sha256-chunks:'+JSON.stringify([reference,batch,receipt,[assigned],[pending]])};
 const archive=capturePortableReturns({confirmation,reference,rows:[...rows,other],assigned:[assigned],pending:[pending],revisionId:'ambiguous'});
 assert.ok(returnArchiveMatchesConfirmation(confirmation,archive));
 assert.deepEqual([archive.events[1].barcode,archive.events[1].sku],['[unverified input omitted]','']);
 for(const fields of [{barcode:'SKU-0002',sku:''},{barcode:'',sku:'SKU-OTHER'},{barcode:'',sku:'SKU-0002'}]){
  const invalid=structuredClone(archive);
  Object.assign(invalid.events[1],fields);
  assert.ok(validatePortableReturns(invalid),'standalone shape has no source kind');
  assert.equal(returnArchiveMatchesConfirmation(confirmation,invalid),false);
 }
});
