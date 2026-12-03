import {createGoogleDriveRedirect} from './google-drive-redirect.mjs';
import {defaultHistoryName,createHistoryWriter,verifyHistoryTarget} from '../drive-export/history.mjs';
import {decodeInspectionLog,isNonce} from '../drive-export/core.mjs';

const prefix='/integrations/google-drive/';
const cookieName='__Host-beam-drive-session';
const limit=50_003_000;
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const plain=(body,status=200,extra={})=>new Response(body,{status,headers:{...headers,...extra}});
const json=(value,status=200)=>Response.json(value,{status,headers});
const makeKey=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const cookie=(value,ttl)=>cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl;

function sessionId(request){
 const values=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
 const key=values.length===1?values[0].slice(cookieName.length+1):'';
 return /^[A-Za-z0-9_-]{43}$/.test(key)?key:'';
}
async function packetFrom(request){
 if((request.headers.get('content-type')||'').split(';')[0]!=='application/json'||!request.body||Number(request.headers.get('content-length'))>limit)throw Error('invalid-packet');
 const reader=request.body.getReader(),chunks=[];let count=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  count+=value.byteLength;if(count>limit){await reader.cancel();throw Error('invalid-packet');}chunks.push(value);
 }
 const message=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,count)));
 if(!isNonce(message?.nonce)||!isNonce(message?.job))throw Error('invalid-packet');
 if(message.type==='beam-drive/history-check')return {job:message.job,packet:null};
 return {job:message.job,packet:decodeInspectionLog(message,message.nonce)};
}

export function createDriveSessionRouter({origin,clientId,clientSecret,stateSecret,now=Date.now,request=globalThis.fetch,writerFor,cap=32}){
 // Tokens exist in this process only. This opt-in preview does not refresh or persist credentials.
 const sessions=new Map();
 function removeSession(key){
  sessions.delete(key);
  writerFor?.release?.(key);
 }
 function prune(){for(const [key,item] of sessions)if(item.expiresAt<=now()&&!item.busy)removeSession(key);}
 function destinationFor(session){
  return session.target??=verifyHistoryTarget({accessToken:session.accessToken,folder:null,name:defaultHistoryName,request,
   signal:AbortSignal.timeout(8_000)}).catch(error=>{session.target=null;throw error;});
 }
 const login=createGoogleDriveRedirect({origin,clientId,clientSecret,stateSecret,now,request,popup:true,beginSession:async grant=>{
  prune();if(sessions.size>=cap)throw Error('capacity');
  const id=makeKey();sessions.set(id,{...grant,busy:false,closed:false,controller:null});
  return cookie(id,Math.max(1,Math.floor((grant.expiresAt-now())/1000)));
 }});
 return async req=>{
  const url=new URL(req.url);
  if(url.origin!==origin||!url.pathname.startsWith(prefix))return null;
  const route=url.pathname.slice(prefix.length);
  if(req.headers.get('sec-fetch-site')==='cross-site'&&route!=='callback')return json({},403);
  if(req.method==='POST'&&req.headers.get('origin')!==origin)return json({},403);
  if(['start','callback'].includes(route))return login(req);
  if(route==='done'&&req.method==='GET'){
   const done=url.searchParams.get('drive')==='connected';
   return plain('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Beam · Google Drive</title><h1>'+ (done?'연결됐어요. 이 탭을 닫아도 돼요.':'연결하지 못했어요. Beam에서 다시 시도해 주세요.')+'</h1><script src="'+prefix+'close.js" defer></script></html>',200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
  }
  if(route==='close.js'&&req.method==='GET')return plain('window.close();',200,{'Content-Type':'text/javascript; charset=utf-8'});
  const key=sessionId(req),session=sessions.get(key);
  const connected=!!session&&!session.closed&&session.expiresAt>now();
  if(route==='status'&&req.method==='GET'){
   if(!connected||url.searchParams.get('flow')!==session.flow)return json({connected:false});
   try{
    const destination=await destinationFor(session);
    return session.closed||session.expiresAt<=now()?json({connected:false}):json({connected:true,destination:destination.key});
   }catch{return json({connected:false});}
  }
  if(['sync','disconnect'].includes(route)&&req.method==='POST'&&(!connected||req.headers.get('x-beam-drive-flow')!==session.flow))return json({},401);
  if(route==='disconnect'&&req.method==='POST'){
   if(session){session.closed=true;session.controller?.abort();removeSession(key);}
   return plain(null,204,{'Set-Cookie':cookie('',0)});
  }
  if(route!=='sync'||req.method!=='POST')return json({},404);
  if(!connected)return json({},401);
  if(session.busy)return json({reason:'retry'},409);
  const writer=req.headers.get('x-beam-drive-writer');
  if(!isNonce(writer))return json({},400);
  if(session.writer&&session.writer!==writer)return json({reason:'history-writer'},409);
  session.busy=true;
  try{
   const {job,packet}=await packetFrom(req);
   if(session.closed||session.expiresAt<=now())return json({},401);
   const destination=await destinationFor(session);
   if(session.closed||session.expiresAt<=now())return json({},401);
   session.writer=writer;
   session.controller=new AbortController();
   const signal=AbortSignal.any([session.controller.signal,AbortSignal.timeout(100_000)]);
   const sync=writerFor?.(writer,{owner:key,target:destination.key,expiresAt:session.expiresAt});
   if(!sync)throw Error('drive-unavailable');
   const result=await sync({accessToken:session.accessToken,packet,signal,folder:null,name:defaultHistoryName});
   if(session.closed)return json({},401);
   return json({job,id:result.id,appended:result.appended===true});
  }catch(error){
   if(error.message==='expired'){removeSession(key);return json({},401);}
   if(error.message.startsWith('invalid-')||error instanceof SyntaxError)return json({},400);
   const reason=['history-writer','history-conflict','history-size','history-creation-unavailable','history-replacement-unavailable','local-lock-unavailable'].includes(error.message)?error.message:'retry';
   return json({reason},409);
  }finally{session.controller=null;session.busy=false;}
 };
}

// Reservation identifiers belong to the authorized session. Keep in-flight
// locks alive until their writes settle, even when the session is released.
export function createRuntimeWriters({now=Date.now,capacity=64,settleMs=3_600_000,...config}={}){
 const owners=new Map(),targets=new Map();
 function prune(){
  const at=now();
  for(const [owner,state] of owners)if(state.closed||state.expiresAt<=at)owners.delete(owner);
  for(const [target,state] of targets)if(!state.lock&&state.expiresAt<=at)targets.delete(target);
 }
 function writerFor(id,{owner,target,expiresAt}){
  prune();
  if(!isNonce(id)||!owner||!target||!Number.isFinite(expiresAt)||expiresAt<=now())throw Error('invalid-writer');
  const current=owners.get(owner);
  if(current&&(current.id!==id||current.target!==target))throw Error('history-writer');
  let shared=targets.get(target);
  if(!shared){
   if(targets.size>=capacity)throw Error('capacity');
   shared={id,expiresAt,entries:new Map([['beam.history.writer.v1',id]]),lock:null};
   targets.set(target,shared);
  }
  if(shared.id!==id)throw Error('history-writer');
  const state=current??{id,target,expiresAt,closed:false};
  owners.set(owner,state);
  shared.expiresAt=Math.max(shared.expiresAt,expiresAt);
  const entries=shared.entries;
  const storage={getItem:key=>entries.get(key)??null,setItem:(key,val)=>{
   if(entries.size>=256&&!entries.has(key))throw Error('capacity');
   entries.set(key,val);
  }};
  return createHistoryWriter({...config,storage,locks:{request(_name,{signal},job){
   const previous=shared.lock??Promise.resolve();
   const next=previous.catch(()=>{}).then(()=>{
    signal.throwIfAborted();
    if(state.closed||state.expiresAt<=now())throw Error('expired');
    return job();
   });
   shared.lock=next;
   const clear=()=>{
    if(shared.lock===next)shared.lock=null;
    if(entries.size>1)shared.expiresAt=Math.max(shared.expiresAt,now()+settleMs);
    prune();
   };
   next.then(clear,clear);
   return next;
  }}});
 }
 writerFor.release=owner=>{
  const state=owners.get(owner);
  if(!state)return;
  state.closed=true;
  const shared=targets.get(state.target);
  if(shared?.entries.size===1&&![...owners.values()].some(other=>!other.closed&&other.target===state.target))shared.expiresAt=now();
  prune();
 };
 return writerFor;
}
