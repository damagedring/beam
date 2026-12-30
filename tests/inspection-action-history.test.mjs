import assert from 'node:assert/strict';
import test from 'node:test';
import { createCartonIndex } from '../src/domain/carton-verification.js';
import { createCartonWork } from '../src/features/cartons/model.js';
import { decodeInspectionActionPage, inspectionActionPageKey, validateActionCoverage } from '../src/platform/inspection-action-history.js';

const row={group:'OUT',box:'BOX',external:'REF',sku:'상품-1',barcode:'00001',name:'Field jacket',qty:12,
  verification:{unit:'case',unitsPerCase:6,caseBarcode:'00006'}};
function fixture(){
 const index=createCartonIndex([row]),group=index.groups.get(row.group), at=Date.UTC(2026,3,20);
 const work=createCartonWork(()=>at);
 work.connect('outbound','fixture',index);
 return {work,index,group,at};
}

test('draft transfer preserves distinct tie-time actions, originals and canceled units',()=>{
 const {work,group,index,at}=fixture(),box=row.box;
 work.scan('outbound',group,box,'00006',at,'case',undefined,'camera');
 const original=work.latest('outbound',group,box).id;
 assert(work.reviseCaseUnits(group,box,original,4));
 const draft=work.draftSnapshot(group,box);
 // A refreshed pack and name do not reinterpret the already observed case.
 const rebound=createCartonIndex([{...row,name:'After refresh',qty:16,verification:{unit:'case',unitsPerCase:8,caseBarcode:'00006'}}]);
 const newGroup=rebound.groups.get(row.group);
 work.connect('outbound','new fixture',rebound,true);
 assert(work.moveDraft(group,newGroup,box,draft));
 work.scan('outbound',newGroup,box,'00006',at,'case');
 const removed=work.latest('outbound',newGroup,box).id;
 assert.notEqual(removed,original);
 assert(work.undo('outbound',newGroup,box));
 const cap=work.outboundActionCapture(newGroup,box), actions=cap.tail(0), effective=work.completionSnapshot('outbound',newGroup,box,true);
 assert.equal(effective[0].caseUnitsOverride,4);
 assert.equal(work.scopeProgress('outbound',newGroup,box).covered,4);
 assert.deepEqual(actions.map(a=>[a.sequence,a.kind,a.quantity,a.before]),[
  [1,'scan',6,undefined],[2,'adjust',4,6],[3,'scan',8,undefined],[4,'undo',undefined,8],
 ]);
 assert.deepEqual(actions.map(a=>a.at),[at,at,at,at]);
 assert.equal(actions[0].input,'00006');
 assert.equal(actions[0].product.sku,'상품-1');
 assert.equal(actions[0].product.name,'Field jacket');
 assert.equal(actions[0].inputSource,'camera');
 assert.equal(actions[1].scanId,original);
 assert.equal(actions[3].scanId,removed);
 assert(validateActionCoverage(actions,cap.manifest,effective));
 assert(!validateActionCoverage([actions[0],{...actions[1],before:5},...actions.slice(2)],cap.manifest,effective));
 assert(!validateActionCoverage([actions[0],actions[2],actions[1],actions[3]],cap.manifest,effective));
 const evidence={...cap.manifest,workId:'work-1'},revision='rev-1',key=inspectionActionPageKey('record',revision,0);
 const page={key,kind:'inspection-action-page',revision,workId:evidence.workId,actions};
 assert.equal(decodeInspectionActionPage(page,key,revision,evidence,0),actions);
 assert.equal(decodeInspectionActionPage({...page,workId:'other'},key,revision,evidence,0),null);
 assert.equal(decodeInspectionActionPage({...page,actions:actions.slice(1)},key,revision,evidence,0),null);
 assert.equal(index.groups.get(row.group),group);
});

test('inner box boundaries and unrecognized input keep their distinct evidence after the last scan is undone',()=>{
 const {work,group,at}=fixture(), box=row.box;
 assert.equal(work.innerBoxCommand(group,box,'['),'opened');
 work.scan('outbound',group,box,'unknown input',at);
 assert(work.undo('outbound',group,box));
 assert.equal(work.innerBoxCommand(group,box,']'),'closed');
 const empty=work.draftSnapshot(group,box);
 assert.deepEqual(empty.events,[]);
 assert(work.restoreDraft(group,box,empty));
 work.scan('outbound',group,box,'00001',at);
 const cap=work.outboundActionCapture(group,box), actions=cap.tail(0);
 assert.deepEqual(actions.map(a=>[a.kind,a.innerBox,a.outcome]),[
  ['box-open',1,undefined],['scan',1,'unexpected'],['undo',undefined,undefined],['box-close',1,undefined],['scan',undefined,'accepted'],
 ]);
 assert(validateActionCoverage(actions,cap.manifest,work.completionSnapshot('outbound',group,box)));
});


import {captureCarton} from '../src/features/cartons/drafts.js';
import {decodeOutboundScopedReference,outboundWorkingReferenceDigest} from '../src/platform/outbound-working-reference.js';
import {scanLooseBoxRecheck} from '../src/features/cartons/loose-box-recheck.js';
test('scoped Outbound original FULL observations stay immutable and later FULL captures exact effective identity',async()=>{
 const {work,group,at}=fixture(),box=row.box;
 assert.equal(work.scan('outbound',group,box,'00006',at,'case'),'accepted');
 assert(work.startManagedLoose(group,box,{capacity:20,command:'NEXT BOX'}));
 assert.equal(work.scan('outbound',group,box,'NEW-CODE',at),'unexpected');
 const candidate=createCartonIndex([row,{...row,sku:'NEW',barcode:'NEW-CODE',name:'New item',qty:1,verification:{unit:'each'}}]).groups.get(row.group);
 const rows=captureCarton(candidate,box),reference=decodeOutboundScopedReference({version:1,before:await outboundWorkingReferenceDigest(captureCarton(group,box)),after:await outboundWorkingReferenceDigest(rows),rows},group.id,box);
 const binding={workId:'work',cartonId:box,revision:'rev',referenceRevision:'ref',innerBox:1};
 let plan=work.beginOutboundRawRecheck(group,box,binding,reference);assert(plan);
 plan=scanLooseBoxRecheck(plan,binding,'NEW-CODE').state;
 const staged=work.stageOutboundRawRecheck(group,box,plan,binding,reference);assert(staged);
 assert(work.looseHeld('outbound',group,box));assert(work.restoreDraft(group,box,staged));assert(!work.looseHeld('outbound',group,box));
 assert.equal(group.qty,12);assert.equal(work.outboundOrderExpected(group),13);
 assert.equal(work.scan('outbound',group,box,'00006',at,'case'),'accepted');
 const effective=work.completionSnapshot('outbound',group,box,true),capture=work.outboundCompletionActionCapture(group,box),actions=capture.tail(0);
 assert.equal(capture.manifest.version,2);assert(validateActionCoverage(actions,capture.manifest,effective));
 assert.equal(effective[0].caseUnitsOverride,6);assert.equal(effective.at(-1).caseUnitsOverride,6);assert(effective.at(-1).product.known);
 const unknown=actions.find(action=>action.kind==='scan'&&action.input==='NEW-CODE');assert(!unknown.product.known);
 assert.equal(actions.find(action=>action.kind==='reclassify').scanId,unknown.scanId);
 assert(!validateActionCoverage(actions,{...capture.manifest,version:1},effective));
 assert.equal(work.scopeProgress('outbound',group,box).covered,13);
});
