import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createCartonIndex } from '../src/domain/carton-verification.js';
import { defaultNextBoxCode, looseBoxPreferences, planLooseBoxRecheck, scanLooseBoxRecheck, confirmLooseBoxSeparation, looseBoxCommitPlan } from '../src/features/cartons/loose-box-recheck.js';

const binding={workId:'w',cartonId:'c',revision:'hold',referenceRevision:'reference',innerBox:2};
const event=(id,value,key,innerBox=2)=>({id,value,key,innerBox,unit:'each',qty:1});
const index=createCartonIndex([{group:'order',box:'c',external:'',sku:'A',barcode:'A1',name:'A',qty:2},{group:'order',box:'c',external:'',sku:'B',barcode:'B1',name:'B',qty:1},{group:'order',box:'c',external:'',sku:'C',barcode:'C1',name:'C',qty:1}]);
const group=index.groups.get('order'),box='c';
const key=value=>[...group.boxes.get(box).values()].find(row=>row.barcode===value).key;
const fixture=()=>planLooseBoxRecheck({binding,group,box,prior:[event('prior','A1',key('A1'),1)],held:[event('a','A1',key('A1')),event('b','A1',key('A1')),event('new','B1',null)]});

test('box capacity remains a hint and reserved command cannot shadow identifiers',()=>{
  assert.deepEqual(looseBoxPreferences(20,defaultNextBoxCode),{capacity:20,command:'NEXT BOX'});
  assert.equal(looseBoxPreferences(20,'NEXT BOX',['NEXT BOX']),null);
  assert.equal(looseBoxPreferences(0,'NEXT BOX'),null);
  assert.equal(looseBoxPreferences(20,']'),null);
});
test('only held evidence counts; candidate admits unknown, prior box consumes allowance',()=>{
  let s=fixture();
  assert.ok(s);
  assert.equal(looseBoxCommitPlan(s,binding),null);
  assert.equal(scanLooseBoxRecheck(s,binding,'C1').status,'not-held-or-exhausted');
  assert.equal(scanLooseBoxRecheck(s,binding,'Z').state,s);
  s=scanLooseBoxRecheck(s,binding,'A1').state;
  const separation=scanLooseBoxRecheck(s,binding,'A1');
  assert.equal(separation.status,'separate');
  s=separation.state;
  assert.equal(s.checked.length,1);
  assert.equal(scanLooseBoxRecheck(s,binding,'B1').status,'separation-required');
  assert.equal(confirmLooseBoxSeparation(s,binding,'a'),null);
  assert.equal(confirmLooseBoxSeparation(s,{...binding,revision:'changed'},'b'),null);
  s=confirmLooseBoxSeparation(s,binding,'b');
  assert.equal(s.checked.length,2);
  assert.equal(scanLooseBoxRecheck(s,binding,'A1').status,'not-held-or-exhausted');
  s=scanLooseBoxRecheck(s,binding,'B1').state;
  assert.equal(s.checked.length,3);
  const plan=looseBoxCommitPlan(s,binding);
  assert.deepEqual(plan.keep.map(e=>e.id),['a','new']);
  assert.deepEqual(plan.separate.map(e=>e.id),['b']);
  assert.equal(looseBoxCommitPlan(s,{...binding,referenceRevision:'changed'}),null);
});
test('two genuine matching units count separately and a third cannot count',()=>{
  let s=planLooseBoxRecheck({binding,group,box,prior:[],held:[event('a','A1',key('A1')),event('b','A1',key('A1'))]});
  s=scanLooseBoxRecheck(s,binding,'A1').state;
  s=scanLooseBoxRecheck(s,binding,'A1').state;
  assert.equal(s.checked.length,2);
  assert.equal(scanLooseBoxRecheck(s,binding,'A1').status,'not-held-or-exhausted');
});
test('rejects duplicated evidence, reassigned known code, and cross-box evidence',()=>{
  const plan=held=>planLooseBoxRecheck({binding,group,box,prior:[],held});
  assert.equal(plan([event('a','A1',key('A1')),event('a','A1',key('A1'))]),null);
  assert.equal(plan([event('a','A1',key('B1'))]),null);
  assert.equal(plan([event('a','A1',key('A1'),1)]),null);
});

import {createCartonWork} from '../src/features/cartons/model.js';
import {captureCarton} from '../src/features/cartons/drafts.js';
import {decodeOutboundDraft,outboundDraftKey,managedLooseDraftVersion} from '../src/features/cartons/draft-record.js';

test('the held model rejects normal mutation; stage leaves all live evidence until an external commit',()=>{
 let i=0;
 const work=createCartonWork(()=>123,()=>`scan-${++i}`);
 work.connect('outbound','raw',index);
 assert.equal(work.startManagedLoose(group,box,{capacity:20,command:'NEXT BOX'}),true);
 assert.equal(work.nextManagedLoose(group,box),false);
 assert.equal(work.scan('outbound',group,box,'A1'), 'accepted');
 assert.equal(work.nextManagedLoose(group,box),true);
 assert.equal(work.scan('outbound',group,box,'A1'),'accepted');
 assert.equal(work.scan('outbound',group,box,'Z9'),'unexpected');
 assert.equal(work.looseHeld('outbound',group,box),true);
 assert.equal(work.scan('outbound',group,box,'B1'),null);
 assert.equal(work.undo('outbound',group,box),false);
 assert.equal(work.innerBoxCommand(group,box,']'),null);
 assert.equal(work.finish('outbound',group,box),false);
 assert.equal(work.nextManagedLoose(group,box),false);
 const saved=work.draftSnapshot(group,box);
 assert.deepEqual(saved.looseBoxSettings,{capacity:20,command:'NEXT BOX'});
 const key=outboundDraftKey('w',group.id,box);
 const entry={...saved,key,workspaceId:'w',schemaVersion:managedLooseDraftVersion,order:group.id,box,rows:captureCarton(group,box),revision:'hold',jobId:'w',savedAt:123,actionManifest:saved.actionCapture.manifest};
 assert.ok(decodeOutboundDraft(entry,'w',key));
 assert.equal(decodeOutboundDraft({...entry,schemaVersion:3},'w',key),null);
 assert.equal(decodeOutboundDraft({...entry,looseBoxSettings:{capacity:0,command:'NEXT BOX'}},'w',key),null);
 const restored=createCartonWork(()=>123);
 restored.connect('outbound','raw',index);
 assert.equal(restored.restoreDraft(group,box,saved),true);
 assert.equal(restored.looseHeld('outbound',group,box),true);
 let state=restored.beginManagedRecheck(group,box,binding);
 state=scanLooseBoxRecheck(state,binding,'A1').state;
 state=scanLooseBoxRecheck(state,binding,'Z9').state;
 assert.equal(restored.stageManagedRecheck(group,box,state,binding),null);
 state=confirmLooseBoxSeparation(state,binding,'scan-3');
 const staged=restored.stageManagedRecheck(group,box,state,binding);
 assert.ok(staged);
 assert.deepEqual(staged.events.map(event=>event.id),['scan-1','scan-2']);
 assert.equal(staged.actionCapture.tail(0).at(-1).kind,'undo');
 assert.equal(staged.actionCapture.tail(0).at(-1).scanId,'scan-3');
 assert.equal(restored.looseHeld('outbound',group,box),true);
 assert.equal(restored.scanCount('outbound',group,box),3);
 assert.equal(restored.restoreDraft(group,box,staged),true); // models application of verified persistence proof
 assert.equal(restored.looseHeld('outbound',group,box),false);
 assert.deepEqual(restored.completionSnapshot('outbound',group,box).map(e=>[e.id,e.innerBox]),[['scan-1',1],['scan-2',2]]);
 const completion=restored.outboundCompletionActionCapture(group,box);
 assert.equal(completion.tail(0).at(-1).kind,'box-close');
 assert.equal(restored.innerBoxCounts(group,box).open,2); // failed/cancelled Finish still has the box open
 assert.equal(restored.outboundActionCapture(group,box).tail(0).at(-1).kind,'undo');
});

test('FULL scan remains separate from a managed loose carton',()=>{
 const work=createCartonWork(()=>123);
 work.connect('outbound','raw',index);
 assert.ok(work.startManagedLoose(group,box,{capacity:20,command:'NEXT BOX'}));
 assert.equal(work.scan('outbound',group,box,'A1',123,'case',2),'accepted');
 const event=work.latest('outbound',group,box);
 assert.equal(event.unit,'case');
 assert.equal(event.qty,2);
 assert.equal(event.innerBox,undefined);
});
