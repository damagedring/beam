import { expect } from '@playwright/test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const privateDir=process.env.BEAM_RELEASE_SCAN_CUES_DIR??process.env.BEAM_PRIVATE_SCAN_CUES_DIR;
const privateBuild=Boolean(privateDir);
const shape=cue=>[48000,readFileSync(privateBuild?join(privateDir,cue+'.pcm'):new URL('../../src/assets/scan/'+cue+'.pcm',import.meta.url)).length/4,2];
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

async function installAudioProbe(page, mode) {
  await page.evaluate(mode => {
    const probe = window.beamAudioProbe = { requests: 0, attempts: 0 };
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      get() {
        probe.requests++;
        return mode === 'unavailable' ? undefined : class {
          constructor() {
            probe.attempts++;
            throw new Error('Test AudioContext initialization failure');
          }
        };
      },
    });
    window.webkitAudioContext = undefined;
  }, mode);
}

test('UX-14 Returns records each scan and plays its offline cue with native Web Audio', async ({ beam: page }) => {
  const requests = [];
  page.on('request', request => {
    if (['fetch', 'xhr', 'media'].includes(request.resourceType())) requests.push(request.url());
  });
  await page.evaluate(() => {
    window.beamAudioCues = [];
    const observe = (owner, shape) => {
      const start = owner.prototype.start;
      owner.prototype.start = function (...args) {
        const started = start.apply(this, args);
        window.beamAudioCues.push(shape(this));
        return started;
      };
    };
    observe(AudioBufferSourceNode, node => [node.buffer.sampleRate, node.buffer.length, node.buffer.numberOfChannels]);
    observe(OscillatorNode, node => node.frequency.value);
  });
  await returnsInspection(page, { singleOrder: true });
  const scan = page.locator('#barcode');
  await scan.click();
  const activity = page.locator('#scanActivitySection [data-cell-state]');
  const barcode = '0012345678901', accepted = shape('accepted'), excess = shape('excess');
  const entries = [
    [barcode, 'accepted', [accepted]],
    [barcode, 'accepted', [accepted]],
    [barcode, 'accepted', [accepted]],
    [barcode, 'excess', [excess]],
    ['not-in-reference', 'unknown', privateBuild?[shape('unknown')]:[480,670]],
  ];
  const counts = new Map(), expectedCues = [];
  for (const [index, [input, outcome, cues]] of entries.entries()) {
    await enterScan(scan, input);
    await expect(activity).toHaveCount(index + 1);
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
    // Exceptions can be pinned above later rows; verify counts rather than screen order.
    for (const [state, count] of counts) {
      await expect(page.locator(`#scanActivitySection [data-cell-state=${state}]`)).toHaveCount(count);
    }
    expectedCues.push(...cues);
    await expect.poll(() => page.evaluate(() => window.beamAudioCues)).toEqual(expectedCues);
  }
  await page.evaluate(() => localStorage.setItem('beam.scanSound', 'off'));
  await enterScan(scan, 'different-unrecognized');
  await expect(activity).toHaveCount(entries.length + 1);
  await expect(page.locator('#scanActivitySection [data-cell-state=unknown]')).toHaveCount(2);
  expect(await page.evaluate(() => window.beamAudioCues)).toEqual(expectedCues);
  expect(requests).toEqual([]);
});

for (const mode of ['unavailable', 'throws']) {
  test(`UX-14 Returns still records a scan when AudioContext ${mode === 'throws' ? 'throws' : 'is unavailable'}`, async ({ beam: page }) => {
    await installAudioProbe(page, mode);
    await returnsInspection(page, { singleOrder: true });
    await enterScan(page.locator('#barcode'), '0012345678901');
    const activity = page.locator('#scanActivitySection [data-cell-state]');
    await expect(activity).toHaveCount(1);
    await expect(activity).toHaveAttribute('data-cell-state', 'accepted');
    await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
    expect(await page.evaluate(() => window.beamAudioProbe)).toEqual({ requests: 1, attempts: mode === 'throws' ? 1 : 0 });
  });
}

test('recorded rapid mixed outcomes render with protected peak and nonoverlapping warning priority',async({beam:page})=>{
 test.skip(!privateBuild,'three-cue release or owner-private audio build only');
 const result=await page.evaluate(async()=>{
  const revision=document.querySelector('script[src*="app.js"]').src.split('?')[1];
  const {createScanAudio}=await import('./platform/scan-audio.js?'+revision);
  const offline=new OfflineAudioContext(2,48000,48000);
  let clock=0;
  class SimulatedAudio {
   get currentTime(){return clock;}
   get state(){return 'running';}
   createGain(){return offline.createGain();}
   createBuffer(...args){return offline.createBuffer(...args);}
   createBufferSource(){return offline.createBufferSource();}
   get destination(){return offline.destination;}
  }
  const audio=createScanAudio({AudioContext:SimulatedAudio,atob:window.atob.bind(window)},()=>({getItem:()=>null}));
  audio.play('accepted');
  clock=.02;audio.play('accepted');
  clock=.04;audio.play('excess');
  clock=.041;audio.play('accepted');
  clock=.06;audio.play('conflict');
  clock=.061;audio.play('accepted');
  const rendered=await offline.startRendering();
  let peak=0;
  for(let i=0;i<2;i++)for(const x of rendered.getChannelData(i))peak=Math.max(peak,Math.abs(x));
  return {peak};
 });
 expect(result.peak).toBeGreaterThan(.1);
 expect(result.peak).toBeLessThanOrEqual(.795);
});
