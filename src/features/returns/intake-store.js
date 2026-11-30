import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { applyIntakeScan, intakeRetentionMs } from './intake-model.js';
import { decodeIntakeRecord, intakeKey, intakeSchemaVersion } from './intake-record.js';

export function createIntakeStore({
  storage = createIndexedRecoveryStore(undefined, 'beam-b2c-return-intake'),
  workspaceId = defaultInspectionWorkspace,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
  range = (a, b) => IDBKeyRange.bound(a, b),
} = {}) {
  if (typeof workspaceId !== 'string' || !workspaceId) throw Error('Invalid intake workspace.');
  const key = (kind, profile, ...parts) => intakeKey(workspaceId, kind, profile, ...parts);
  const inRange = (kind, profile, ...parts) => {
    const prefix = key(kind, profile, ...parts).slice(0, -1) + ',';
    return range(prefix, prefix + '\uffff');
  };
  const scope = plan => [plan.waybill, plan.receipt];
  const shipmentKey = (profile, plan) => key('shipment', profile, ...scope(plan));
  const live = record => Date.parse(record.at) > now().getTime() - intakeRetentionMs;

  function checked(value, profile, kind, plan) {
    const decoded = decodeIntakeRecord(value);
    if (!decoded || decoded.owner.workspaceId !== workspaceId || decoded.owner.profileId !== profile ||
        decoded.owner.kind !== kind || (plan && (decoded.owner.waybill !== plan.waybill || decoded.owner.receipt !== plan.receipt))) {
      throw Error('Invalid or unsupported intake record.');
    }
    return decoded.record;
  }

  function inTransaction(store, action) {
    try { action(); }
    catch { store.transaction.abort(); }
  }

  async function read(profile, plan) {
    const entry = await storage.read(shipmentKey(profile, plan));
    if (!entry) return null;
    const record = checked(entry, profile, 'shipment', plan);
    return live(record) ? record : null;
  }

  function append(profile, plan, code) {
    const target = shipmentKey(profile, plan);
    const at = now().toISOString();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return storage.transact('readwrite', (store, finish) => {
      const previous = store.get(target);
      previous.onsuccess = () => inTransaction(store, () => {
        const decoded = previous.result ? checked(previous.result, profile, 'shipment', plan) : null;
        const current = decoded && live(decoded) ? decoded : null;
        const result = applyIntakeScan(current, plan, code, { at, timezone });
        if (result.status === 'recorded') {
          const runId = current?.runId || newId();
          const metadata = { schemaVersion: intakeSchemaVersion, workspaceId, profileId: profile, runId };
          const record = {
            ...result.record, ...metadata, key: target, kind: 'shipment', revision: result.record.recorded,
          };
          const event = {
            ...result.event, ...metadata, kind: 'event', revision: result.record.startedAt,
            recordRevision: result.event.sequence,
            key: key('event', profile, ...scope(plan), String(result.event.sequence).padStart(16, '0')),
          };
          checked(record, profile, 'shipment', plan);
          checked(event, profile, 'event', plan);
          store.put(record);
          store.put(event);
          result.record = record;
        }
        finish(result);
      });
    });
  }

  function list(profile) {
    return storage.transact('readonly', (store, finish) => {
      const request = store.openCursor(inRange('shipment', profile)), rows = [];
      request.onsuccess = () => inTransaction(store, () => {
        const cursor = request.result;
        if (!cursor) { finish(rows.sort((a, b) => b.at.localeCompare(a.at))); return; }
        const record = checked(cursor.value, profile, 'shipment');
        if (live(record)) rows.push(record);
        cursor.continue();
      });
    });
  }

  function events(profile, shipment) {
    const current = checked(shipment, profile, 'shipment');
    return storage.transact('readonly', (store, finish) => {
      const request = store.openCursor(inRange('event', profile, ...scope(current)), 'prev'), rows = [];
      request.onsuccess = () => inTransaction(store, () => {
        const cursor = request.result;
        if (!cursor) { finish(rows); return; }
        const record = checked(cursor.value, profile, 'event', current);
        const compatibleLegacy = record.revision === current.startedAt &&
          (record.schemaVersion === undefined || current.runId.startsWith('legacy:'));
        if ((record.runId === current.runId || compatibleLegacy) && live(record)) rows.push(record);
        cursor.continue();
      });
    });
  }

  function prune() {
    return storage.prune(entry => {
      const decoded = decodeIntakeRecord(entry);
      return !!decoded && decoded.owner.workspaceId === workspaceId && !live(decoded.record);
    });
  }

  return { read, append, list, events, prune };
}
