import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createScanAudio } from '../dist/platform/scan-audio.js';
import cues from '../dist/platform/scan-cues.js';

test('offline scan samples are the isolated Reel PCM', () => {
  for (const [cue, size, sha] of [
    ['accepted', 22272, '5fb094a723ed5704d765f3312fe3108af77b45a7dbf868436f4ad042a65eb011'],
    ['excess', 50880, 'eba859165042a6f01fbcb5a74e6517f3de88af9ee5059a25c587b963d4501bba'],
  ]) {
    const pcm = Buffer.from(cues[cue], 'base64');
    assert.equal(pcm.length, size);
    assert.equal(createHash('sha256').update(pcm).digest('hex'), sha);
  }
});

function harness({ suspended = false } = {}) {
  const calls = { nodes: [], buffers: [], resumed: 0 };
  const storage = new Map();
  let allowResume;
  class AudioContext {
    state = suspended ? 'suspended' : 'running';
    currentTime = 1;
    resume() {
      calls.resumed++;
      return new Promise(resolve => { allowResume = () => { this.state = 'running'; resolve(); }; });
    }
    createGain() {
      return { connect() {}, disconnect() {}, gain: {
        setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {},
      } };
    }
    createBuffer(_channels, length, rate) {
      const samples = [new Float32Array(length), new Float32Array(length)];
      const buffer = { length, rate, getChannelData: n => samples[n] };
      calls.buffers.push(buffer);
      return buffer;
    }
    createBufferSource() {
      const node = { connect() {}, disconnect() {}, start() {}, stop(at) { node.stoppedAt = at; } };
      calls.nodes.push(node);
      return node;
    }
    createOscillator() {
      const node = this.createBufferSource();
      node.frequency = {};
      return node;
    }
  }
  return { audio: createScanAudio({ AudioContext, atob }, () => ({
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
  })), calls, storage, resume: () => allowResume() };
}

test('rapid accepted replays reuse exact samples without masking a separate warning', () => {
  const { audio, calls } = harness();
  audio.play('accepted');
  audio.play('excess');
  audio.play('accepted');
  assert.equal(calls.buffers.length, 2);
  assert.deepEqual(calls.nodes.map(node => node.buffer.length), [5568, 12720, 5568]);
  assert.equal(calls.buffers[0].rate, 48000);
  assert.equal(calls.nodes[0].stoppedAt, 1.006);
  assert.equal(calls.nodes[1].stoppedAt, undefined);
  audio.play('conflict');
  assert.deepEqual(calls.nodes.slice(3).map(node => node.frequency.value), [480, 670]);
});

test('mute persists and prevents delayed playback if a browser was awaiting audio permission', async () => {
  const { audio, calls, storage, resume } = harness({ suspended: true });
  audio.unlock();
  audio.play('accepted');
  audio.play('excess');
  assert.equal(calls.resumed, 1);
  audio.setEnabled(false);
  assert.equal(storage.get('beam.scanSound'), 'off');
  resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.nodes.length, 0);
  audio.setEnabled(true);
  assert.equal(storage.get('beam.scanSound'), 'on');
  assert.equal(calls.nodes[0].buffer.length, 5568);
  assert.doesNotThrow(() => createScanAudio({}, () => { throw Error('unavailable'); }).play('accepted'));
});
