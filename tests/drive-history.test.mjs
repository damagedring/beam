import assert from 'node:assert/strict';
import test from 'node:test';
import {createHistoryWriter,historyName} from '../drive-export/history.mjs';

const at='2026-12-01T00:01:02.000Z';
const packet=(job,order)=>({job:job.repeat(32),log:{format:'beam-inspection-log',version:1,workflow:'return',order,carton:null,at,outcome:'matched',scans:[{code:'001',quantity:2,at,unit:'each'}]}});
function fixture({allowFirstCreate=true,replaceHistory}={}){
 const data=new Map(),calls=[],values=new Map();
 const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 const locks={request:async(_,{signal},fn)=>{assert.equal(signal.aborted,false);return fn();}};
 let fail=false,omitList=false,root='MY-ROOT',id=0,media;
 const request=async(input,init)=>{
  const url=new URL(input),method=init.method||'GET',path=url.pathname;
  calls.push({url,method,init});
  assert.equal(url.origin,'https://www.googleapis.com');
  if(path.endsWith('/about'))return Response.json({user:{permissionId:root+'-PERMISSION'}});
  if(path.endsWith('/root'))return Response.json({}, {status:404});
  if(path.endsWith('/generateIds'))return Response.json({ids:['BEAM-ID-'+(++id)]});
  if(path==='/drive/v3/files'){
   const omitted=omitList;omitList=false;
   const query=/'([A-Za-z-]+)' in parents/.exec(url.searchParams.get('q'))?.[1];
   const target=query==='root'?root:query;
   assert.ok(url.searchParams.get('q').includes("appProperties has { key='beamHistory' and value='v1' }"));
   return Response.json({files:omitted?[]:[...data.values()].map(entry=>entry.file).filter(file=>file.parents.includes(target)&&file.appProperties.beamHistory==='v1')});
  }
  if(method==='GET'){
   const entry=data.get(path.split('/').at(-1));
   if(entry&&url.searchParams.has('alt')&&media)return media();
   return entry?Response.json(url.searchParams.has('alt')?entry.history:entry.file):Response.json({}, {status:404});
  }
  const parts=(await init.body.text()).split(/Content-Type: application\/json(?:; charset=UTF-8)?\r\n\r\n/).slice(1).map(part=>JSON.parse(part.split('\r\n--')[0]));
  const [meta,history]=parts;
  const fileId=meta.id??path.split('/').at(-1);
  if(method==='POST'&&data.has(fileId))return Response.json({},{status:409});
  data.set(fileId,{file:{...data.get(fileId)?.file,...meta,parents:meta.parents??data.get(fileId)?.file.parents??[root],trashed:false,
   size:String(JSON.stringify(history).length),version:'1',headRevisionId:'REV-1',capabilities:{canEdit:true}},history});
  const dropped=fail;fail=false;
  return Response.json(dropped?{}:{id:fileId,parents:data.get(fileId).file.parents},{status:dropped?503:200});
 };
 const sync=createHistoryWriter({request,storage,locks,random:()=> 'a'.repeat(32),allowFirstCreate,
  ...(replaceHistory?{replaceHistory:args=>replaceHistory(args,data)}:{})});
 return {data,calls,values,run:(args)=>sync({accessToken:'test',signal:new AbortController().signal,folder:null,name:'History.json',...args}),
  drop:()=>{fail=true;},hide:()=>{omitList=true;},account:id=>{root=id;},stream:source=>{media=source;}};
}

test('Drive verifies a lost creation acknowledgment and retains new work without safe replacement',async()=>{
 const f=fixture();
 assert.deepEqual(await f.run({}),{id:null});
 f.drop();await assert.rejects(f.run({packet:packet('b','FIRST')}),/drive-unavailable/);
 f.hide();assert.deepEqual(await f.run({packet:packet('b','FIRST')}),{id:'BEAM-ID-1',appended:false});
 await assert.rejects(f.run({packet:packet('c','SECOND')}),/history-replacement-unavailable/);
 await assert.rejects(f.run({name:'Renamed.json'}),/history-conflict/);
 assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST']);
 assert.deepEqual(f.data.get('BEAM-ID-1').history.inspections.map(e=>e.log.order),['FIRST']);
 assert.equal(f.data.get('BEAM-ID-1').file.name,'History.json');
 f.account('OTHER-ROOT');
 assert.deepEqual(await f.run({packet:packet('d','OTHER')}),{id:'BEAM-ID-2',appended:true});
 assert.equal(f.data.get('BEAM-ID-1').history.inspections.length,1);
});

test('production Drive history keeps new work pending when first creation is unproven',async()=>{
 const f=fixture({allowFirstCreate:false});
 assert.deepEqual(await f.run({}),{id:null});
 await assert.rejects(f.run({packet:packet('b','FIRST')}),/history-creation-unavailable/);
 assert.equal(f.calls.some(call=>call.method!=='GET'||call.url.pathname.endsWith('/generateIds')),false);
 assert.equal(f.data.size,0);
});

test('a conditional transport rejects a competing Drive revision and can reconcile the entire history',async()=>{
 let race=true;
 const draft=packet('d','EXTERNAL');
 const f=fixture({replaceHistory:async({current,body},data)=>{
  const prior=data.get(current.id);
  if(race){
   race=false;prior.file.headRevisionId='REV-2';prior.file.version='2';
   prior.history.inspections.push({id:draft.job,log:draft.log});
   prior.file.size=String(Buffer.byteLength(JSON.stringify(prior.history)));
  }
  if(current.headRevisionId!==prior.file.headRevisionId)throw Error('history-conflict');
  prior.history=JSON.parse(new TextDecoder().decode(body));
  prior.file.size=String(body.byteLength);
  return {id:current.id,parent:current.parent};
 }});
 await f.run({packet:packet('b','FIRST')});
 await assert.rejects(f.run({packet:packet('c','SECOND')}),/history-conflict/);
 assert.deepEqual(f.data.get('BEAM-ID-1').history.inspections.map(e=>e.log.order),['FIRST','EXTERNAL']);
 await f.run({packet:packet('c','SECOND')});
 await f.run({packet:packet('c','SECOND')});
 assert.deepEqual(f.data.get('BEAM-ID-1').history.inspections.map(e=>e.log.order),['FIRST','EXTERNAL','SECOND']);
});

test('Drive keeps a chosen folder exact and never overwrites another browser, an invalid file, or a namesake',async()=>{
 const f=fixture(),folder={id:'SHARED-FOLDER',name:'Approved folder',driveId:'TEAM-DRIVE',resourceKey:'RESOURCE-KEY'};
 f.data.set('NAMESAKE',{file:{name:'History.json',parents:[folder.id],appProperties:{},trashed:false}});
 await f.run({packet:packet('c','SHARED'),folder});
 assert.deepEqual(f.data.get('BEAM-ID-1').file.parents,['SHARED-FOLDER']);
 assert.equal(f.calls.find(call=>call.url.pathname==='/drive/v3/files').url.searchParams.get('driveId'),'TEAM-DRIVE');
 assert.equal(f.calls.at(-1).url.searchParams.get('supportsAllDrives'),'true');
 assert.equal(f.calls.at(-1).init.headers['X-Goog-Drive-Resource-Keys'],'SHARED-FOLDER/RESOURCE-KEY');
 assert.equal(f.data.get('NAMESAKE').file.name,'History.json');
 const managed=f.data.get('BEAM-ID-1');
 managed.file.appProperties.beamWriter='f'.repeat(32);
 await assert.rejects(f.run({packet:packet('b','FORBIDDEN'),folder}),/history-writer/);
 managed.file.appProperties.beamWriter='a'.repeat(32);
 managed.history={format:'unexpected'};
 await assert.rejects(f.run({packet:packet('b','FORBIDDEN'),folder}),/history-conflict/);
 assert.equal(f.calls.filter(x=>x.method!=='GET').length,1);
 assert.equal(historyName('  검사 이력.JSON  '),'검사 이력.json');
 assert.equal(historyName('../another.json'),'');
});

test('a tagged replacement with the same writer and event cannot displace a pinned file',async()=>{
 const f=fixture(),first=packet('b','FIRST');
 await f.run({packet:first});
 assert.deepEqual(await f.run({packet:first}),{id:'BEAM-ID-1',appended:false});
 const moved=f.data.get('BEAM-ID-1');
 f.data.delete('BEAM-ID-1');
 f.data.set('REPLACEMENT',{...moved,file:{...moved.file,id:'REPLACEMENT'}});
 const requests=f.calls.length;
 await assert.rejects(f.run({packet:first}),/history-conflict/);
 assert.equal(f.calls.slice(requests).some(call=>call.url.searchParams.get('alt')==='media'),false);
 assert.ok([...f.values].some(([key,value])=>key.includes('reserved.v2.')&&value==='BEAM-ID-1'));
});

test('a known shared-folder legacy pin remains binding in an account-scoped reservation',async()=>{
 const f=fixture(),first=packet('b','FIRST'),folder={id:'FOLDER',driveId:'TEAM',name:'Fictional folder'};
 await f.run({packet:first,folder});
 for(const key of f.values.keys())if(key.includes('reserved.v2.'))f.values.delete(key);
 f.values.set('beam.history.reserved.v1.FOLDER','OTHER-PINNED-FILE');
 await assert.rejects(f.run({packet:first,folder}),/history-conflict/);
 assert.equal(f.values.get('beam.history.reserved.v1.FOLDER'),'OTHER-PINNED-FILE');
});

test('Drive cancels a remote body as soon as it exceeds the declared history bytes',async()=>{
 const f=fixture();
 await f.run({packet:packet('c','FIRST')});
 f.data.get('BEAM-ID-1').file.size='1';
 let reads=0,cancelled=false;
 f.stream(()=>new Response(new ReadableStream({
  pull(controller){reads++;controller.enqueue(new Uint8Array(128));},
  cancel(){cancelled=true;},
 },{highWaterMark:0})));
 await assert.rejects(f.run({packet:packet('d','SECOND')}),/history-conflict/);
 assert.equal(reads,1);
 assert.equal(cancelled,true);
 assert.equal(f.calls.filter(call=>call.method!=='GET').length,1);
});
