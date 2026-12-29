import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { existsSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createScanAudio } from '../dist/platform/scan-audio.js';


const privateDir=process.env.BEAM_RELEASE_SCAN_CUES_DIR??process.env.BEAM_PRIVATE_SCAN_CUES_DIR;
const privateBuild=!!privateDir;
const cues=privateBuild?['accepted','excess','unknown']:['accepted','excess'];
const rawCue=cue=>readFileSync(privateBuild?join(privateDir,cue+'.pcm'):new URL('../src/assets/scan/'+cue+'.pcm',import.meta.url));
const lengthFor=cue=>rawCue(cue).length/4;
function renderedCue(outcome){
  const {audio,calls}=harness();audio.play(outcome);
  const buffer=calls.buffers[0];assert.ok(buffer);
  const pcm=Buffer.alloc(buffer.length*4);
  for(let frame=0;frame<buffer.length;frame++)for(let channel=0;channel<2;channel++)pcm.writeInt16LE(Math.round(buffer.getChannelData(channel)[frame]*32768),frame*4+channel*2);
  return pcm;
}

test('offline playback contains exact permitted inputs without a standalone cue module', () => {
  assert.equal(existsSync(new URL('../dist/platform/scan-cues.js',import.meta.url)),false);
  if(privateBuild){
    assert.deepEqual(cues,['accepted','excess','unknown']);
    const fingerprints=new Set();
    for(const cue of cues){
      const pcm=renderedCue(cue);
      assert.equal(createHash('sha256').update(pcm).digest('hex'),createHash('sha256').update(readFileSync(join(privateDir,cue+'.pcm'))).digest('hex'));
      fingerprints.add(createHash('sha256').update(pcm).digest('hex'));
      let peak=0,sum=0;for(let i=0;i<pcm.length;i+=2){const x=pcm.readInt16LE(i)/32768;peak=Math.max(peak,Math.abs(x));sum+=x*x;}
      assert.ok(peak<=10**(-1.99/20),'safe peak headroom');
      assert.ok(Math.sqrt(sum/(pcm.length/2))>=.08,'warehouse cue RMS floor');
      assert.equal(pcm.readInt32LE(0),0);assert.equal(pcm.readInt32LE(pcm.length-4),0);
    }
    assert.equal(fingerprints.size,3);
    return;
  }
  assert.deepEqual(cues,['accepted','excess']);
  for (const [cue, size, sha] of [
    ['accepted', 22272, '5fb094a723ed5704d765f3312fe3108af77b45a7dbf868436f4ad042a65eb011'],
    ['excess', 50880, 'eba859165042a6f01fbcb5a74e6517f3de88af9ee5059a25c587b963d4501bba'],
  ]) {
    const pcm = renderedCue(cue);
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
    constructor(){calls.context=this;}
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
      const node = { connect() {}, disconnect() {}, start(at) { node.startedAt=at; }, stop(at) { node.stoppedAt = at; } };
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
  if(privateBuild){
    assert.deepEqual(calls.nodes.map(n=>n.buffer.length),[lengthFor('accepted'),lengthFor('excess')]);
    assert.equal(calls.nodes[0].stoppedAt,calls.nodes[1].startedAt);
    audio.play('conflict');
    assert.equal(calls.nodes[1].stoppedAt,calls.nodes[2].startedAt);
    assert.equal(calls.nodes[2].buffer.length,lengthFor('unknown'));
    audio.play('accepted');assert.equal(calls.nodes.length,3);
    calls.context.currentTime=2;
    audio.play('accepted');assert.equal(calls.buffers.length,3);
    assert.equal(calls.nodes[3].buffer.length,lengthFor('accepted'));
    return;
  }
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
  assert.equal(calls.nodes[0].buffer.length, lengthFor('accepted'));
  assert.doesNotThrow(() => createScanAudio({}, () => { throw Error('unavailable'); }).play('accepted'));
});

test('recorded warning survives queued lower-priority scans while resuming audio',async()=>{
 if(!privateBuild)return;
 const {audio,calls,resume}=harness({suspended:true});
 audio.play('unknown');audio.play('accepted');audio.play('excess');
 resume();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.nodes.length,1);
 assert.equal(calls.nodes[0].buffer.length,lengthFor('unknown'));
});
