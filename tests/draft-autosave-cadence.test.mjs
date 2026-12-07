import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDraftAutosaveCadence} from '../src/platform/draft-autosave-cadence.js';

function clock(){
 const jobs=new Map();let now=0,id=0;
 return {now:()=>now,later(fn,delay){jobs.set(++id,{fn,at:now+delay});return id;},cancel:id=>jobs.delete(id),
  async to(next){
   let job;
   while((job=[...jobs.entries()].sort((a,b)=>a[1].at-b[1].at)[0])&&job[1].at<=next){
    jobs.delete(job[0]);now=job[1].at;job[1].fn();await Promise.resolve();
   }
   now=next;await Promise.resolve();
  }};
}
test('five idle seconds or thirty continuous seconds, no unchanged repeat',async()=>{
 const timers=clock(),sent=[],confirmed=[];
 const c=createDraftAutosaveCadence({...timers,active:()=>true,
  send:async(_,revision)=>{sent.push([revision,timers.now()]);return {revision,savedAt:timers.now()};},
  confirmed:time=>confirmed.push(time)});
 c.setContext('scope');
 c.changed('a');await timers.to(1000);c.changed('b');await timers.to(5999);assert.deepEqual(sent,[]);
 await timers.to(6000);assert.deepEqual(sent,[['b',6000]]);
 await timers.to(7000);c.changed('live-0');
 for(let i=1;i<=7;i++){await timers.to(7000+i*4000);c.changed('live-'+i);}
 await timers.to(36999);assert.equal(sent.length,1);
 await timers.to(37000);assert.deepEqual(sent.at(-1),['live-7',37000]);
 c.changed('live-7');await timers.to(70000);assert.equal(sent.length,2);assert.deepEqual(confirmed,[6000,37000]);
});
test('fail closed, retry only newest authorized edit, publish confirmed time only',async()=>{
 const timers=clock(),sent=[],confirmed=[];let active=false;
 const c=createDraftAutosaveCadence({...timers,active:()=>active,confirmed:time=>confirmed.push(time),
  send:async(_,revision)=>{
   sent.push(revision);
   return {revision:sent.length===1?'stale':revision,savedAt:timers.now()};
  }});
 c.setContext('scope');c.changed('one');await timers.to(10000);assert.deepEqual(sent,[]);
 active=true;c.reconnect();await timers.to(10001);assert.deepEqual(sent,['one']);assert.deepEqual(confirmed,[]);
 c.changed('two');await timers.to(16000);assert.deepEqual(sent,['one','two']);assert.deepEqual(confirmed,[15001]);
});
test('a settled previous scope cannot acknowledge or flush against another scope',async()=>{
 const timers=clock(),seen=[];let resolveOld;
 const c=createDraftAutosaveCadence({...timers,active:()=>true,confirmed:(_,key)=>seen.push(key),
  send:(key,revision,signal)=>key==='old'?new Promise(resolve=>{
   resolveOld=()=>{assert(signal.aborted);resolve({revision,savedAt:timers.now()});};
  }):Promise.resolve({revision,savedAt:timers.now()})});
 c.setContext('old');c.changed('one');await timers.to(5000);
 c.setContext('new');c.changed('two');await timers.to(9000);
 resolveOld();await Promise.resolve();await timers.to(10000);assert.deepEqual(seen,['new']);
 c.dispose();
});
test('an authority check after the request prevents a stale UI update and reconnect can retry',async()=>{
 const timers=clock(),seen=[];let release,admitted=true,sends=0;
 const c=createDraftAutosaveCadence({...timers,active:()=>admitted,confirmed:(_,scope)=>seen.push(scope),
  send:(scope,revision)=>++sends===1?new Promise(resolve=>{
   release=()=>resolve({revision,savedAt:timers.now()});
  }):Promise.resolve({revision,savedAt:timers.now()})});
 c.setContext('scope');c.changed('one');await timers.to(5000);
 admitted=false;release();await Promise.resolve();assert.deepEqual(seen,[]);
 admitted=true;c.reconnect();await Promise.resolve();assert.deepEqual(seen,['scope']);
});
test('completion stops draft scheduling without waiting for the in-flight draft',async()=>{
 const timers=clock(),seen=[];let resolve,signal;
 const c=createDraftAutosaveCadence({...timers,active:()=>true,confirmed:()=>seen.push('draft'),
  send:(_,revision,s)=>new Promise(done=>{signal=s;resolve=()=>done({revision,savedAt:timers.now()});})});
 c.setContext('scope');c.changed('a');await timers.to(5000);c.changed('b');
 c.beforeCompletion();seen.push('completion');
 assert.equal(signal.aborted,true);resolve();await timers.to(45000);
 assert.deepEqual(seen,['completion']);
});
