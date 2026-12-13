import assert from 'node:assert/strict';
import {test} from 'node:test';
import { readPortableIntake,validatePortableIntake } from '../src/features/returns/intake-portable.js';
const at='2026-04-20T02:30:00.000Z', scope={runId:'finish-001',receipt:'ASN-00045',recorded:101,expected:101,revision:101,at};
const a='00001',b='00002';
function capture(pattern,patch={}){
  const ordered=[...pattern,...Array(98).fill(b)].map((code,i)=>({
    id:JSON.stringify([scope.runId,i+1]),sequence:i+1,runId:scope.runId,code,at,timezone:'Asia/Seoul',
    contact:'PRIVATE-CANARY',
  }));
  const products=new Map([
    [a,{name:'합성 A',brand:'',sku:'A',expected:2}],
    [b,{name:'합성 B',brand:'',sku:'B',expected:99}],
  ]);
  const calls=[];
  return {calls,params:{summary:{...scope,waybill:'WAYBILL-CANARY'},
    readSelection:async()=>({...scope,...patch.final}),
    readPage:async before=>{
      calls.push(before);
      if(before===null)return {selected:scope,rows:ordered.slice(1).reverse(),next:2,integrity:'complete',plan:{status:'ready',products}};
      return {selected:{...scope,...patch.second},rows:ordered.slice(0,1),next:null,integrity:patch.integrity??'complete'};
    },
  }};
}

test('selected complete Intake preserves equal-time sequence, immutable identity and only allowed facts',async()=>{
  const one=capture([a,b,a]),two=capture([a,a,b]);
  const picked=await readPortableIntake(one.params),other=await readPortableIntake(two.params);
  assert.equal(picked.status,'ready');
  assert.deepEqual(one.calls,[null,2]);
  assert.deepEqual(picked.record.items,other.record.items);
  assert.deepEqual(picked.record.events.slice(0,3).map(event=>event[2]),[a,b,a]);
  assert.deepEqual(other.record.events.slice(0,3).map(event=>event[2]),[a,a,b]);
  assert.equal(picked.record.events.at(-1)[1],101);
  assert.equal(picked.record.workId,'finish-001');
  assert.equal(await picked.isCurrent(),true);
  assert.doesNotMatch(JSON.stringify(picked.record),/CANARY/);
  assert.equal(validatePortableIntake({...picked.record,private:'CANARY'}),false);
  const mismatch=structuredClone(picked.record);
  mismatch.items[0][5]++;
  assert.equal(validatePortableIntake(mismatch),false);
});

test('missing, expired, superseded and unfinished Intake are not exportable',async()=>{
  const order=[a,b,a];
  for(const [changes,status] of [[{integrity:'partial'},'missing-page'],[{integrity:'expired'},'expired'],
    [{second:{revision:102}},'changed'],[{final:{runId:'mismatched'}},'changed']]){
    assert.deepEqual(await readPortableIntake(capture(order,changes).params),{status});
  }
  const picked=capture(order);
  picked.params.summary={...scope,recorded:100};
  assert.deepEqual(await readPortableIntake(picked.params),{status:'unsupported'});
  assert.deepEqual(picked.calls,[]);
});
