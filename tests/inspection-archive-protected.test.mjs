import assert from 'node:assert/strict';
import {test} from 'node:test';
import {formatInspectionFrame,readInspectionFrame} from '../src/inspection-archive/frame.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {compressInspectionBytes,decompressInspectionBytes} from '../src/inspection-archive/deflate.js';

const allow = () => true;
const record = {workId:'00017',scope:'합성 박스',revision:'r2',parents:['r1'],events:['A','B','A']};
const validateProjection = value => !!value && typeof value.workId==='string' &&
  Object.keys(value).sort().join(',')==='events,parents,revision,scope,workId';
function harness(patch={}) {
  // Transport-only double. The actual age interop is a separate qualification;
  // this double is not encryption and is never shipped by the default build.
  const suite = {id:1,seal:async bytes=>bytes.slice(),
    open:async blob=>new Uint8Array(await blob.arrayBuffer()),...patch};
  return createInspectionFileCodec({suite,validateProjection});
}

test('encrypted archive sealing cannot publish a file without ciphertext',async()=>{
  for (const result of [undefined,null,new Uint8Array()]) {
    const codec=harness({seal:async()=>result});
    await assert.rejects(()=>codec.seal(record,{scope:'fixture-scope',authorize:allow}),{code:'invalid'});
  }
});

test('repackaging keeps canonical evidence and identity but changes opaque package identity',async()=>{
  const codec=harness();
  const a=await codec.seal(record,{scope:'fixture-scope',authorize:allow});
  const b=await codec.seal(record,{scope:'fixture-scope',authorize:allow});
  assert.match(a.filename,/^inspection-[0-9a-f]{32}\.beam$/);
  assert.notEqual(a.filename,b.filename);
  assert.notDeepEqual(a.file,b.file);
  const viewA=await codec.open(new Blob([a.file]),{scope:'fixture-scope',authorize:allow});
  const viewB=await codec.open(new Blob([b.file]),{scope:'fixture-scope',authorize:allow});
  assert.deepEqual(viewA.record,record);
  assert.deepEqual(viewA,viewB);
  await assert.rejects(()=>codec.open(new Blob([a.file]),{scope:'other-scope',authorize:allow}),{code:'invalid'});
  const updated=await codec.seal(record,{scope:'fixture-scope',generation:2,authorize:allow});
  const opened=await codec.open(new Blob([updated.file]),{scope:'fixture-scope',generation:2,authorize:allow});
  assert.deepEqual(opened,viewA);
  await assert.rejects(()=>codec.open(new Blob([updated.file]),{scope:'fixture-scope',generation:1,authorize:allow}),{code:'invalid'});
  const distinct=await codec.seal({...record,events:['A','A','B']},{scope:'fixture-scope',authorize:allow});
  assert.notEqual((await codec.open(new Blob([distinct.file]),{scope:'fixture-scope',authorize:allow})).contentHash,viewA.contentHash);
});

test('binds public metadata to the authenticated manifest and rejects a different canonical record',async()=>{
  const codec=harness();
  const {file}=await codec.seal(record,{scope:'fixture-scope',authorize:allow});
  const original=file.slice();
  const mismatch=file.slice();
  mismatch[12]^=1;
  await assert.rejects(()=>codec.open(new Blob([mismatch]),{scope:'fixture-scope',authorize:allow}),{code:'invalid'});
  const frame=await readInspectionFrame(new Blob([file]));
  const clear=await decompressInspectionBytes(new Uint8Array(await frame.ciphertext.arrayBuffer()));
  const product=new TextEncoder().encode('00017');
  const index=clear.findIndex((_value,i)=>product.every((byte,j)=>clear[i+j]===byte));
  assert.ok(index>0);
  clear[index+4]=56;
  const altered=formatInspectionFrame(frame.packageId,await compressInspectionBytes(clear));
  await assert.rejects(()=>codec.open(new Blob([altered]),{scope:'fixture-scope',authorize:allow}),{code:'invalid'});
  assert.deepEqual(file,original);
});

test('rejects a stale authority or cancellation without releasing a result',async()=>{
  const codec=harness();
  let approvals=0;
  await assert.rejects(()=>codec.seal(record,{scope:'fixture-scope',authorize:()=>++approvals===1}),{code:'locked'});
  const {file}=await codec.seal(record,{scope:'fixture-scope',authorize:allow});
  approvals=0;
  await assert.rejects(()=>codec.open(new Blob([file]),{scope:'fixture-scope',authorize:()=>++approvals===1}),{code:'locked'});
  const cancel=new AbortController();
  const coder=harness({seal:async bytes=>{ cancel.abort(); return bytes.slice(); }});
  await assert.rejects(()=>coder.seal(record,{scope:'fixture-scope',authorize:allow,signal:cancel.signal}),{name:'AbortError'});
  await assert.rejects(()=>codec.seal({...record,contact:'no export'},{scope:'fixture-scope',authorize:allow}),{code:'invalid'});
});

test('only one operation is in flight and foreign files stop before unlock',async()=>{
  let enter,release,openings=0;
  const started=new Promise(resolve=>{enter=resolve;});
  const block=new Promise(resolve=>{release=resolve;});
  const codec=harness({seal:async bytes=>{enter(); await block; return bytes.slice();}});
  const pending=codec.seal(record,{scope:'fixture-scope',authorize:allow});
  await started;
  await assert.rejects(()=>codec.seal(record,{scope:'fixture-scope',authorize:allow}),{code:'busy'});
  release();
  await pending;
  await assert.rejects(()=>codec.open(new Blob(['foreign']),{scope:'fixture-scope',authorize:()=>{openings++;return true;}}),{code:'not-beam'});
  assert.equal(openings,0);
});

test('plain and encrypted representations retain canonical evidence but not package identity',async()=>{
  const plain=createInspectionFileCodec({validateProjection});
  const off=await plain.seal(record,{mode:'plain',authorize:allow});
  const on=await harness().seal(record,{scope:'fixture-scope',authorize:allow});
  const a=await plain.open(new Blob([off.file]),{mode:'plain',authorize:allow,representation:true});
  const b=await harness().open(new Blob([on.file]),{scope:'fixture-scope',authorize:allow,representation:true});
  assert.deepEqual(a.record,record);
  assert.deepEqual(a.record,b.record);
  assert.equal(a.contentHash,b.contentHash);
  assert.notEqual(a.representation.packageId,b.representation.packageId);
  assert.notEqual(a.representation.fileHash,b.representation.fileHash);
  assert.equal(a.representation.mode,'plain');
  assert.equal(b.representation.mode,'encrypted');
  assert.equal(a.representation.fileHash,off.fileHash);
  assert.equal(b.representation.fileHash,on.fileHash);
  await assert.rejects(()=>plain.seal(record,{mode:'encrypted',authorize:allow}),{code:'unsupported'});
});

test('plain mode rejects wrong and contradictory format, late denial and cancellation without invoking a suite',async()=>{
  const plain=createInspectionFileCodec({validateProjection});
  const encrypted=harness({open:async()=>{assert.fail('unexpected suite open');}});
  const {file}=await plain.seal(record,{authorize:allow});
  const original=file.slice();
  const framed=await readInspectionFrame(new Blob([file]));
  assert.equal(framed.mode,'plain');
  assert.equal(framed.format.suite,0);
  assert.equal(framed.ciphertext,undefined);
  await assert.rejects(()=>encrypted.open(new Blob([file]),{scope:'fixture-scope',authorize:allow}),{code:'unsupported'});
  for(const altered of [file.slice(0,-1),Uint8Array.from(file,(byte,i)=>i===11?1:byte)]){
    await assert.rejects(()=>plain.open(new Blob([altered]),{authorize:allow}));
  }
  const clear=await decompressInspectionBytes(new Uint8Array(await framed.body.arrayBuffer()));
  const manifestSize=new DataView(clear.buffer,clear.byteOffset,4).getUint32(0);
  const manifestBytes=clear.subarray(4,4+manifestSize);
  const manifest=JSON.parse(new TextDecoder().decode(manifestBytes));
  assert.equal(manifest.scope,null);
  assert.equal(manifest.generation,null);
  const badScope=new TextEncoder().encode(JSON.stringify({...manifest,scope:'bad!'}));
  assert.equal(badScope.length,manifestBytes.length+2);
  const bad=new Uint8Array(clear.length+2);
  new DataView(bad.buffer).setUint32(0,badScope.length);
  bad.set(badScope,4);
  bad.set(clear.subarray(4+manifestSize),4+badScope.length);
  const invalid=await compressInspectionBytes(bad);
  await assert.rejects(()=>plain.open(new Blob([formatInspectionFrame(framed.packageId,invalid,{mode:'plain'})]),{authorize:allow}),{code:'invalid'});
  let checks=0;
  await assert.rejects(()=>plain.seal(record,{authorize:()=>++checks===1}),{code:'locked'});
  checks=0;
  await assert.rejects(()=>plain.open(new Blob([file]),{authorize:()=>++checks===1}),{code:'locked'});
  const cancel=new AbortController();
  await assert.rejects(()=>plain.seal(record,{signal:cancel.signal,authorize:()=>{cancel.abort();return true;}}),{name:'AbortError'});
  assert.deepEqual(file,original);
});

test('conversion records the opposite-mode source without changing evidence or source bytes',async()=>{
  const plain=createInspectionFileCodec({validateProjection});
  const encrypted=harness();
  const old=await plain.seal(record,{authorize:allow});
  const original=old.file.slice();
  const first=await plain.open(new Blob([old.file]),{authorize:allow,representation:true});
  const options={scope:'fixture-scope',authorize:allow};
  const converted=await encrypted.seal(first.record,{...options,sourceRepresentation:first.representation});
  const result=await encrypted.open(new Blob([converted.file]),{...options,representation:true});
  assert.deepEqual(result.representation.source,first.representation);
  assert.equal(result.contentHash,first.contentHash);
  const {mode,packageId,fileHash}=result.representation;
  const back=await plain.seal(result.record,{authorize:allow,sourceRepresentation:{mode,packageId,fileHash}});
  const restored=await plain.open(new Blob([back.file]),{authorize:allow,representation:true});
  assert.deepEqual(restored.representation.source,{mode,packageId,fileHash});
  assert.equal(restored.contentHash,result.contentHash);
  assert.equal(new Set([old.packageId,converted.packageId,back.packageId]).size,3);
  await assert.rejects(()=>encrypted.seal(record,{...options,sourceRepresentation:{mode,packageId,fileHash}}),{code:'invalid'});
  await assert.rejects(()=>encrypted.seal(record,{...options,sourceRepresentation:{...first.representation,fileHash:'short'}}),{code:'invalid'});
  assert.deepEqual(old.file,original);
});
