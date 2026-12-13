import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { archiveCanonicalBytes } from '../src/inspection-archive/canonical-json.js';
import { archiveFormat, formatInspectionFrame,readInspectionFrame } from '../src/inspection-archive/frame.js';
import { compressInspectionBytes,decompressInspectionBytes } from '../src/inspection-archive/deflate.js';

test('inspect a bounded public prefix without reading the encrypted payload',async()=>{
  const id=Uint8Array.from({length:16},(_,i)=>i+1);
  const ciphertext=Uint8Array.of(101,102,103);
  const bytes=formatInspectionFrame(id,ciphertext);
  const checked=await readInspectionFrame(new Blob([bytes]));
  assert.equal(checked.format,archiveFormat);
  assert.deepEqual(checked.packageId,id);
  assert.deepEqual(new Uint8Array(await checked.ciphertext.arrayBuffer()),ciphertext);
  for(const [ix,byte,code] of [[0,0,'not-beam'],[9,2,'unsupported'],[11,2,'unsupported'],[28,127,'size']]){
    const modified=bytes.slice();modified[ix]=byte;
    await assert.rejects(readInspectionFrame(new Blob([modified])),{code});
  }
  await assert.rejects(readInspectionFrame(new Blob([bytes.subarray(0,-1)])),{code:'size'});
  await assert.rejects(readInspectionFrame(new Blob([bytes,Uint8Array.of(0)])),{code:'size'});
});

test('one hundred compatible DEFLATE cycles preserve exact bytes and SHA-256', async()=>{
  const before = archiveCanonicalBytes({id:'00002',events:['가','나','가']});
  const digest = value=>createHash('sha256').update(value).digest('hex');
  let current=before;
  for(let i=0;i<100;i++)current=await decompressInspectionBytes(await compressInspectionBytes(current));
  assert.deepEqual(current,before);
  assert.equal(digest(current),digest(before));
});

test('oversize expansion, truncation and an aborted reader cannot produce evidence',async()=>{
  const exaggerated=deflateSync(new Uint8Array(2 * 1024 * 1024));
  await assert.rejects(decompressInspectionBytes(exaggerated),/limit/);
  const small=await compressInspectionBytes(Uint8Array.of(21,22,23));
  await assert.rejects(decompressInspectionBytes(small.subarray(0,-1)));
  const controller=new AbortController();controller.abort();
  await assert.rejects(decompressInspectionBytes(small,{signal:controller.signal}),{name:'AbortError'});
});
