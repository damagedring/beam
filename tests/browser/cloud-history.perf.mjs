import { expect, test } from '@playwright/test';
import { createOneDriveHistory } from '../../onedrive-export/history.mjs';

const writer = 'a'.repeat(32);
const timestamp = '2026-04-20T02:30:00.000Z';
const media = 'https://beam-fixture.files.1drv.com/history';
const batchEntries = [100, 10_000, 30_000];
const chunkSize = 65_536;
const progressLog = index => ({
  format: 'beam-inspection-log', version: 1, workflow: 'outbound', order: 'SYN-' + index, carton: 'BOX-1',
  at: timestamp, outcome: 'matched', scans: [{ code: '0012', quantity: 6, at: timestamp, unit: 'case' }],
});

function simulatedHistory(bytes) {
  const values = new Map([['beam.onedrive.writer.v1', writer]]);
  const item = { id: 'ITEM', name: 'Beam-inspection-history.json', file: {}, eTag: '"revision"',
    parentReference: { driveId: 'DRIVE', id: 'FOLDER' }, '@microsoft.graph.downloadUrl': media };
  let write, downloads = 0;
  const sync = createOneDriveHistory({
    storage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) },
    locks: { request: (_name, _options, action) => action() },
    request: async (url, options) => {
      if (url === media) {
        expect(options.headers).toBeUndefined();
        downloads++;
        let at = 0;
        return new Response(new ReadableStream({ pull(controller) {
          if (at >= bytes.length) { controller.close(); return; }
          controller.enqueue(bytes.subarray(at, at + chunkSize));
          at += chunkSize;
        } }));
      }
      if (options.method === 'GET') return Response.json({ ...item, size: bytes.length });
      expect(options.method).toBe('PUT');
      expect(options.headers['If-Match']).toBe(item.eTag);
      expect(write).toBeUndefined();
      write = options.body;
      return Response.json({ ...item, size: write.length });
    },
  });
  return { sync, readCount: () => downloads, written: () => write };
}

test('reads and appends one scoped event in bounded single-file history', async ({}, info) => {
  const summary = [];
  for (const entries of batchEntries) {
    const inspections = Array.from({ length: entries }, (_, index) => ({
      id: index.toString(16).padStart(32, '0'), log: progressLog(index),
    }));
    const expected = JSON.stringify(inspections);
    const bytes = new TextEncoder().encode(JSON.stringify({ format: 'beam-inspection-history', version: 1, writer, inspections }));
    const append = progressLog(entries + 1), job = 'b'.repeat(32), timings = [];
    for (let run = 0; run < 3; run++) {
      const probe = simulatedHistory(bytes);
      const start = performance.now();
      const result = await probe.sync({ token: 'fixture', kind: 'personal', driveId: 'DRIVE', folderId: 'FOLDER', job,
        text: JSON.stringify(append), signal: AbortSignal.timeout(5000) });
      timings.push(+(performance.now() - start).toFixed(2));
      expect(result).toEqual({ id: 'ITEM', changed: true });
      expect(probe.readCount()).toBe(1);
      const after = JSON.parse(new TextDecoder().decode(probe.written())).inspections;
      expect(after).toHaveLength(entries + 1);
      expect(after.pop()).toEqual({ id: job, log: append });
      expect(JSON.stringify(after)).toBe(expected);
    }
    summary.push({ entries, bytes: bytes.length, timings });
  }
  console.log(JSON.stringify({ historyAppend: summary }));
  await info.attach('history-timings.json', { body: JSON.stringify(summary), contentType: 'application/json' });
  // This includes binary decoding, validation and encoding, with local responses.
  expect(Math.max(...summary.at(-1).timings)).toBeLessThan(350);
});
