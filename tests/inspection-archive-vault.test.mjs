import {protectedArchives} from '../src/inspection-archive/frame.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Encrypter,identityToRecipient} from 'age-encryption';
import {formatInspectionFrame} from '../src/inspection-archive/frame.js';
import {createLocalArchiveExchange} from '../src/inspection-archive/local-exchange.js';
import {createArchivePasskeyVault} from '../src/inspection-archive/passkey-vault.js';

const origin='https://beam.example';
const okay=()=>true;
const authorizing={scope:'site-0001',generation:3,role:'reader',authorize:okay};
const utf8=new TextEncoder();
function client(type,challenge,host){
  return utf8.encode(JSON.stringify({type,challenge:Buffer.from(challenge).toString('base64url'),origin:host})).buffer;
}
// Browser boundary double only: it returns independent random PRF outputs
// per credential. The vault does real Web Crypto wrapping and validation.
function authenticator(){
  let prf=true,host=origin,uv=true;
  const keys=new Map();
  return {keys,verify:value=>{uv=value;},origin:value=>{host=value;},prf:value=>{prf=value;},
    create:async({publicKey})=>{
      const key=crypto.getRandomValues(new Uint8Array(32));
      const rawId=crypto.getRandomValues(new Uint8Array(32)).buffer;
      const attachment=publicKey.authenticatorSelection.authenticatorAttachment??'platform';
      keys.set(Buffer.from(rawId).toString('hex'),{key,attachment});
      return {type:'public-key',authenticatorAttachment:attachment,rawId,
        response:{clientDataJSON:client('webauthn.create',publicKey.challenge,host)},
        getClientExtensionResults:()=>({prf:{enabled:prf}})};
    },
    get:async({publicKey})=>{
      const rawId=publicKey.allowCredentials[0].id.buffer;
      const {key,attachment}=keys.get(Buffer.from(rawId).toString('hex'));
      const authenticatorData=new Uint8Array(37);
      authenticatorData.set(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(publicKey.rpId))));
      authenticatorData[32]=uv?5:1;
      return {type:'public-key',authenticatorAttachment:attachment,rawId,
        response:{clientDataJSON:client('webauthn.get',publicKey.challenge,host),authenticatorData:authenticatorData.buffer},
        getClientExtensionResults:()=>prf?{prf:{results:{first:key.slice().buffer}}}:{}};
    },
  };
}

test('routine and recovery wrap a different key behind separately prepared credentials',async()=>{
  const routine=authenticator(),recovery=authenticator();
  const a=createArchivePasskeyVault({origin,credentials:routine});
  const b=createArchivePasskeyVault({origin,credentials:recovery});
  const own=await a.provision(authorizing);
  const spare=await b.provision({...authorizing,role:'recovery'});
  assert.notEqual(own.credential,spare.credential);
  assert.notEqual(own.recipient,spare.recipient);
  assert.doesNotMatch(JSON.stringify(spare),/AGE-SECRET-KEY/);
  const reader=await a.unlock(own,{...authorizing,recipient:own.recipient});
  const recoveryReader=await b.unlock(structuredClone(spare),{...authorizing,role:'recovery',recipient:spare.recipient});
  assert.equal(await reader.withIdentity(identityToRecipient),own.recipient);
  assert.equal(await recoveryReader.withIdentity(identityToRecipient),spare.recipient);
  a.lock();b.lock();
  await assert.rejects(()=>reader.withIdentity(identityToRecipient),{code:'locked'});
});

test('wrong scope, tamper, missing PRF, wrong relying origin and missing user verification fail closed',async()=>{
  const hardware=authenticator(),vault=createArchivePasskeyVault({origin,credentials:hardware});
  const own=await vault.provision(authorizing);
  const options={...authorizing,recipient:own.recipient};
  await assert.rejects(()=>vault.unlock(own,{...options,scope:'wrong'}),{code:'locked'});
  const bad={...own,wrapped:own.wrapped.slice(0,-1)+(own.wrapped.endsWith('0')?'1':'0')};
  await assert.rejects(()=>vault.unlock(bad,options),{code:'locked'});
  hardware.prf(false);
  await assert.rejects(()=>vault.unlock(own,options),{code:'unsupported'});
  hardware.prf(true);hardware.origin('https://unrelated.example');
  await assert.rejects(()=>vault.unlock(own,options),{code:'unsupported'});
  hardware.origin(origin);hardware.verify(false);
  await assert.rejects(()=>vault.unlock(own,options),{code:'locked'});
});

test('lock during an in-flight read prevents the unlocked result from leaving the vault',async()=>{
  let active=true;
  const hardware=authenticator(),vault=createArchivePasskeyVault({origin,credentials:hardware});
  const own=await vault.provision(authorizing);
  const session=await vault.unlock(own,{...authorizing,recipient:own.recipient,authorize:()=>active});
  const returned=new Uint8Array([1,2,3]);
  await assert.rejects(()=>session.withIdentity(()=>{active=false;return returned;}),{code:'locked'});
  assert.deepEqual(returned,new Uint8Array(3));
});

if(protectedArchives)test('the exchange checks the hybrid envelope before reading the protected key or asking for verification',async t=>{
  const hardware=authenticator();
  const exchange=createLocalArchiveExchange({origin,credentials:hardware,canUse:okay});
  const setup={scope:exchange.newScope(),generation:1};
  const reader=await exchange.provision({...setup,role:'reader'});
  const recovery=await exchange.provision({...setup,role:'recovery'});
  const key=new Blob([reader.bytes]);
  const read=t.mock.method(key,'arrayBuffer'),verify=t.mock.method(hardware,'get');
  const activity=()=>({keyReads:read.mock.callCount(),prompts:verify.mock.callCount()});
  const frame=body=>new Blob([formatInspectionFrame(new Uint8Array(16).fill(1),body)]);
  const encrypt=async recipients=>{
    const writer=new Encrypter();
    for(const peer of recipients)writer.addRecipient(peer.recipient);
    return writer.encrypt(Uint8Array.of(1));
  };
  const one=await encrypt([reader]),both=await encrypt([reader,recovery]);
  for(const [body,code] of [[one,'unsupported'],[Uint8Array.of(1),'unsupported'],[both.slice(0,-2),'size']]){
    await assert.rejects(()=>exchange.open({file:frame(body),key}),{code});
    assert.deepEqual(activity(),{keyReads:0,prompts:0});
  }
  // A supported envelope must still require user verification.
  hardware.verify(false);
  await assert.rejects(()=>exchange.open({file:frame(both),key}),{code:'locked'});
  assert.deepEqual(activity(),{keyReads:1,prompts:1});
});
