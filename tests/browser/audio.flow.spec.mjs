import { expect } from '@playwright/test';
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
  const barcode = '0012345678901', accepted = [48000, 5568, 2], excess = [48000, 12720, 2];
  const entries = [
    [barcode, 'accepted', [accepted]],
    [barcode, 'accepted', [accepted]],
    [barcode, 'accepted', [accepted]],
    [barcode, 'excess', [excess]],
    ['not-in-reference', 'unknown', [480, 670]],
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
