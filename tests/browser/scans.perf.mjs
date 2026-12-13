import { expect } from '@playwright/test';
import { loadCartons, test } from './beam-fixture.mjs';
import { cartonWorkload, codes, returnWorkload } from '../fixtures/scan-workload.mjs';

const windowSize = 200;
const mebibyte = 1024 ** 2;
// The reconciled 60k fixture observed 2.7 ms synchronous and 83.8 ms frame p95.
// Allow headroom for the shared host, browser cadence and a cold first input.
const budgets = {
  returns: { submitP95: 12, frameP95: 115, navigationMs: 2000 },
  cartons: { submitP95: 12, frameP95: 160, navigationMs: 2000 },
};

function stats(samples, key) {
  const values = samples.map(sample => sample[key]).sort((a, b) => a - b);
  return { mean: +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
    p95: +values[Math.ceil(values.length * .95) - 1].toFixed(2) };
}

async function memory(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const dom = await cdp.send('Memory.getDOMCounters');
  return { heapMiB: +(heap.usedSize / mebibyte).toFixed(2), nodes: dom.nodes, listeners: dom.jsEventListeners };
}

async function navigateReceipt(page, carts) {
  if (carts) {
    await page.locator('#cartonBack').click();
    const start = performance.now();
    const query = page.locator('#cartonQuery');
    await query.fill('ASN-00000');
    await query.press('Enter');
    await expect(page.locator('.outbound-ticket-dialog .outbound-carton').filter({hasText:'BOX-0'})).toBeVisible();
    return performance.now() - start;
  }
  await page.locator('#beamBack').click();
  const start = performance.now();
  const query = page.locator('#beamQuery');
  await query.fill('Fictional store 0');
  await query.press('Enter');
  await page.locator('#beamFolderReceiptOpen').click();
  await expect(page.locator('#beamFolderReceiptTitle')).toHaveText('EXT-0');
  return performance.now() - start;
}

for (const mode of ['returns', 'cartons']) {
  test(`UX-34 ${mode} input sequence over 60,000 lines`, async ({ beam: page }, info) => {
    const carts = mode === 'cartons';
    if (carts) {
      await loadCartons(page, 'Outbound', cartonWorkload());
      const query = page.locator('#cartonQuery');
      await query.fill('BOX-0');
      await query.press('Enter');
      await expect(page.locator('#cartonScan')).toBeEnabled();
    } else {
      await page.locator('#backup').setInputFiles(returnWorkload());
      await expect(page.locator('#barcode')).toBeEnabled({ timeout: 60_000 });
    }
    const cdp = await page.context().newCDPSession(page);
    const samples = [], checkpoints = [await memory(cdp)];
    await page.evaluate(() => {
      const tasks = [];
      const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
      observer.observe({ type: 'longtask' });
      window.finishPerfTasks = () => {
        tasks.push(...observer.takeRecords().map(entry => entry.duration));
        observer.disconnect();
        return tasks;
      };
    });
    for (const start of [0, windowSize, 2 * windowSize]) {
      const windowSamples = await page.evaluate(async ({ carts, codes, start, windowSize }) => {
        const input = document.getElementById(carts ? 'cartonScan' : 'barcode');
        const quantity = document.getElementById(carts ? 'cartonCount' : 'lastScannedProgress');
        const identity = document.getElementById(carts ? 'cartonLast' : 'lastScannedBarcode');
        const durations = [];
        for (let ordinal = start; ordinal < start + windowSize; ordinal++) {
          const item = ordinal % codes.length, code = codes[item];
          input.value = code;
          const began = performance.now();
          input.form.requestSubmit();
          const submitted = performance.now();
          const scanned = (carts ? ordinal + 1 : Math.floor(ordinal / codes.length) + 1).toLocaleString();
          const wanted = carts ? `정상 ${scanned} / 전체 예정 1,950 EA` : `${scanned} / 650 EA`;
          if (!quantity.textContent.startsWith(wanted) || !identity.textContent.includes(carts ? 'Product ' + item : code)) {
            throw Error('Feedback mismatch at input ' + (ordinal + 1));
          }
          // The second callback allows a rendering opportunity after synchronous feedback.
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          durations.push({ ordinal: ordinal + 1, code, submitMs: submitted - began, frameMs: performance.now() - began });
        }
        return durations;
      }, { carts, codes, start, windowSize });
      samples.push(...windowSamples);
      checkpoints.push(await memory(cdp));
    }
    await cdp.detach();
    // Keep the existing 400-node growth guard outside the intentionally visible
    // Returns rows added by this layout. Count actual attached nodes, never detached
    // work or the original five-row allowance; also guard the populated plateau.
    const recentExpansion = carts ? {rows:0,nodes:0} : await page.evaluate(() => {
      const rows=[...document.querySelectorAll('#scanActivity tr[data-sequence-row]')];
      const extras=rows.slice(0,-5);
      let nodes=0;
      for(const row of extras){
        const lane=document.querySelector('#returnScanSequence button[aria-controls="'+row.id+'"]')?.parentElement;
        for(const root of [row,lane]){
          if(!root)continue;
          const cursor=document.createTreeWalker(root,NodeFilter.SHOW_ALL);
          nodes++;
          while(cursor.nextNode())nodes++;
        }
      }
      return {rows:rows.length,nodes};
    });
    const longTasks = await page.evaluate(() => window.finishPerfTasks());
    const navigationMs = +(await navigateReceipt(page, carts)).toFixed(2);
    const windows = ['first', 'middle', 'late'].map((name, index) => {
      const input = samples.slice(index * windowSize, (index + 1) * windowSize);
      return { name, submit: stats(input, 'submitMs'), frame: stats(input, 'frameMs') };
    });
    const budget = budgets[mode];
    const retainedMiB = +(checkpoints.at(-1).heapMiB - checkpoints[0].heapMiB).toFixed(2);
    const summary = { mode, scans: samples.length, coldSubmitMs: samples[0].submitMs, windows, checkpoints,
      retainedMiB, navigationMs, recentExpansion, longTaskCount: longTasks.length };
    console.log(JSON.stringify(summary));
    await info.attach('scan-timings.json', { body: JSON.stringify({ ...summary, samples, longTasks }), contentType: 'application/json' });
    expect(samples).toHaveLength(600);
    for (const { name, submit, frame } of windows) {
      expect(submit.p95, `${mode} ${name} submit p95`).toBeLessThan(budget.submitP95);
      expect(frame.p95, `${mode} ${name} frame p95`).toBeLessThan(budget.frameP95);
    }
    expect(retainedMiB).toBeLessThan(10);
    if(!carts){
      expect(recentExpansion.rows).toBe(18);
      const steadyNodes=checkpoints.slice(1).map(reading=>reading.nodes);
      expect(Math.max(...steadyNodes)-Math.min(...steadyNodes)).toBeLessThan(100);
    }
    expect(checkpoints.at(-1).nodes - checkpoints[0].nodes - recentExpansion.nodes).toBeLessThan(400);
    expect(checkpoints.at(-1).listeners - checkpoints[0].listeners).toBeLessThan(25);
    expect(navigationMs).toBeLessThan(budget.navigationMs);
  });
}
