import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { applyIntakeScan, intakeRetentionMs } from './intake-model.js';

export function createIntakeStore({ storage = createIndexedRecoveryStore(undefined, 'beam-b2c-return-intake'), now = () => new Date(), range = (a, b) => IDBKeyRange.bound(a, b) } = {}) {
  const key = (...parts) => JSON.stringify(parts);
  const inRange = (...parts) => {
    const prefix = key(...parts).slice(0, -1) + ',';
    return range(prefix, prefix + '\uffff');
  };
  const scope = plan => [plan.waybill, plan.receipt];
  const shipmentKey = (profile, plan) => key('shipment', profile, ...scope(plan));
  const live = record => record && Date.parse(record.at) > now().getTime() - intakeRetentionMs;

  async function read(profile, plan) {
    const record = await storage.read(shipmentKey(profile, plan));
    return live(record) ? record : null;
  }
  function append(profile, plan, code) {
    const target = shipmentKey(profile, plan), at = now().toISOString(), timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return storage.transact('readwrite', (store, finish) => {
      const previous = store.get(target);
      previous.onsuccess = () => {
        const current = live(previous.result) ? previous.result : null;
        const result = applyIntakeScan(current, plan, code, { at, timezone });
        if (result.status === 'recorded') {
          store.put({ key: target, ...result.record });
          store.put({
            key: key('event', profile, ...scope(plan), String(result.event.sequence).padStart(16, '0')),
            revision: result.record.startedAt, ...result.event,
          });
        }
        finish(result);
      };
    });
  }
  function list(profile) {
    return storage.transact('readonly', (store, finish) => {
      const request = store.openCursor(inRange('shipment', profile)), rows = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(rows.sort((a, b) => b.at.localeCompare(a.at))); return; }
        if (live(cursor.value)) rows.push(cursor.value);
        cursor.continue();
      };
    });
  }
  function events(profile, shipment) {
    return storage.transact('readonly', (store, finish) => {
      const request = store.openCursor(inRange('event', profile, ...scope(shipment)), 'prev'), rows = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(rows); return; }
        if (cursor.value.revision === shipment.startedAt && live(cursor.value)) rows.push(cursor.value);
        cursor.continue();
      };
    });
  }
  return { read, append, list, events, prune: () => storage.prune(entry => !live(entry)) };
}
