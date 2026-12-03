// Same-tab OAuth transport. Integrate with a server-side history session, never a static bundle.
const scope='https://www.googleapis.com/auth/drive.file';
const authURL='https://accounts.google.com/o/oauth2/v2/auth';
const tokenURL='https://oauth2.googleapis.com/token';
const cookieName='__Host-beam-drive-state';
const maxAge=600;
const utf8=new TextEncoder();
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const decode=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0));
const nonce=()=>encode(crypto.getRandomValues(new Uint8Array(32)));

export function createGoogleDriveRedirect({origin,clientId,clientSecret,stateSecret,beginSession,popup=false,request=globalThis.fetch,now=Date.now,
 prefix='/integrations/google-drive/',returnPath=popup?prefix+'done':'/',sessionCookieName='__Host-beam-drive-session',
 rememberState,consumeState,authorizeResponse=popup}){
 const startPath=prefix+'start',callbackPath=prefix+'callback';
 const transactionName=prefix==='/integrations/google-drive/'?cookieName:'__Host-beam-organization-drive-state';
 const emptyCookie=transactionName+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
 if(!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(origin)||new URL(origin).origin!==origin||
  !/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)||
  typeof clientSecret!=='string'||!clientSecret||!(/^[A-Za-z0-9_-]{43}$/).test(stateSecret)||
  typeof beginSession!=='function'||!/^\/(?:[a-z-]+\/)+$/.test(prefix)||
  !/^\/(?!\/)[A-Za-z0-9_/?&=-]*$/.test(returnPath)||!/^__Host-beam-[a-z-]+$/.test(sessionCookieName)||
  (!!rememberState!==!!consumeState))throw Error('Invalid Google Drive redirect configuration');
 const key=crypto.subtle.importKey('raw',decode(stateSecret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const redirectUri=origin+callbackPath;
 const redirect=(location,cookies=[])=>{
  const output=new Headers({...headers,Location:location});
  for(const cookie of cookies)output.append('Set-Cookie',cookie);
  return new Response(null,{status:303,headers:output});
 };
 const returnToBeam=(result,session)=>redirect(origin+returnPath+(returnPath.includes('?')?'&':'?')+'drive='+result,[emptyCookie,...(session?[session]:[])]);
 async function start(req){
  if(req.method!=='POST'||req.headers.get('Origin')!==origin)return new Response(null,{status:403,headers});
  const state=nonce(),verifier=nonce(),issued=Math.floor(now()/1000);
  const data=state+'.'+verifier+'.'+issued;
  const mac=encode(await crypto.subtle.sign('HMAC',await key,utf8.encode(data)));
  const challenge=encode(await crypto.subtle.digest('SHA-256',utf8.encode(verifier)));
  const outbound=new URL(authURL);
  outbound.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',
   scope,state,code_challenge:challenge,code_challenge_method:'S256',access_type:'online',prompt:'select_account',include_granted_scopes:'false'});
  try{await rememberState?.(state);}catch{return returnToBeam('failed');}
  const cookie=transactionName+'='+data+'.'+mac+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge;
  if(authorizeResponse)return Response.json({authorizeUrl:outbound.href},{headers:{...headers,'Set-Cookie':cookie}});
  return redirect(outbound.href,[cookie]);
 }
 async function callback(req,url){
  if(req.method!=='GET')return new Response(null,{status:405,headers});
  const values=(req.headers.get('Cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(transactionName+'='));
  const transaction=values.length===1?values[0].slice(transactionName.length+1):'';
  const match=/^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})\.(\d{1,13})\.([A-Za-z0-9_-]{43})$/.exec(transaction);
  if(!match||url.searchParams.getAll('state').length!==1||url.searchParams.get('state')!==match[1])return returnToBeam('failed');
  const [,state,verifier,issued,mac]=match;
  const age=Math.floor(now()/1000)-Number(issued);
  if(age<0||age>=maxAge||!await crypto.subtle.verify('HMAC',await key,decode(mac),utf8.encode(state+'.'+verifier+'.'+issued)))return returnToBeam('failed');
  if(consumeState&&!await consumeState(state))return returnToBeam('failed');
  if(url.searchParams.has('error'))return returnToBeam(url.searchParams.get('error')==='access_denied'?'cancelled':'failed');
  const code=url.searchParams.get('code');
  if(url.searchParams.getAll('code').length!==1||!code||!(/^[\x21-\x7e]{1,2048}$/).test(code))return returnToBeam('failed');
  try{
   const body=new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,
    redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:verifier});
   const response=await request(tokenURL,{method:'POST',redirect:'error',cache:'no-store',body,signal:AbortSignal.timeout(10_000)});
   if(!response.ok)return returnToBeam('failed');
   const token=await response.json();
   if(!(/^[\x21-\x7e]{1,8192}$/).test(token.access_token??'')||!/^bearer$/i.test(token.token_type??'')||
    token.scope?.trim()!==scope||!Number.isSafeInteger(token.expires_in)||token.expires_in<1)return returnToBeam('failed');
   // The host must establish an opaque Secure, HttpOnly session; never return Google's bearer token.
   const session=await beginSession({accessToken:token.access_token,expiresAt:now()+Math.min(token.expires_in,3600)*1000,...(popup?{flow:state}:{})});
   if(typeof session!=='string'||!session.startsWith(sessionCookieName+'=')||!/^[A-Za-z0-9_-]{43,128}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=[1-9]\d{0,3}$/.test(session.slice(sessionCookieName.length+1)))return returnToBeam('failed');
   return returnToBeam('connected',session);
  }catch{return returnToBeam('failed');}
 }
 return async req=>{
  const url=new URL(req.url);
  if(url.origin!==origin)return null;
  if(url.pathname===startPath)return start(req);
  if(url.pathname===callbackPath)return callback(req,url);
  return null;
 };
}
