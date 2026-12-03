import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createOneDriveHistory} from '../onedrive-export/history.mjs';

const writer='a'.repeat(32),job='b'.repeat(32),later='c'.repeat(32),at='2026-12-01T01:00:00.000Z';
const log={format:'beam-inspection-log',version:1,workflow:'outbound',order:'SYN-1',carton:'BOX-1',at,outcome:'matched',scans:[{code:'0012',quantity:6,at,unit:'case'}]};
const name='Beam-inspection-history.json',storageHost='https://sample.files.1drv.com/fixture';
const args={token:'fake-token',kind:'personal',driveId:'TEST-DRIVE',folderId:'TEST-FOLDER',job,text:JSON.stringify(log)};
const response=(payload,status=200)=>new Response(JSON.stringify(payload),{status});
function fixture({existing=null,tagChanged=false,host=storageHost,failedResponse=false}={}){
 const calls=[],stored=new Map([['beam.onedrive.writer.v1',writer]]);
 let snapshot=existing,version=1,drop=failedResponse,id='HISTORY-ID';
 const item=()=>({id,file:{},eTag:'"version-'+version+'"',name,size:Buffer.byteLength(JSON.stringify(snapshot)),parentReference:{driveId:'TEST-DRIVE',id:'TEST-FOLDER'},'@microsoft.graph.downloadUrl':host});
 const requests=async(url,options)=>{
  calls.push({url,options});const path=new URL(url).pathname;
  if(options.method==='GET'){
   if(url===host)return response(snapshot);
   if(!snapshot)return response({},404);
   if(path.endsWith('/HISTORY-ID')&&tagChanged)return response({...item(),eTag:'"someone-changed-it"'});
   return response(item());
  }
  assert.equal(options.method,'PUT');
  if(snapshot)assert.equal(options.headers['If-Match'],item().eTag);
  else assert.match(url,/conflictBehavior=fail$/);
  const status=snapshot?200:201;
  snapshot=JSON.parse(new TextDecoder().decode(options.body));version++;
  if(drop){drop=false;return response({},503);}
  return response(item(),status);
 };
 const sync=createOneDriveHistory({storage:{getItem:key=>stored.get(key),setItem:(k,v)=>stored.set(k,v)},locks:{request:async(name,_options,fn)=>{assert.equal(name,'beam-onedrive-history');return fn();}},request:requests});
 return {sync,calls,history:()=>snapshot,replaceId:value=>{id=value;},remove:()=>{snapshot=null;}};
}

test('append completed inspections to a single pinned item and never authenticate content-host requests',async()=>{
 const f=fixture();
 assert.deepEqual(await f.sync({...args,text:''}),{id:null,changed:false});
 assert.deepEqual(await f.sync(args),{id:'HISTORY-ID',changed:true});
 assert.deepEqual(await f.sync({...args,job:later}),{id:'HISTORY-ID',changed:true});
 assert.deepEqual(f.history().inspections.map(entry=>entry.id),[job,later]);
 assert.equal(f.history().inspections[0].log.scans[0].code,'0012');
 assert.match(f.calls.find(entry=>entry.url===storageHost).options.redirect,/error/);
 assert.equal(f.calls.find(entry=>entry.url===storageHost).options.headers,undefined);
 assert.equal(f.calls.filter(entry=>entry.options.method==='PUT').length,2);
 assert.match(f.calls.at(-1).url,/items\/HISTORY-ID\/content$/);
});

test('a lost create response is verified by event ID on manual retry, not written a second time',async()=>{
 const f=fixture({failedResponse:true});
 await assert.rejects(f.sync(args),/upload-unconfirmed/);
 assert.deepEqual(await f.sync(args),{id:'HISTORY-ID',changed:false});
 assert.equal(f.calls.filter(entry=>entry.options.method==='PUT').length,1);
});

test('a previously pinned item cannot be replaced by copied content or silently recreated',async()=>{
 const f=fixture();
 await f.sync(args);
 const before=f.calls.length;
 f.replaceId('OTHER-ITEM');
 await assert.rejects(f.sync(args),/history-conflict/);
 assert.equal(f.calls.slice(before).some(call=>call.url===storageHost),false);
 f.remove();
 await assert.rejects(f.sync({...args,job:later}),/history-conflict/);
 assert.equal(f.calls.filter(call=>call.options.method==='PUT').length,1);
});

test('reject unrelated files, unexpected content hosts, other browser, revision change and privacy-bearing input',async()=>{
 for(const config of [
  {existing:{format:'not-beam'}},
  {existing:{format:'beam-inspection-history',version:1,writer:'d'.repeat(32),inspections:[]}},
  {existing:{format:'beam-inspection-history',version:1,writer,inspections:[]},tagChanged:true},
  {existing:{format:'beam-inspection-history',version:1,writer,inspections:[]},host:'https://sample.files.1drv.com.unexpected.invalid/probe'},
 ]){
  const f=fixture(config);await assert.rejects(f.sync(args),/history-conflict|history-writer/);
  assert.ok(f.calls.every(entry=>entry.options.method==='GET'));
  assert.ok(f.calls.every(entry=>!new URL(entry.url).hostname.endsWith('.invalid')));
 }
 const f=fixture();
 await assert.rejects(f.sync({...args,text:JSON.stringify({...log,raw:[]})}),/invalid-log/);
 assert.equal(f.calls.length,0);
});
