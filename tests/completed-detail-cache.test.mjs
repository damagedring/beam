import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCompletedDetailCache } from '../src/features/cartons/completed-detail-cache.js';

function fixture({scopes=2,bytes=1_000}={}){
 const state=new Map(), records=new Map();let time=0;
 const work={
  completionDetailBytes:(mode,group)=>state.get(group.id)?.bytes||0,
  locked:(mode,group)=>state.has(group.id),
  evictCompletion(mode,group){state.get(group.id).loaded=false;return true;},
  restoreCompletion(mode,group,box,events){
   const detail=state.get(group.id);assert.equal(detail.loaded,false);
   detail.loaded=true;detail.events=events;return true;
  },
 };
 const cache=createCompletedDetailCache({work,readHistorical:scope=>records.get(scope.groupId),budget:{scopes,bytes},now:()=>time});
 const seed=(id,bytes=90,pin=true)=>{
  const selection={mode:'outbound',group:{id},box:'carton'};
  const scope={groupId:id,referenceId:'RAW',runId:'run',box:'carton'};
  const record={revision:'revision-'+id,completedAt:new Date(0).toISOString(),events:[{id:'scan-'+id,qty:6,unit:'case'}]};
  state.set(id,{loaded:true,bytes,events:record.events});records.set(id,record);
  cache.remember(selection,scope,record,1000,pin?selection:null);
  return selection;
 };
 return {state,records,cache,seed,setTime:value=>{time=value;}};
}

test('only durably owned detail is evicted, active pin and exact replay survive multiple budgets',async()=>{
 const {state,cache,seed}=fixture();
 const first=seed('first');
 for(let i=0;i<6;i++) seed('carton-'+i);
 assert.deepEqual(cache.summary(),{resident:2,bytes:180,evicted:5});
 assert.equal(state.get('first').loaded,false);
 assert.equal(state.get('carton-5').loaded,true);
 const found=cache.find(first);
 const record=await cache.restore(found);
 cache.trim(first);
 assert.equal(record.events[0].id,'scan-first');
 assert.equal(record.events[0].qty,6);
 assert.equal(cache.summary().resident,2);
});

test('Clear stays atomic on rehydration failure and only clears after every detail is retained',async()=>{
 const {state,records,cache,seed}=fixture({scopes:2,bytes:120});
 seed('first');seed('next');seed('later');
 let cleared=false;
 const original=records.get('first');
 records.set('first',{...original,revision:'changed'});
 await assert.rejects(cache.beforeClear(async()=>{cleared=true;}),/preserve/);
 assert.equal(cleared,false);
 assert.equal(state.get('first').loaded,false);
 records.set('first',original);
 await cache.beforeClear(async()=>{
  assert.ok([...state.values()].every(detail=>detail.loaded));
  cleared=true;records.clear();
 });
 assert.equal(cleared,true);
 assert.deepEqual(cache.summary(),{resident:0,bytes:0,evicted:0});
});

test('an already-evicted scope retains an unavailable lock after expiry without blocking Clear forever',async()=>{
 const {state,records,cache,seed,setTime}=fixture({scopes:1});
 const expired=seed('expired');seed('resident');
 const old=cache.find(expired);
 setTime(1000);records.delete('expired');
 assert.equal(await cache.restore(old),null);
 let cleared=false;
 await cache.beforeClear(async()=>{cleared=true;records.clear();});
 assert.equal(cleared,true);
 assert.equal(state.get('expired').loaded,false);
 assert.equal(cache.find(expired),old);
 assert.equal(state.get('resident').loaded,true);
});
