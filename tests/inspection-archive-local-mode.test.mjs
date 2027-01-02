import {protectedArchives} from '../src/inspection-archive/frame.js';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {identityToRecipient} from 'age-encryption';
import {bech32} from '@scure/base';
import {createHybridAgeSuite} from '../src/inspection-archive/age-suite.js';
import {archiveRecipientFingerprint} from '../src/inspection-archive/audience.js';
import {readInspectionFrame} from '../src/inspection-archive/frame.js';
import {createLocalArchiveExchange} from '../src/inspection-archive/local-exchange.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {validatePortableIntake} from '../src/features/returns/intake-portable.js';

const scope='2d9c8e79-8952-4dbf-945d-c80ef6e882b3';
const at='2026-04-20T02:30:00.000Z',runId='mode-exchange-fixture';
const record={workflow:'b2c-intake',receipt:'00082',workId:runId,runId,revisionId:runId+':1',completedAt:at,
 items:[['00001','SYN','가상 상품','Synthetic',1,1]],events:[[JSON.stringify([runId,1]),1,'00001',at,null,null,null]]};
const selected=(isCurrent=async()=>true)=>({status:'ready',record,isCurrent});
const stillSelected=()=>true;
const base={prepare:async()=>selected(),stillSelected};
const origin='https://beam.test';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const publicIdentity=role=>bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',
 createHash('sha256').update('Beam public wire conformance v1 / '+role).digest()).toUpperCase();
const asBlob=file=>new Blob([file]);

test('plain opens without the key object; On failure never falls back or reads source',async()=>{
 let keyTouches=0,prepares=0;
 const noKey=new Blob(['must not be read']);
 Object.defineProperty(noKey,'arrayBuffer',{value:()=>{keyTouches++;throw Error('Key read');}});
 const service=createLocalArchiveExchange({origin,canUse:()=>true,credentials:{
  get(){keyTouches++;throw Error('Unexpected key prompt');},
 }});
 await assert.rejects(()=>service.save({...base,mode:'encrypted',prepare:async()=>{prepares++;return selected();}}),{code:'locked'});
 assert.equal(prepares,0);
 const result=await service.save({...base,mode:'plain'});
 assert.equal((await readInspectionFrame(asBlob(result.file))).mode,'plain');
 const opened=await service.open({file:asBlob(result.file),key:noKey,representation:true});
 assert.deepEqual(opened.record,record);
 assert.equal(opened.role,null);
 assert.equal(opened.representation.mode,'plain');
 assert.equal(opened.representation.fileHash,hash(result.file));
 assert.equal(keyTouches,0);
});

test('late privacy choice, source and authority checks deny plain byte release',async()=>{
 let use=true,choice=1,checks=0;
 const service=createLocalArchiveExchange({origin,canUse:()=>use});
 const changeDuringFinalCheck=async()=>{
  if(++checks===2)choice=3; // Off → On → Off changes the choice revision.
  return true;
 };
 await assert.rejects(()=>service.save({...base,mode:'plain',isModeCurrent:()=>choice===1,
  prepare:async()=>selected(changeDuringFinalCheck)}),{code:'locked'});
 assert.equal(checks,2);
 checks=0;
 await assert.rejects(()=>service.save({...base,mode:'plain',prepare:async()=>selected(async()=>++checks===1)}),{code:'locked'});
 assert.equal(checks,2);
 await assert.rejects(()=>service.save({...base,mode:'plain',prepare:async()=>{use=false;return selected();}}),{code:'locked'});
});

if(protectedArchives)test('explicit plain-to-encrypted copy binds exact opened bytes, not a supplied object',async()=>{
 const service=createLocalArchiveExchange({origin,canUse:()=>true});
 const output=await service.save({...base,mode:'plain'});
 const original=asBlob(output.file),before=hash(output.file);
 const opened=await service.open({file:original,representation:true});
 await assert.rejects(()=>service.convert({mode:'encrypted',source:opened.representation,isCurrent:()=>true}),{code:'locked'});
 const reader=publicIdentity('reader'),recovery=publicIdentity('recovery');
 const [a,b]=await Promise.all([identityToRecipient(reader),identityToRecipient(recovery)]);
 const [first,second]=await Promise.all([
  archiveRecipientFingerprint(a,{scope,role:'reader',generation:1}),
  archiveRecipientFingerprint(b,{scope,role:'recovery',generation:1}),
 ]);
 await service.enroll({scope,generation:1,reader:a,recovery:b,fingerprints:{reader:first,recovery:second}});
 await assert.rejects(()=>service.convert({mode:'encrypted',source:{...opened.representation},isCurrent:()=>true}),{code:'invalid'});
 assert.throws(()=>{opened.record.items[0][4]=999;},TypeError);
 await assert.rejects(()=>service.convert({mode:'encrypted',source:opened.representation,isCurrent:()=>false}),{code:'locked'});
 const copy=await service.convert({mode:'encrypted',source:opened.representation,isCurrent:()=>true});
 assert.notEqual(copy.packageId,output.packageId);
 assert.notEqual(copy.fileHash,before);
 const codec=createInspectionFileCodec({validateProjection:validatePortableIntake,
  suite:createHybridAgeSuite({recipient:a,withIdentity:use=>use(reader)})});
 const recovered=await codec.open(asBlob(copy.file),{scope,generation:1,authorize:()=>true,representation:true});
 assert.deepEqual(recovered.record,record);
 assert.deepEqual(recovered.representation.source,opened.representation);
 assert.equal(hash(new Uint8Array(await original.arrayBuffer())),before);
 service.lock();
 await assert.rejects(()=>service.convert({mode:'encrypted',source:opened.representation,isCurrent:()=>true}),{code:'invalid'});
});
