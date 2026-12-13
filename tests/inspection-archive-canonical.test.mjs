import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveCanonicalBytes, readArchiveCanonical } from '../src/inspection-archive/canonical-json.js';

const utf8 = new TextEncoder();

test('portable inspection canonical data preserves leading zeroes, Unicode and distinct scan order',()=>{
  const first={scope:'00017',events:[['00001',1],['상품-2',2],['00001',3]],omissions:[]};
  const reordered={omissions:[],events:first.events,scope:first.scope};
  assert.deepEqual(archiveCanonicalBytes(first),archiveCanonicalBytes(reordered));
  assert.deepEqual(readArchiveCanonical(archiveCanonicalBytes(first)),first);
  assert.notDeepEqual(archiveCanonicalBytes({...first,events:[first.events[0],first.events[2],first.events[1]]}),archiveCanonicalBytes(first));
  assert.notDeepEqual(archiveCanonicalBytes('가'),archiveCanonicalBytes('가'));
});

test('ambiguous or hostile JSON is refused before it becomes archive evidence',()=>{
  for(const input of [
    '{"a":1,"a":2}','{"b":1,"a":2}','{ "a":1}','{"a":-0}','{"a":1.0}','{"a":9007199254740992}',
    '{"__proto__":{"x":1}}','"\\ud800"','"\\uac00"','['.repeat(40)+'null'+']'.repeat(40),
    JSON.stringify('x'.repeat(2049)),
  ]) assert.throws(()=>readArchiveCanonical(utf8.encode(input)),input.slice(0,36));
  assert.throws(()=>readArchiveCanonical(Uint8Array.of(34, 192, 175, 34)));
  assert.throws(()=>readArchiveCanonical(new Uint8Array(33 * 1024 * 1024)),/byte length/);
  assert.throws(()=>archiveCanonicalBytes([,1]),/Sparse/);
});
