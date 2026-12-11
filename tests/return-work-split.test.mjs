import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitCompletionMatches} from '../src/features/returns/split-completion.js';
import {applyReturnWorkSplit,planReturnWorkSplit} from '../src/features/returns/work-split.js';

const storeFor = id => ['A','B'].includes(id) ? {key:id,selection:{name:id,company:'',address:''}} : null;
const event = (id,receipt,sequence,qty) => ({id,receipt,sequence,qty,at:'2026-04-20T02:30:00Z',batch:'first',barcode:'00123'});
const scans = [event('a','A',1,1),event('b1','B',2,2),event('b2','B',3,1)];
const work = {currentBatch:'first',workNumber:1,receipt:'B',workName:'Original',workWaybill:'00123',receiptLocked:true,
  orderTabs:['A','B'],scans,pending:[],audit:[{receipt:'B',events:[scans[1],scans[2]]}],
  confirmations:[{receipt:'A',batch:'first',signature:'unchanged'}]};

test('move selected ASN only; preserve IDs, timestamps, sequence, quantities and other ASN completion',()=>{
  const plan=planReturnWorkSplit(work,'B',storeFor);
  assert.equal(plan.reason,undefined);
  const {parent,child}=applyReturnWorkSplit(work,'B',plan,'new',2);
  assert.deepEqual(parent.scans,[scans[0]]);
  assert.deepEqual(parent.confirmations,work.confirmations);
  assert.equal(parent.receipt,'A');
  assert.deepEqual(parent.orderTabs,['A']);
  assert.equal(parent.workWaybill,'00123');
  assert.equal(child.workWaybill,undefined);
  assert.equal(child.workName,undefined);
  assert.equal(child.receiptLocked,true);
  assert.deepEqual(child.scans,scans.slice(1).map(e=>({...e,batch:'new'})));
  assert.deepEqual(child.audit,work.audit);
  assert.deepEqual(parent.audit,work.audit);
  assert.deepEqual(work.scans,scans);
});
test('leave completed, pending, mixed provenance and duplicate inputs untouched',()=>{
  assert.equal(planReturnWorkSplit(work,'A',storeFor).reason,'complete');
  assert.equal(planReturnWorkSplit({...work,pending:[{id:'p'}]},'B',storeFor).reason,'evidence');
  assert.equal(planReturnWorkSplit({...work,scans:[...scans,scans[0]]},'B',storeFor).reason,'evidence');
  assert.equal(planReturnWorkSplit({...work,audit:[{receipt:'A',events:[scans[1]]}]},'B',storeFor).reason,'evidence');
  assert.equal(planReturnWorkSplit({...work,confirmationCommitments:[{receipt:'B'}]},'B',storeFor).reason,'complete');
  assert.equal(planReturnWorkSplit(work,'B',()=>({key:'same'})).reason,'scope');
});

test('completed split retains original sealed evidence and only matches exact reference and scans',()=>{
  const root='a'.repeat(64), moved=scans.slice(1);
  const record={receipt:'B',batch:'first',at:scans[0].at,outcome:'difference',
    signature:'v2:sha256-chunks:'+JSON.stringify([root,'first','B',moved,[]])};
  const completed={...work,confirmations:[record]};
  const plan=planReturnWorkSplit(completed,'B',storeFor);
  assert.equal(plan.reason,undefined);
  const {parent,child}=applyReturnWorkSplit(completed,'B',plan,'new',2);
  const copied=child.confirmations[0];
  assert.deepEqual(parent.confirmations,[]);
  assert.deepEqual(copied,{...record,batch:'new',originalBatch:'first'});
  assert.equal(splitCompletionMatches(copied,root,child.scans,[]),true);
  assert.equal(splitCompletionMatches(copied,'b'.repeat(64),child.scans,[]),false);
  assert.equal(splitCompletionMatches(copied,root,child.scans.toReversed(),[]),false);
  assert.equal(splitCompletionMatches(copied,root,child.scans,[{id:'late'}]),false);
});
