import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';
import { codes, returnWorkload } from '../fixtures/scan-workload.mjs';

const scans = 3_000;
const phases = 6;

// Runs the built form and real 450 ms autosave/IndexedDB pipeline, not a
// single tight loop. A bounded task budget covers application plus serialization.
test('Returns longevity preserves 3,000 scans and autosave without long stalls', async ({ beam: page }, info) => {
  // Runner allowance only; the 250ms per-task and 12% blocking gates are unchanged.
  test.setTimeout(360_000);
  await page.locator('#backup').setInputFiles(returnWorkload({ unitsPerProduct: 1_100, orders: 1_500 }));
  await expect(page.locator('#barcode')).toBeEnabled({ timeout: 60_000 });

  // Audio latency is a separate fixture. Remove the underlying synth load
  // while measuring application work and autosave on a headless runner.
  await page.evaluate(() => localStorage.setItem('beam.scanSound', 'off'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 });
  await page.evaluate(() => {
    const measure = { longTasks: [], writes: [], frames: [] };
    let frame;
    const countFrame = at => {
      measure.frames.push(at);
      frame = requestAnimationFrame(countFrame);
    };
    frame = requestAnimationFrame(countFrame);
    // Observe checkpoint attempts without parsing or copying their payloads.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...options) {
      const request = put.call(this, value, ...options);
      if (this.transaction.db.name === 'beam-work-recovery' && value?.key === 'v2:returns') {
        const characters = value.text.length, afterInput = window.longevityAccepted || 0;
        this.transaction.addEventListener('complete', () => {
          measure.writes.push({ at: performance.now(), characters, afterInput });
        }, { once: true });
      }
      return request;
    };
    const observer = new PerformanceObserver(list => {
      for (const e of list.getEntries()) measure.longTasks.push({ at: e.startTime, ms: e.duration });
    });
    observer.observe({ type: 'longtask' });
    window.longevityWrites = measure.writes;
    window.finishLongevity = () => {
      for (const e of observer.takeRecords()) measure.longTasks.push({ at: e.startTime, ms: e.duration });
      observer.disconnect();
      cancelAnimationFrame(frame);
      return measure;
    };
  });
  const windows = [];
  for (let phase = 0; phase < phases; phase++) {
    const measured = await page.evaluate(async ({ start, count, codes }) => {
      const input = document.getElementById('barcode');
      const label = document.getElementById('lastScannedProgress');
      const identity = document.getElementById('lastScannedBarcode');
      const times = [];
      const began = performance.now();
      for (let i = start; i < start + count; i++) {
        const code = codes[i % codes.length];
        input.value = code;
        const t = performance.now();
        input.form.requestSubmit();
        times.push(performance.now() - t);
        window.longevityAccepted = i + 1;
        if (!label.textContent.startsWith(`${(Math.floor(i / codes.length) + 1).toLocaleString()} / 1,100 EA`) ||
            !identity.textContent.includes(code)) throw Error('Wrong feedback at scan ' + (i + 1));
        // A fresh browser task per scan, avoiding deliberate multi-scan blocking.
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      const sorted = times.sort((a, b) => a - b);
      return { began, ended: performance.now(), accepted: start + count,
        submitP50: sorted[Math.ceil(sorted.length * .5) - 1],
        submitP95: sorted[Math.ceil(sorted.length * .95) - 1], submitMax: sorted.at(-1) };
    }, { start: phase * scans / phases, count: scans / phases, codes });
    windows.push(measured);
    console.log('Returns longevity phase', phase + 1, JSON.stringify(measured));
    // Leave a real gap like the pause between racks. Each observed window
    // must reach the 450 ms timer and finish a durable write.
    await page.waitForFunction(count => window.longevityWrites.some(write => write.afterInput >= count),
      measured.accepted, { timeout: 15_000 });
  }
  await expect(page.locator('#beamRecoverySaved')).toHaveText('이 브라우저에 검수 기록 자동 저장됨', { timeout: 15_000 });
  const observed = await page.evaluate(() => window.finishLongevity());
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.detach();
  const persisted = await page.evaluate(() => new Promise((resolve, reject) => {
    // Observe the app's committed database without requesting a schema change.
    const open = indexedDB.open('beam-work-recovery');
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const get = db.transaction('drafts').objectStore('drafts').get('v2:returns');
      get.onerror = () => { db.close(); reject(get.error); };
      get.onsuccess = () => {
        const { envelope } = JSON.parse(get.result.text);
        const { scans, audit } = envelope.work;
        db.close();
        const scanAudit = audit.filter(e => e.action === '스캔');
        const allAuditMatches = scanAudit.every((entry, index) => {
          const event = scans[index], copy = entry.events[0];
          return entry.events.length === 1 && copy?.id === event?.id && copy?.barcode === event?.barcode &&
            copy?.at === event?.at && copy?.qty === event?.qty && entry.receipt === event?.receipt;
        });
        resolve({ scans: scans.length, audit: scanAudit.length, allAuditMatches,
          uniqueScanIds: new Set(scans.map(e => e.id)).size });
      };
    };
  }));
  const totalMs = windows.reduce((ms, window) => ms + window.ended - window.began, 0);
  const earlyCheckpoint = observed.writes.find(w => w.afterInput === windows[0].accepted);
  const finalCheckpoint = observed.writes.at(-1);
  const maxTask = Math.max(0, ...observed.longTasks.map(e => e.ms));
  const blockingMs = observed.longTasks.reduce((t, e) => t + e.ms - 50, 0);
  for (const window of windows) {
    const frames = observed.frames.filter(at => at >= window.began && at <= window.ended);
    window.animationFrameCallbacks = frames.length;
    window.maxAnimationFrameGapMs = Math.max(...frames.map((at, i) => at - (frames[i - 1] ?? window.began)), window.ended - (frames.at(-1) ?? window.began));
  }
  const summary = { scans, referenceRows:4_500, throttle:3, browser:page.context().browser()?.version(), persisted, totalMs, windows, maxTask, blockingMs, writes: observed.writes.length,
    finalCheckpointCharacters: observed.writes.at(-1)?.characters };
  console.log(JSON.stringify(summary));
  await info.attach('returns-longevity.json', { body: JSON.stringify({ ...summary, observed }), contentType: 'application/json' });
  expect(persisted).toEqual({ scans, audit: scans, allAuditMatches: true, uniqueScanIds: scans });
  expect(observed.writes.length).toBeGreaterThanOrEqual(phases);
  expect(finalCheckpoint?.afterInput).toBe(scans);
  expect(earlyCheckpoint?.characters).toBeLessThan(finalCheckpoint?.characters / 3);
  expect(maxTask, 'Maximum main-thread task under 3× CPU throttle').toBeLessThan(250);
  expect(blockingMs / totalMs, 'Share of scan window blocked beyond 50 ms').toBeLessThan(.12);
  await page.reload();
  const recover = page.locator('#beamRecoverDraft');
  await expect(recover).toBeVisible();
  await recover.click();
  await expect(page.locator('#lastScannedProgress')).toContainText('1,000 / 1,100 EA');
  await expect(page.locator('#returnResultsUnits')).toHaveText('3,000 / 3,300 EA');
});
