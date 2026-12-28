import cues from './scan-cues.js';

const cueRate = 48000;
const retriggerFade = .006;

export function createScanAudio(browser, getStorage) {
  let audio, pending, resuming, privatePlaying;
  const privateCues=typeof cues.unknown==='string';
  const priority={accepted:0,excess:1,unknown:2};
  const buffers = new Map();
  const playing = new Map();
  function enabled() {
    try { return getStorage().getItem('beam.scanSound') !== 'off'; } catch { return true; }
  }
  function setEnabled(value) {
    try { getStorage().setItem('beam.scanSound', value ? 'on' : 'off'); } catch {}
    if (value) play('accepted');
    else {
      pending = undefined;
      try { privatePlaying?.fade(); for (const cue of playing.values()) cue.fade(); } catch {}
    }
  }
  function audioContext() {
    const Audio = browser.AudioContext || browser.webkitAudioContext;
    if (Audio) audio ??= new Audio();
    return audio;
  }
  function bufferFor(outcome) {
    if (buffers.has(outcome)) return buffers.get(outcome);
    const pcm = browser.atob(cues[outcome]);
    const buffer = audio.createBuffer(2, pcm.length / 4, cueRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let frame = 0; frame < data.length; frame++) {
        const offset = frame * 4 + channel * 2;
        const value = pcm.charCodeAt(offset) | pcm.charCodeAt(offset + 1) << 8;
        data[frame] = (value << 16 >> 16) / 32768;
      }
    }
    buffers.set(outcome, buffer);
    return buffer;
  }
  function emitPrivate(outcome) {
    const now=audio.currentTime,current=privatePlaying;
    if(current&&current.endAt>now&&!current.stopping&&priority[outcome]<priority[current.outcome])return;
    // Sequence a replacement after the previous six-ms fade. One audible
    // voice at a time preserves headroom; normal scans never mask a warning.
    const start=current&&current.endAt>now?current.fade():now;
    const volume=audio.createGain();
    volume.gain.value=1;
    volume.connect(audio.destination);
    const source=audio.createBufferSource();
    source.buffer=bufferFor(outcome);
    source.connect(volume);
    const cue={outcome,endAt:start+source.buffer.length/cueRate,stopping:false,
      fade(){
        if(cue.stopping)return cue.endAt;
        cue.stopping=true;
        cue.endAt=Math.min(cue.endAt,audio.currentTime+retriggerFade);
        volume.gain.setTargetAtTime(0,audio.currentTime,.0015);
        source.stop(cue.endAt);
        return cue.endAt;
      },
    };
    privatePlaying=cue;
    source.onended=()=>{
      source.disconnect();volume.disconnect();
      if(privatePlaying===cue)privatePlaying=undefined;
    };
    source.start(start);
  }
  function emit(outcome) {
    if(privateCues){emitPrivate(outcome);return;}

    const at = audio.currentTime;
    playing.get(outcome)?.fade();
    const volume = audio.createGain();
    // Keep the original cue's envelopes and relative levels at a comfortable UI gain.
    volume.gain.value = outcome === 'unknown' ? 1 : .55;
    volume.connect(audio.destination);
    const nodes = [];
    let remaining = outcome === 'unknown' ? 2 : 1;
    const cue = {
      fade() {
        const end = audio.currentTime + retriggerFade;
        volume.gain.setTargetAtTime(0, audio.currentTime, .0015);
        for (const node of nodes) node.stop(end);
      },
    };
    playing.set(outcome, cue);
    function ended(node) {
      node.disconnect();
      if (--remaining) return;
      volume.disconnect();
      if (playing.get(outcome) === cue) playing.delete(outcome);
    }
    if (outcome !== 'unknown') {
      const source = audio.createBufferSource();
      source.buffer = bufferFor(outcome);
      source.connect(volume);
      nodes.push(source);
      source.onended = () => ended(source);
      source.start(at);
      return;
    }
    // The Reel has no unknown cue. Keep the existing distinct, upward warning.
    for (const [index, pitch] of [480, 670].entries()) {
      const start = at + index * .09;
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.frequency.value = pitch;
      gain.gain.setValueAtTime(.001, start);
      gain.gain.exponentialRampToValueAtTime(.085, start + .01);
      gain.gain.exponentialRampToValueAtTime(.001, start + .075);
      osc.connect(gain);
      gain.connect(volume);
      nodes.push(osc);
      osc.onended = () => { gain.disconnect(); ended(osc); };
      osc.start(start);
      osc.stop(start + .08);
    }
  }
  function resume() {
    resuming ??= audio.resume().then(() => {
      const outcome = pending;
      pending = undefined;
      if (outcome && enabled() && audio.state === 'running') emit(outcome);
    }).catch(() => { pending = undefined; }).finally(() => { resuming = undefined; });
  }
  function unlock() {
    if (!enabled()) return;
    try { if (audioContext() && audio.state !== 'running') resume(); }
    catch { /* A browser can deny audio without blocking scanning. */ }
  }
  function play(outcome) {
    if (!enabled()) return;
    try {
      if (!audioContext()) return;
      const cue = outcome === 'accepted' || outcome === 'excess' ? outcome : 'unknown';
      if (audio.state === 'running') { pending = undefined; emit(cue); }
      else { if(!privateCues||!pending||priority[cue]>=priority[pending])pending=cue; resume(); }
    } catch { /* Audio is optional after scan recording. */ }
  }
  return { enabled, setEnabled, play, unlock };
}
