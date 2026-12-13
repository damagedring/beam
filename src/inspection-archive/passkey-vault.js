import { generateHybridIdentity, identityToRecipient } from './age-library.js';
import { archiveCanonicalBytes } from './canonical-json.js';
import { isHybridRecipient } from './age-suite.js';

const utf8=new TextEncoder(), decode=new TextDecoder('utf-8',{fatal:true});
const domain=utf8.encode('Beam portable inspection key storage v1');
const kinds=['reader','recovery'];
const recordFields=['credential','domain','generation','iv','origin','recipient','role','salt','scope','version','wrapped'];
const unlockLimit=5*60*1000;
const maxCredentialBytes=1024;
const thinHex=(value,length)=>Number.isSafeInteger(length) && length>0 && typeof value==='string' && value.length===length*2 && /^[0-9a-f]+$/.test(value);
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const unhex=text=>Uint8Array.from(text.match(/.{2}/g),pair=>Number.parseInt(pair,16));
const random=length=>crypto.getRandomValues(new Uint8Array(length));

function fail(code='locked') {
  throw Object.assign(Error('Beam archive key '+code),{code});
}

async function authorized(check,signal) {
  signal?.throwIfAborted();
  if (typeof check!=='function'||await check()!==true) fail();
  signal?.throwIfAborted();
}

function validHost(origin) {
  const url=new URL(origin);
  if (url.origin!==origin || (url.protocol!=='https:' && !(url.protocol==='http:'&&url.hostname==='localhost'))) fail('unsupported');
  return url.hostname;
}

function validMetadata(value,origin) {
  return value && value.domain==='beam-archive-key' && value.version===1 && value.origin===origin &&
    kinds.includes(value.role) && typeof value.scope==='string' && value.scope.length>=1 && value.scope.length<=512 &&
    Number.isSafeInteger(value.generation) && value.generation>=1 &&
    isHybridRecipient(value.recipient) && thinHex(value.salt,32) && thinHex(value.iv,12) &&
    typeof value.credential==='string' && value.credential.length<=maxCredentialBytes*2 &&
    thinHex(value.credential,value.credential.length/2);
}

function credentialBytes(value) {
  if (!(value instanceof ArrayBuffer) || !value.byteLength || value.byteLength>maxCredentialBytes) fail('unsupported');
  return new Uint8Array(value);
}

function validClient(data,type,origin,challenge) {
  try {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength>4096) return false;
    const client=JSON.parse(decode.decode(data));
    return client.type===type && client.origin===origin && client.crossOrigin!==true &&
      client.challenge===btoa(String.fromCharCode(...challenge)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  } catch { return false; }
}

function checkCredential(credential,{type,origin,challenge,role}) {
  if (credential?.type!=='public-key' ||
      role==='recovery' && credential.authenticatorAttachment!=='cross-platform' ||
      !validClient(credential.response?.clientDataJSON,type,origin,challenge)) fail('unsupported');
  return hex(credentialBytes(credential.rawId));
}

async function passkeySecret({credentials,meta,rpId,signal}) {
  const challenge=random(32),salt=unhex(meta.salt);
  const credential=await credentials.get({signal,publicKey:{
    rpId,challenge,allowCredentials:[{type:'public-key',id:unhex(meta.credential)}],
    userVerification:'required',timeout:60_000,extensions:{prf:{eval:{first:salt}}},
  }});
  signal?.throwIfAborted();
  if(checkCredential(credential,{type:'webauthn.get',origin:meta.origin,challenge,role:meta.role})!==meta.credential)fail();
  const data=credential.response?.authenticatorData;
  if (!(data instanceof ArrayBuffer) || data.byteLength<37 || data.byteLength>2048) fail('unsupported');
  const bytes=new Uint8Array(data),rp=new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(rpId)));
  if ((bytes[32]&5)!==5 || !rp.every((value,index)=>value===bytes[index])) fail();
  const secret=credential.getClientExtensionResults?.().prf?.results?.first;
  if (!(secret instanceof ArrayBuffer) || secret.byteLength!==32) fail('unsupported');
  return new Uint8Array(secret);
}

async function protectionKey(options) {
  const secret=await passkeySecret(options);
  try {
    const material=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey']);
    return await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:unhex(options.meta.salt),info:domain},
      material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  } finally { secret.fill(0); }
}

function protection(meta) {
  return {name:'AES-GCM',iv:unhex(meta.iv),additionalData:archiveCanonicalBytes(meta),tagLength:128};
}

export function createArchivePasskeyVault({origin,credentials=globalThis.navigator?.credentials,now=Date.now}) {
  const rpId=validHost(origin);
  let epoch=0,active=null;
  function lock(){
    ++epoch;
    if(active){clearTimeout(active.timer);active.secret.fill(0);active=null;}
  }
  function current(expected){if(epoch!==expected)fail();}

  async function provision({scope,generation,role,authorize,signal}){
    if(!kinds.includes(role)||typeof scope!=='string'||!scope.length||scope.length>512||
       !Number.isSafeInteger(generation)||generation<1||!credentials?.create||!credentials?.get)fail('unsupported');
    lock();
    const slot=epoch;
    await authorized(authorize,signal);
    const challenge=random(32),salt=random(32),iv=random(12),credential=await credentials.create({signal,publicKey:{
      challenge,rp:{id:rpId,name:'Beam'},
      user:{id:random(32),name:'Beam '+role,displayName:role==='recovery'?'Beam independent recovery':'Beam inspection reader'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{userVerification:'required',...(role==='recovery'?{authenticatorAttachment:'cross-platform'}:{})},
      timeout:60_000,attestation:'none',extensions:{prf:{}},
    }});
    current(slot);
    const credentialId=checkCredential(credential,{type:'webauthn.create',origin,challenge,role});
    if(credential.getClientExtensionResults?.().prf?.enabled!==true)fail('unsupported');
    const identity=await generateHybridIdentity();
    const meta={domain:'beam-archive-key',version:1,origin,scope,generation,role,credential:credentialId,
      salt:hex(salt),iv:hex(iv),recipient:await identityToRecipient(identity)};
    if(!validMetadata(meta,origin))fail('invalid');
    await authorized(authorize,signal);
    current(slot);
    const key=await protectionKey({credentials,meta,rpId,signal});
    current(slot);
    const secret=utf8.encode(identity);
    try {
      const wrapped=new Uint8Array(await crypto.subtle.encrypt(protection(meta),key,secret));
      await authorized(authorize,signal);
      current(slot);
      return Object.freeze({...meta,wrapped:hex(wrapped)});
    } finally { secret.fill(0); }
  }

  async function unlock(file,{scope,generation,role,recipient,authorize,signal}){
    lock();
    const slot=epoch;
    if(!credentials?.get||!validMetadata(file,origin)||!thinHex(file.wrapped,93)||
       Object.keys(file).sort().join(',')!==recordFields.join(',')||
       file.scope!==scope||file.generation!==generation||file.role!==role||file.recipient!==recipient)fail();
    await authorized(authorize,signal);
    const {wrapped,...meta}=file;
    const key=await protectionKey({credentials,meta,rpId,signal});
    current(slot);
    let secret;
    try {
      try {secret=new Uint8Array(await crypto.subtle.decrypt(protection(meta),key,unhex(wrapped)));}
      catch { fail(); }
      if (await identityToRecipient(decode.decode(secret)).catch(()=>null)!==recipient) fail();
      await authorized(authorize,signal);
      current(slot);
      active={secret,until:now()+unlockLimit,timer:setTimeout(lock,unlockLimit)};
    } catch(error){secret?.fill(0);throw error;}

    const check=async()=>{
      current(slot);
      if(!active || now()>=active.until){lock();fail();}
      try {await authorized(authorize,signal);} catch(error){lock();throw error;}
      current(slot);
    };
    return Object.freeze({recipient,withIdentity:async use=>{
      await check();
      const output=await use(decode.decode(active.secret));
      try {await check();return output;}
      catch(error){if(output instanceof Uint8Array)output.fill(0);throw error;}
    }});
  }
  return Object.freeze({provision,unlock,lock});
}
