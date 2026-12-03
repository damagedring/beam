import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriveSessionRouter,createRuntimeWriters} from '../server/drive-session.mjs';
const origin='https://beam.example';
const prefix='/integrations/google-drive/';
const job='1'.repeat(32),writer='2'.repeat(32),nonce='3'.repeat(32);
const at='2026-12-01T09:00:00Z';
function fixture(){
 let time=Date.parse(at),flow='';const exchanges=[],records=[];
 const route=createDriveSessionRouter({origin,clientId:'123-example.apps.googleusercontent.com',clientSecret:'test-secret',
  stateSecret:Buffer.alloc(32,22).toString('base64url'),now:()=>time,request:async(url)=>{
   exchanges.push(url);
   if(new URL(url).pathname.endsWith('/about'))return Response.json({user:{permissionId:'test-account'}});
   return Response.json({access_token:'only-on-server',scope:'https://www.googleapis.com/auth/drive.file',token_type:'Bearer',expires_in:600});
  },writerFor:id=>async ({accessToken,packet})=>{
   assert.equal(id,writer);assert.equal(accessToken,'only-on-server');
   const appended=!!packet&&!records.some(x=>x.job===packet.job);
   if(appended)records.push(packet);
   return {id:records.length?'test-history':null,appended};
  }});
 const get=(path,cookie='')=>route(new Request(origin+prefix+path,{headers:{cookie}}));
 const post=(path,body={},cookie='',from=origin,writerId=writer)=>route(new Request(origin+prefix+path,{method:'POST',headers:{origin:from,cookie,'content-type':'application/json','x-beam-drive-writer':writerId,'x-beam-drive-flow':flow},body:JSON.stringify(body)}));
 return {get,post,records,exchanges,flow:value=>{flow=value;},advance:ms=>{time+=ms;}};
}
test('Drive sync continues after the auth tab closes; replay is not another write',async()=>{
 const {get,post,records,exchanges,flow,advance}=fixture();
 const start=await post('start');
 const url=new URL((await start.json()).authorizeUrl),state=url.searchParams.get('state');
 const stateCookie=start.headers.get('set-cookie').split(';')[0];
 const callback=await get('callback?code=fake&state='+state,stateCookie);
 assert.match(callback.headers.get('location'),/done\?drive=connected$/);
 assert.equal(exchanges.length,1);
 const sessionCookie=callback.headers.getSetCookie()[1].split(';')[0];
 assert.match(callback.headers.getSetCookie()[1],/Secure; HttpOnly; SameSite=Strict/);
 assert.equal((await get('status?flow=another',sessionCookie)).status,200);
 assert.deepEqual(await (await get('status?flow=another',sessionCookie)).json(),{connected:false});
 const status=await (await get('status?flow='+state,sessionCookie)).json();
 assert.equal(status.connected,true);
 assert.match(status.destination,/^[a-f0-9]{64}$/);
 assert.doesNotMatch(status.destination,/test-account/);
 assert.equal((await get('done?drive=connected')).status,200);
 assert.equal(await (await get('close.js')).text(),'window.close();');
 const log={format:'beam-inspection-log',version:1,workflow:'return',order:'test-order',carton:null,at,outcome:'matched',scans:[{code:'demo',quantity:1,at,unit:'each'}]};
 const payload={nonce,job,type:'beam-drive/log',text:JSON.stringify(log)};
 assert.equal((await post('sync',payload)).status,401);
 assert.equal((await post('sync',payload,sessionCookie,'https://elsewhere.example')).status,403);
 assert.equal((await post('sync',payload,sessionCookie)).status,401);
 flow(state);
 assert.deepEqual(await (await post('sync',payload,sessionCookie)).json(),{job,id:'test-history',appended:true});
 assert.deepEqual(await (await post('sync',payload,sessionCookie,origin,'4'.repeat(32))).json(),{reason:'history-writer'});
 assert.deepEqual(await (await post('sync',payload,sessionCookie)).json(),{job,id:'test-history',appended:false});
 assert.equal(records.length,1);
 assert.equal((await post('disconnect',{},sessionCookie)).status,204);
 advance(600001);
 assert.equal((await post('sync',payload,sessionCookie)).status,401);
});

test('runtime writer serializes a verified destination across sessions and isolates other destinations',async()=>{
 let now=100,releaseRead,entered;
 const waiting=new Promise(resolve=>{releaseRead=resolve;});
 const started=new Promise(resolve=>{entered=resolve;});
 let count=0;
 const runtime=createRuntimeWriters({now:()=>now,capacity:2,request:async(url)=>{
  if(new URL(url).pathname.endsWith('/about')){
   if(++count===1){entered();await waiting;}
   return Response.json({user:{permissionId:'test-permission'}});
  }
  return Response.json({files:[]});
 }});
 const scope=(owner,target='same-target',expiresAt=200)=>({owner,target,expiresAt});
 const run=sync=>sync({accessToken:'owned',signal:new AbortController().signal,name:'History.json'});
 const first=run(runtime(writer,scope('session-1')));
 await started;
 runtime.release('session-1');
 const next=run(runtime(writer,scope('session-2')));
 await new Promise(setImmediate);
 assert.equal(count,1);
 assert.deepEqual(await run(runtime('4'.repeat(32),scope('session-other','other-target'))),{id:null});
 assert.equal(count,2);
 assert.throws(()=>runtime(writer,scope('session-extra','third-target')),/capacity/);
 releaseRead();
 assert.deepEqual(await first,{id:null});
 assert.deepEqual(await next,{id:null});
 assert.equal(count,3);
 const second=runtime(writer,scope('session-2'));
 assert.throws(()=>runtime('4'.repeat(32),scope('session-2')),/history-writer/);
 now=200;
 assert.deepEqual(await run(runtime(writer,scope('session-3','third-target',300))),{id:null});
 await assert.rejects(run(second),/expired/);
});
