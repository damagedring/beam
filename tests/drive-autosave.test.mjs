import assert from 'node:assert/strict';
import test from 'node:test';
import {createDriveAutosave} from '../drive-export/autosave.mjs';
import {decodeInspectionLog} from '../drive-export/core.mjs';
import {inspectionDriveLog} from '../src/app/drive-completion-log.js';
import {attachDriveExport} from '../src/app/drive-export.js';

const nonce='5a'.repeat(16),job='6b'.repeat(16),at='2026-11-30T23:00:00.000Z';
const log=inspectionDriveLog({workflow:'outbound',order:'OUT-01',carton:'BOX-1',at,outcome:'difference',events:[{value:'000001',quantity:6,at,unit:'case',name:'private customer',note:'hidden'}]},e=>e.value,e=>e.quantity,e=>e.unit);
const packet={type:'beam-drive/log',nonce,job,text:JSON.stringify(log)};

test('scoped completion logs preserve leading zeros and FULL quantities, without RAW, notes or identity data',()=>{
 const decoded=decodeInspectionLog(packet,nonce);
 assert.deepEqual(decoded,{job,log});
 assert.deepEqual(log.scans,[{code:'000001',quantity:6,at,unit:'case'}]);
 for(const polluted of [{...log,raw:[]},{...log,scans:[{...log.scans[0],name:'customer'}]},{...log,scans:[{...log.scans[0],quantity:0}]}]){
  assert.throws(()=>decodeInspectionLog({...packet,text:JSON.stringify(polluted)},nonce),/invalid-log/);
 }
 assert.throws(()=>decodeInspectionLog({...packet,job:'../folder'},nonce),/invalid-log-packet/);
});

test('Google grant is session-only; upload stops on expiration, cancellation or uncertain delivery',async()=>{
 let now=50,writes=0;const sent=[],stopped=[];
 const session=createDriveAutosave({nonce,now:()=>now,send:m=>sent.push(m),stop:r=>stopped.push(r),save:async({accessToken})=>{assert.equal(accessToken,'only-memory');writes++;return {id:'DRIVE-1'};}});
 assert.equal(session.authorize('only-memory',2),true);
 session.select({folder:null,name:'History.json'});
 await session.receive({...packet,nonce:job});
 assert.equal(writes,0);
 await session.receive(packet);
 assert.equal(writes,1);assert.deepEqual(sent,[{type:'beam-drive/log-saved',nonce,job,id:'DRIVE-1'}]);
 now=2050;await session.receive(packet);
 assert.deepEqual(stopped,['expired']);assert.equal(writes,1);
 assert.equal(session.authorize('other',99),false);

 let abort,resolve;
 const active=createDriveAutosave({nonce,send:m=>sent.push(m),stop:r=>stopped.push(r),save:({signal})=>{abort=signal;return new Promise(done=>resolve=done);}});
 assert.equal(active.authorize('only-memory',60),true);
 active.select({folder:null,name:'History.json'});
 const sending=active.receive(packet);
 await active.receive({type:'beam-drive/cancel',nonce});assert.equal(abort.aborted,true);
 resolve({id:'NOT-ACKED'});await sending;
 assert.deepEqual(stopped,['expired','uncertain']);assert.equal(sent.length,1);

 const broken=createDriveAutosave({nonce,send:m=>sent.push(m),stop:r=>stopped.push(r),save:async()=>{throw Error('upload-unconfirmed');}});
 broken.authorize('only-memory',60);broken.select({folder:null,name:'History.json'});await broken.receive(packet);
 assert.deepEqual(sent.at(-1),{type:'beam-drive/sync-paused',nonce,job,reason:'retry'});
});

test('main app sends nothing before opt-in and grant; stops unsent work when off',async()=>{
 const elements=new Map(),out=[],listeners={},port={postMessage:m=>out.push(m),start(){},close(){}};
 const $=id=>{
  if(!elements.has(id))elements.set(id,{dataset:{},classList:{toggle(){}},toggleAttribute(){},parentElement:{},attrs:{},setAttribute(k,v){this.attrs[k]=v;},close(){},showModal(){},focus(){},addEventListener(){},removeAttribute(){}});
  return elements.get(id);
 };
 let nextJob=0;
 const origin='https://export.example.test',popup={postMessage(){},close(){this.closed=true;}};
 const window={open:()=>popup,addEventListener(k,v){listeners[k]=v;},removeEventListener(k){delete listeners[k];}};
 const trigger=$('beamDriveExport'),sync=$('beamDriveAutosave');
 Object.assign(trigger.dataset,{exportOrigin:origin,autosave:'1'});
 const app=attachDriveExport({$,getState:()=>({data:{raw:[]}}),beamL:(_,e)=>e,closeFileMenu(){},prepareSave(){assert.fail('no raw snapshot');},
  environment:{window,location:new URL('https://beam.example.test'),crypto:{getRandomValues:b=>b.fill(0x5a),randomUUID:()=>[job,nonce][nextJob++]},MessageChannel:class {port1=port;port2={};},setTimeout:()=>1,clearTimeout(){},setInterval:()=>2,clearInterval(){}}});
 assert.equal($('beamCloudGoogleConnection').textContent,'Automatically save completed inspections in one file.');
 app.queueCompletion(()=>assert.fail('off'));assert.deepEqual(out,[]);
 trigger.onclick();
 assert.equal($('beamCloudGoogleConnection').textContent,'Connecting…');
 await listeners.message({source:popup,origin,data:{type:'beam-drive/ready',nonce}});
 app.queueCompletion(()=>assert.fail('before authorization'));assert.equal(out.length,1);
 port.onmessage({data:{type:'beam-drive/sync-ready',nonce,name:'History.json',folder:null}});
 assert.equal(sync.attrs['aria-checked'],'true');
 assert.equal($('beamCloudGoogleConnection').textContent,'Connected');
 assert.equal($('beamCloudGoogleSync').textContent,'Not synced yet.');
 app.queueCompletion(()=>log);app.queueCompletion(()=>log);
 assert.equal(out.length,2);assert.equal(out[1].type,'beam-drive/log');
 assert.equal($('beamCloudGoogleSync').textContent,'Syncing…');
 sync.onclick();
 assert.equal(sync.attrs['aria-checked'],'false');
 port.onmessage({data:{type:'beam-drive/log-saved',nonce,job,id:'DRIVE-1'}});
 assert.equal($('beamCloudGoogleSync').textContent,'Inspection history is waiting to sync.');
 $('beamDriveConnect').onclick();
 assert.equal(out.at(-1).type,'beam-drive/cancel');
 port.onmessage({data:{type:'beam-drive/log-saved',nonce,job,id:'DRIVE-1'}});
 assert.equal(out.length,3);assert.equal(sync.attrs['aria-checked'],'false');
 assert.equal($('beamCloudGoogleConnection').textContent,'Automatically save completed inspections in one file.');
 assert.equal($('beamCloudGoogleSync').hidden,true);
 app.queueCompletion(()=>assert.fail('after off'));
});
