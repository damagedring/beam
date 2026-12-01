import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleDriveRedirect} from '../server/google-drive-redirect.mjs';

const origin='https://beam.example';
const path='/integrations/google-drive/';
const scope='https://www.googleapis.com/auth/drive.file';
const sessionId='C'.repeat(43);
const configuration={origin,clientId:'123-example.apps.googleusercontent.com',clientSecret:'synthetic-secret',
 stateSecret:Buffer.alloc(32,12).toString('base64url')};
function fixture(overrides={}){
 let now=1_000_000;
 const exchanges=[],sessions=[];
 const handle=createGoogleDriveRedirect({...configuration,now:()=>now,request:async(url,args)=>{
  exchanges.push({url,args});return Response.json({access_token:'synthetic-token',token_type:'Bearer',expires_in:900,scope});
 },beginSession:async grant=>{
  sessions.push(grant);return '__Host-beam-drive-session='+sessionId+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=900';
 },...overrides});
 const start=async ()=>{
  const response=await handle(new Request(origin+path+'start',{method:'POST',headers:{Origin:origin}}));
  assert.equal(response.status,303);
  const location=new URL(response.headers.get('Location')),cookie=response.headers.get('Set-Cookie');
  assert.match(cookie,/Secure; HttpOnly; SameSite=Lax/);
  const state=location.searchParams.get('state');
  const callback=(result='code=test',cookieValue=cookie.split(';')[0])=>handle(new Request(
   origin+path+'callback?state='+state+'&'+result,{headers:cookieValue?{Cookie:cookieValue}:{}}));
  return {location,callback,cookie:cookie.split(';')[0]};
 };
 return {handle,start,exchanges,sessions,advance:ms=>{now+=ms;}};
}

test('same-tab OAuth redirects to Google and back without a credential in the URL',async ()=>{
 const {start,exchanges,sessions}=fixture();
 const {location,callback,cookie}=await start();
 assert.equal(location.origin,'https://accounts.google.com');
 assert.equal(location.searchParams.get('scope'),scope);
 assert.equal(location.searchParams.get('redirect_uri'),origin+path+'callback');
 assert.equal(location.searchParams.get('code_challenge_method'),'S256');
 assert.equal(location.searchParams.get('client_secret'),null);
 const result=await callback();
 assert.equal(result.headers.get('Location'),origin+'/?drive=connected');
 assert.equal(result.headers.get('Cache-Control'),'no-store');
 assert.equal(await result.text(),'');
 assert.deepEqual(sessions,[{accessToken:'synthetic-token',expiresAt:1_900_000}]);
 assert.deepEqual(result.headers.getSetCookie().map(c=>c.split(';')[0]),['__Host-beam-drive-state=','__Host-beam-drive-session='+sessionId]);
 const [{url,args}]=exchanges;
 assert.equal(url,'https://oauth2.googleapis.com/token');
 assert.equal(args.redirect,'error');
 assert.equal(args.body.get('code_verifier'),cookie.split('.')[1]);
});

test('CSRF, missing transaction, duplicate state, forged cookie and expired callbacks never exchange',async ()=>{
 const {handle,start,exchanges,advance}=fixture();
 assert.equal((await handle(new Request(origin+path+'start',{method:'POST',headers:{Origin:'https://other.example'}}))).status,403);
 const {callback,cookie}=await start();
 for(const response of [await callback('code=test',''),await callback('code=test&state=spoof'),
  await callback('code=test',cookie.replace(/\.[^.]+$/,'.'+'A'.repeat(43)))]){
  assert.equal(response.headers.get('Location'),origin+'/?drive=failed');
 }
 advance(600_000);
 assert.equal((await callback()).headers.get('Location'),origin+'/?drive=failed');
 assert.equal(exchanges.length,0);
});

test('cancel returns to Beam and a wrong scope cannot establish a session',async ()=>{
 const {start,sessions}=fixture({request:async()=>Response.json({access_token:'wrong',token_type:'Bearer',expires_in:900,scope:scope+' unrelated'})});
 const {callback}=await start();
 assert.equal((await callback('error=access_denied')).headers.get('Location'),origin+'/?drive=cancelled');
 assert.equal((await callback()).headers.get('Location'),origin+'/?drive=failed');
 assert.equal(sessions.length,0);
});
