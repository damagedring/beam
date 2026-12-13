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
