import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { trustedReleaseRun, unpackReleaseCueParts, verifyReleaseCue } from '../tools/scan-release-input.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
const bytes = Buffer.from('synthetic-release-test-input');
const manifest = [['accepted',bytes.length,digest(bytes)]];
const payload = gzipSync(bytes).toString('base64');

test('only main push or explicit main dispatch can prepare official audio', () => {
  const main = { GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'damagedring/beam',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push' };
  assert.equal(trustedReleaseRun(main),true);
  assert.equal(trustedReleaseRun({...main,GITHUB_EVENT_NAME:'workflow_dispatch'}),true);
  for(const env of [{...main,GITHUB_REF:'refs/heads/candidate'},{...main,GITHUB_EVENT_NAME:'pull_request'},
    {...main,GITHUB_REPOSITORY:'someone/fork'}, {...main,GITHUB_ACTIONS:'false'}])
    assert.equal(trustedReleaseRun(env),false);
});
test('exact release input decoding rejects missing, malformed, oversized and wrong bytes', () => {
  assert.deepEqual(unpackReleaseCueParts([payload],manifest,1).get('accepted'),bytes);
  for(const input of [[],[''],['!!!'],[payload,'a'],['a'.repeat(46001)],
    [gzipSync(Buffer.concat([bytes,bytes])).toString('base64')], [gzipSync(Buffer.alloc(bytes.length)).toString('base64')]]) {
    assert.throws(()=>unpackReleaseCueParts(input,manifest,1));
  }
  assert.throws(()=>verifyReleaseCue('missing',bytes,manifest));
  assert.throws(()=>verifyReleaseCue('accepted',Buffer.alloc(bytes.length),manifest));
});
