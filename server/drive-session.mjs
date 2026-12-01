import {createGoogleDriveRedirect} from './google-drive-redirect.mjs';
import {defaultHistoryName,createHistoryWriter} from '../drive-export/history.mjs';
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
 function prune(){for(const [key,item] of sessions)if(item.expiresAt<=now()&&!item.busy)sessions.delete(key);}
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
  if(route==='status'&&req.method==='GET')return json({connected:connected&&url.searchParams.get('flow')===session.flow});
  if(['sync','disconnect'].includes(route)&&req.method==='POST'&&(!connected||req.headers.get('x-beam-drive-flow')!==session.flow))return json({},401);
  if(route==='disconnect'&&req.method==='POST'){
   if(session){session.closed=true;session.controller?.abort();sessions.delete(key);}
   return plain(null,204,{'Set-Cookie':cookie('',0)});
  }
  if(route!=='sync'||req.method!=='POST')return json({},404);
  if(!connected)return json({},401);
  if(session.busy)return json({reason:'retry'},409);
  const writer=req.headers.get('x-beam-drive-writer');
  if(!isNonce(writer))return json({},400);
  session.busy=true;
  try{
   const {job,packet}=await packetFrom(req);
   if(session.closed||session.expiresAt<=now())return json({},401);
   session.controller=new AbortController();
   const signal=AbortSignal.any([session.controller.signal,AbortSignal.timeout(100_000)]);
   const sync=writerFor?writerFor(writer):null;
   if(!sync)throw Error('drive-unavailable');
   const result=await sync({accessToken:session.accessToken,packet,signal,folder:null,name:defaultHistoryName});
   if(session.closed)return json({},401);
   return json({job,id:result.id,appended:result.appended===true});
  }catch(error){
   if(error.message==='expired'){sessions.delete(key);return json({},401);}
   if(error.message.startsWith('invalid-')||error instanceof SyntaxError)return json({},400);
   const reason=['history-writer','history-conflict','history-size','local-lock-unavailable'].includes(error.message)?error.message:'retry';
   return json({reason},409);
  }finally{session.controller=null;session.busy=false;}
 };
}

// Storage holds only provider reservation identifiers and expected parents.
// Same-writer operations in this process are serialized, including across tabs.
export function createRuntimeWriters(config={}){
 const stores=new Map(),locks=new Map();
 return id=>{
  if(!stores.has(id)){
   if(stores.size>=64)throw Error('capacity');
   stores.set(id,new Map([['beam.history.writer.v1',id]]));
  }
  const entries=stores.get(id);
  const storage={getItem:key=>entries.get(key)??null,setItem:(key,val)=>{
   if(entries.size>=256&&!entries.has(key))throw Error('capacity');
   entries.set(key,val);
  }};
  return createHistoryWriter({...config,storage,locks:{request(_name,{signal},job){
   const previous=locks.get(id)??Promise.resolve();
   const next=previous.catch(()=>{}).then(()=>{signal.throwIfAborted();return job();});
   locks.set(id,next);
   const clear=()=>{if(locks.get(id)===next)locks.delete(id);};
   next.then(clear,clear);
   return next;
  }}});
 };
}
