import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

const googleIssuer = 'https://accounts.google.com';
const googleToken = 'https://oauth2.googleapis.com/token';
const googleKeys = 'https://www.googleapis.com/oauth2/v3/certs';
const callback = '/auth/google/callback';
const stateCookie = '__Host-beam-org-state';
const sessionCookie = '__Host-beam-org-session';
const tenMinutes = 600_000;
const sessionLifetime = 8 * 60 * 60_000;
const bytes = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const randomPattern = /^[A-Za-z0-9_-]{43}$/;

function cookie(request, name) {
 const values = (request.headers.get('cookie') ?? '').split(';').map(value => value.trim())
  .filter(value => value.startsWith(name + '=')).map(value => value.slice(name.length + 1));
 return values.length === 1 && randomPattern.test(values[0]) ? values[0] : '';
}

function setCookie(name, value, age, sameSite) {
 return name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=' + sameSite + '; Max-Age=' + age;
}

export function normalizeOrganizationOrigin(value) {
 const url = new URL(value);
 if (url.origin !== value || url.username || url.password ||
  (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
  throw Error('Set BEAM_ORG_ORIGIN to an exact HTTPS origin or a local loopback origin');
 }
 return url.origin;
}

export function createOrgAuth({
 origin, clientId, clientSecret, fetcher = globalThis.fetch, now = Date.now,
}){
 origin = normalizeOrganizationOrigin(origin);
 if (!/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId ?? '') ||
  typeof clientSecret !== 'string' || !clientSecret.trim()) throw Error('Configure a Google OAuth web client and secret for organization sign-in');
 const redirectUri = origin + callback;
 const states = new Map(), sessions = new Map();
 let cachedKeys = null, keysExpiresAt = 0, nextKeyRefresh = 0;
 const request = (url, options = {}) => fetcher(url, {
  redirect:'error', cache:'no-store', signal: AbortSignal.timeout(10_000), ...options,
 });

 async function keyFor(id) {
  const time = now();
  if (!cachedKeys || time >= keysExpiresAt || (!cachedKeys.has(id) && time >= nextKeyRefresh)) {
   nextKeyRefresh = time + 30_000;
   const response = await request(googleKeys);
   if (!response.ok) throw Error('keys-unavailable');
   const { keys } = await response.json();
   if (!Array.isArray(keys) || keys.length > 32) throw Error('invalid-keys');
   cachedKeys = new Map(keys.filter(key => key.kty === 'RSA' && key.alg === 'RS256' &&
    key.use === 'sig' && typeof key.kid === 'string').map(key => [key.kid, createPublicKey({ key, format:'jwk' })]));
   keysExpiresAt = time + 300_000;
  }
  return cachedKeys.get(id);
 }

 async function verifyGoogleToken(token, expectedNonce) {
  if (typeof token !== 'string' || token.length > 24000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw Error('invalid-token');
  const [header, claims, signature] = token.split('.');
  const decoded = value => JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
  const { alg, kid } = decoded(header);
  if (alg !== 'RS256' || typeof kid !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(kid)) throw Error('invalid-header');
  const key = await keyFor(kid);
  if (!key || !verify('RSA-SHA256', Buffer.from(header + '.' + claims), key, Buffer.from(signature,'base64url'))) throw Error('invalid-signature');
  const payload = decoded(claims), seconds = Math.floor(now()/1000);
  if (![googleIssuer,'accounts.google.com'].includes(payload.iss) || payload.aud !== clientId ||
   (payload.azp !== undefined && payload.azp !== clientId) || payload.nonce !== expectedNonce ||
   !Number.isSafeInteger(payload.exp) || payload.exp <= seconds || !Number.isSafeInteger(payload.iat) ||
   payload.iat > seconds + 60 || payload.iat < seconds - 900 ||
   typeof payload.sub !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(payload.sub) || payload.email_verified !== true ||
   typeof payload.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) || payload.email.length > 254) throw Error('invalid-identity');
  return {id:payload.sub,email:payload.email.toLowerCase()};
 }

 function prune(store) {
  for (const [key, value] of store) if (value.expiresAt <= now()) store.delete(key);
 }

 function redirect(location, cookies = []) {
  const headers = new Headers({Location: location, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer'});
  for (const value of cookies) headers.append('Set-Cookie',value);
  return new Response(null,{status:303,headers});
 }

 function start(request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return new Response(null,{status:403});
  prune(states);
  if (states.size >= 1000) return new Response(null,{status:503,headers:{'Retry-After':'60'}});
  const previous = cookie(request,stateCookie);
  if (previous) states.delete(digest(previous));
  const browserKey = bytes(), state = bytes(), nonce = bytes(), verifier = bytes();
  states.set(digest(browserKey),{state,nonce,verifier,expiresAt:now()+tenMinutes});
  const url = new URL(googleIssuer + '/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
   client_id:clientId, redirect_uri:redirectUri, response_type:'code', scope:'openid email',
   state, nonce, code_challenge:digest(verifier), code_challenge_method:'S256', prompt:'select_account',
  });
  return redirect(url.href,[setCookie(stateCookie,browserKey,600,'Lax')]);
 }

 async function finish(request) {
  const url = new URL(request.url), browserKey = cookie(request,stateCookie), stateKey = digest(browserKey);
  const transaction = states.get(stateKey), clear = setCookie(stateCookie,'',0,'Lax');
  const failed = () => redirect(origin+'/?orgAuth=failed',[clear]);
  if (!transaction || transaction.expiresAt <= now() || url.searchParams.getAll('state').length !== 1 ||
   url.searchParams.get('state') !== transaction.state) return failed();
  states.delete(stateKey);
  if (url.searchParams.has('error')) return redirect(origin+'/?orgAuth=cancelled',[clear]);
  const code = url.searchParams.get('code');
  if (!code || code.length > 2048 || url.searchParams.getAll('code').length !== 1) return failed();
  try{
   const token = await requestToken(code,transaction.verifier);
   const user = await verifyGoogleToken(token,transaction.nonce);
   prune(sessions);
   if (sessions.size >= 10000) return failed();
   revoke(request);
   const session = bytes();
   sessions.set(digest(session),{user:Object.freeze(user),expiresAt:now()+sessionLifetime});
   return redirect(origin+'/?orgAuth=connected',[clear,setCookie(sessionCookie,session,sessionLifetime/1000,'Lax')]);
  }catch{return failed();}
 }

 async function requestToken(code,verifier) {
  const response = await request(googleToken,{method:'POST',body:new URLSearchParams({
   code, client_id:clientId, client_secret:clientSecret, redirect_uri:redirectUri,
   grant_type:'authorization_code', code_verifier:verifier,
  })});
  if (!response.ok) throw Error('token-exchange-failed');
  return (await response.json()).id_token;
 }

 function user(request) {
  const session = sessions.get(digest(cookie(request,sessionCookie)));
  return session && session.expiresAt > now() ? session.user : null;
 }

 function revoke(request) {
  sessions.delete(digest(cookie(request,sessionCookie)));
  return setCookie(sessionCookie,'',0,'Lax');
 }
 return Object.freeze({start,finish,user,revoke});
}
