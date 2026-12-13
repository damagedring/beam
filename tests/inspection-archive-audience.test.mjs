import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateHybridIdentity,identityToRecipient} from 'age-encryption';
import {archiveRecipientFingerprint,createArchiveAudienceAuthority} from '../src/inspection-archive/audience.js';

async function input() {
  let time=1_000;
  let state={mode:'local',scope:'site-00001',actor:'local-owner',generation:7,validUntil:5_000,
    canExport:true,canRead:true,revoked:new Set()};
  const [reader,recovery]=await Promise.all([generateHybridIdentity(),generateHybridIdentity()]).then(keys=>Promise.all(keys.map(identityToRecipient)));
  const offer={kind:'beam-archive-recipient-offer',version:1,scope:state.scope,generation:state.generation,
    validUntil:4_000,reader,recovery};
  const fingerprint=(key,role)=>archiveRecipientFingerprint(key,{scope:offer.scope,role,generation:offer.generation});
  const fingerprints={reader:await fingerprint(reader,'reader'),recovery:await fingerprint(recovery,'recovery')};
  const authority=createArchiveAudienceAuthority({current:()=>state,now:()=>time});
  return {authority,offer,fingerprints,set:patch=>{state={...state,...patch};},time:value=>{time=value;}};
}

test('independent confirmation and current local scope, purpose generation and role are required',async()=>{
  const {authority,offer,fingerprints,set}=await input();
  await assert.rejects(()=>authority.enroll({...offer,fingerprints}),{code:'locked'});
  await assert.rejects(()=>authority.enroll({...offer,scope:'other-shop'},fingerprints),{code:'locked'});
  await assert.rejects(()=>authority.enroll({...offer,generation:6},fingerprints),{code:'locked'});
  await assert.rejects(()=>authority.enroll({...offer,reader:offer.recovery,recovery:offer.reader},fingerprints),{code:'locked'});
  set({canExport:false});
  await assert.rejects(()=>authority.enroll(offer,fingerprints),{code:'locked'});
  set({mode:'organization',canExport:true});
  await assert.rejects(()=>authority.enroll(offer,fingerprints),{code:'locked'});
  set({mode:'local'});
  await authority.enroll(offer,fingerprints);
  const lease=authority.exportLease(()=>true);
  assert.deepEqual(await lease.readAudience(),{reader:offer.reader,recovery:offer.recovery});
});

test('observed expiry, revocation, account switch and lock prevent existing exports',async()=>{
  const {authority,offer,fingerprints,set,time}=await input();
  await authority.enroll(offer,fingerprints);
  const lease=authority.exportLease(()=>true);
  assert.ok(await lease.authorize());
  set({revoked:new Set([fingerprints.recovery])});
  await assert.rejects(()=>lease.readAudience(),{code:'locked'});
  set({revoked:new Set(),actor:'different-active-user'});
  assert.equal(await lease.authorize(),false);
  set({actor:'local-owner'});
  time(4_000);
  assert.equal(await lease.authorize(),false);
  time(2_000);
  authority.lock();
  assert.equal(await lease.authorize(),false);
});

test('wait at the selected revision boundary does not authorize a changed scope or reset epoch',async()=>{
  const {authority,offer,fingerprints,set}=await input();
  await authority.enroll(offer,fingerprints);
  const lease=authority.exportLease(async()=>{set({generation:8});return true;});
  assert.equal(await lease.authorize(),false);
  set({generation:7});
  const another=authority.exportLease(async()=>{authority.lock();return true;});
  assert.equal(await another.authorize(),false);
});
