import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { createOrgAuth, normalizeOrganizationOrigin } from '../organization-server/auth.mjs';
import { createOrganizationRouter } from '../organization-server/router.mjs';

const origin='https://beam.example';
const clientId='12345-org.apps.googleusercontent.com';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),alg:'RS256',kid:'synthetic',use:'sig'};
const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
function signToken(claims){
 const data=encode({alg:'RS256',kid:'synthetic'})+'.'+encode(claims);
 return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');
}

function setup(){
 let time=1_775_000_000_000, expectedNonce='',outcome={}, rpcs=[], exchanges=[];
 const auth=createOrgAuth({origin,clientId,clientSecret:'synthetic-secret',now:()=>time,fetcher:async(url,options)=>{
  assert.equal(options.redirect,'error');
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
  assert.equal(url,'https://oauth2.googleapis.com/token');
  exchanges.push(options.body);
  return Response.json({id_token:signToken({sub:'fixture-verified-subject',email:'Manager@Example.test',email_verified:true,
    iss:'https://accounts.google.com',aud:clientId,nonce:expectedNonce,iat:Math.floor(time/1000),exp:Math.floor(time/1000)+3600,...outcome})});
 }});
 const store={
  list(user){rpcs.push({user});return [{id:'org-1',name:'Synthetic test site',role:'owner'}];},
  create(user,body){rpcs.push({user,body});return {id:'org-2',...body};},
  folder(user,id,body){rpcs.push({user,id,body});throw Object.assign(new Error('do not serialize this secret'),{status:403});},
 };
 const route=createOrganizationRouter({origin,auth,store});
 const req=(path,options)=>new Request(origin+path,options);
 const start=async()=>{
  const res=await route(req('/auth/google/start'));
  const url=new URL(res.headers.get('location'));
  expectedNonce=url.searchParams.get('nonce');
  const cookie=res.headers.get('set-cookie').split(';')[0];
  const state=url.searchParams.get('state');
  const finish=(extra='code=test',patch={})=>route(req('/auth/google/callback?state='+state+'&'+extra,{headers:{cookie,...patch}}));
  return {url,cookie,finish};
 };
 return {req,route,start,exchanges,rpcs,advance:ms=>{time+=ms;},token:payload=>{outcome=payload;}};
}

test('verified Google sign-in binds state, PKCE and nonce, returns only an opaque session cookie',async()=>{
 const {start,req,route,exchanges,rpcs}=setup();
 assert.deepEqual(await (await route(req('/api/org/session'))).json(),{user:null});
 assert.equal((await route(req('/api/orgs'))).status,401);
 const {url,finish}=await start();
 assert.equal(url.origin,'https://accounts.google.com');
 assert.equal(url.searchParams.get('scope'),'openid email');
 assert.equal(url.searchParams.get('redirect_uri'),origin+'/auth/google/callback');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.equal(url.searchParams.get('client_secret'),null);
 const response=await finish();
 assert.equal(response.headers.get('location'),origin+'/?orgAuth=connected');
 assert.equal(await response.text(),'');
 const [,cookie]=response.headers.getSetCookie();
 assert.match(cookie,/^__Host-beam-org-session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax/);
 assert.equal(url.searchParams.get('code_challenge'),createHash('sha256').update(exchanges[0].get('code_verifier')).digest('base64url'));
 const clientCookie=cookie.split(';')[0];
 const user={id:'fixture-verified-subject',email:'manager@example.test'};
 assert.deepEqual(await (await route(req('/api/org/session',{headers:{cookie:clientCookie}}))).json(),{user});
 assert.equal((await route(req('/api/orgs',{headers:{cookie:clientCookie}}))).status,200);
 assert.deepEqual(rpcs,[{user}]);
 const logout=await route(req('/api/org/logout',{method:'POST',headers:{cookie:clientCookie,Origin:origin}}));
 assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
 assert.deepEqual(await (await route(req('/api/org/session',{headers:{cookie:clientCookie}}))).json(),{user:null});
 assert.equal((await finish()).headers.get('location'),origin+'/?orgAuth=failed');
});

test('cancellation, cross-site start, wrong state, email, nonce and expired exchange never create a session',async()=>{
 const {req,route,start,advance,token,exchanges}=setup();
 assert.equal((await route(req('/auth/google/start',{headers:{'Sec-Fetch-Site':'cross-site'}}))).status,403);
 let tx=await start();
 assert.equal((await tx.finish('code=x&state=second')).headers.get('location'),origin+'/?orgAuth=failed');
 assert.equal((await tx.finish('error=access_denied')).headers.get('location'),origin+'/?orgAuth=cancelled');
 assert.equal(exchanges.length,0);
 for(const claims of [{email_verified:false},{nonce:'unrelated'},{aud:'unrelated'},{exp:0}]){
  tx=await start();token(claims);
  const r=await tx.finish();assert.equal(r.headers.get('location'),origin+'/?orgAuth=failed');
  assert.equal(r.headers.getSetCookie().length,1);
 }
 tx=await start();advance(601_000);
 assert.equal((await tx.finish()).headers.get('location'),origin+'/?orgAuth=failed');
 assert.equal(exchanges.length,4);
 assert.throws(()=>normalizeOrganizationOrigin('http://beam.example'));
 assert.throws(()=>normalizeOrganizationOrigin('https://beam.example/path'));
});

test('API requires local JSON for mutations and returns only generic authorization errors',async()=>{
 const {req,route,start,rpcs}=setup();
 const tx=await start(),response=await tx.finish();
 const cookie=response.headers.getSetCookie()[1].split(';')[0];
 const post=(path,body,headers={})=>route(req(path,{method:'POST',body,headers:{cookie,Origin:origin,'Content-Type':'application/json',...headers}}));
 assert.equal((await post('/api/orgs','{}',{Origin:'https://bad.example'})).status,403);
 assert.equal((await post('/api/orgs','[]')).status,400);
 assert.equal((await post('/api/orgs','{}',{'Content-Type':'text/plain'})).status,400);
 assert.equal((await post('/api/orgs',JSON.stringify({name:'a'.repeat(17_000)}))).status,413);
 assert.equal(rpcs.length,0);
 assert.equal((await post('/api/orgs','{"name":"Synthetic"}')).status,201);
 const failure=await post('/api/orgs/team/ folders'.replace(' ',''),'{}');
 assert.equal(failure.status,403);
 assert.deepEqual(await failure.json(),{error:'access_denied'});
 assert.equal(failure.headers.get('cache-control'),'no-store');
});

test('the authenticated actor must match the tab that submitted an inspection', async ()=>{
 const alice={id:'alice',email:'alice@example.test'}, bob={id:'bob',email:'bob@example.test'};
 let session=alice, recorded=[];
 const route=createOrganizationRouter({origin,auth:{user:()=>session},store:{record(user,orgId,body){
  recorded.push({user,orgId,body});
  return {eventId:body.eventId,duplicate:false};
 }}});
 const log={workflow:'return',at:'2026-12-01T04:00:00.000Z',outcome:'matched',scanCount:3};
 const send=actorId=>route(new Request(origin+'/api/orgs/fixture/history',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({actorId,scopeId:'scope',eventId:'event',log}),
 }));
 assert.equal((await send(alice.id)).status,200);
 session=bob;
 assert.equal((await send(alice.id)).status,403);
 assert.deepEqual(recorded,[{user:alice,orgId:'fixture',body:{scopeId:'scope',eventId:'event',log}}]);
});

test('only current claims from the configured identity provider create a session', async () => {
 const {req,route,start,token}=setup();
 const now=1_775_000_000;
 const claimCases=[
  ['issuer',{iss:'https://issuer.example.test'}],
  ['authorized party',{azp:'67890-other.apps.googleusercontent.com'}],
  ['future issue time',{iat:now+61}],
  ['stale issue time',{iat:now-901}],
  ['missing issue time',{iat:undefined}],
 ];
 for(const [claim,claims] of claimCases){
  token(claims);
  const {finish}=await start();
  const response=await finish();
  assert.equal(response.headers.get('location'),origin+'/?orgAuth=failed',claim);
  assert.equal(response.headers.getSetCookie().length,1,claim);
  assert.ok(response.headers.getSetCookie().every(cookie=>!cookie.startsWith('__Host-beam-org-session=')),claim);
  assert.deepEqual(await (await route(req('/api/org/session'))).json(),{user:null},claim);
 }
 token({azp:clientId});
 const {finish}=await start();
 assert.equal((await finish()).headers.get('location'),origin+'/?orgAuth=connected');
});
