import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { applyIntakeScan, intakeLocalDay, intakeRetentionMs } from './intake-model.js';
import { createScopedHistoryDirectory } from './scoped-history-directory.js';
import { decodeIntakeRecord, intakeKey, intakeSchemaVersion } from './intake-record.js';

export function createIntakeStore({
  storage = createIndexedRecoveryStore(undefined, 'beam-b2c-return-intake'),
  workspaceId = defaultInspectionWorkspace,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
} = {}) {
  if (typeof workspaceId !== 'string' || !workspaceId) throw Error('Invalid intake workspace.');
  const key = (kind, profile, ...parts) => intakeKey(workspaceId, kind, profile, ...parts);
  const scope = plan => [plan.waybill, plan.receipt];
  const shipmentKey = (profile, plan) => key('shipment', profile, ...scope(plan));
  const live = record => Date.parse(record.at) > now().getTime() - intakeRetentionMs;
  const ports = new Map();
  function directory(profile) {
    if (!ports.has(profile)) ports.set(profile, createScopedHistoryDirectory({
      db: storage, namespace: 'intake:' + profile, workspace: workspaceId,
      rawPrefix: key('shipment', profile).slice(0, -1) + ',',
      summarize(entry) {
        const { key:id, revision, at, timezone, waybill, receipt, runId, expected, recorded } = checked(entry, profile, 'shipment');
        return { id, revision, updatedAt:at, at, timezone, waybill, receipt, runId, expected, recorded };
      },
      validate(entry) { return !!checked(entry, profile, 'shipment'); },
    }));
    return ports.get(profile);
  }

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
    const target = shipmentKey(profile, plan), index = directory(profile);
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
          index.put(store, record, decoded);
          result.record = record;
        }
        finish(result);
      });
    });
  }

  function historyPage(profile, { after = null, limit = 40, matches = () => true } = {}) {
    return directory(profile).page({ after, limit, matches: record => live(record) && matches(record) });
  }

  async function historyDayCounts(profile, relevant = () => true) {
    const counts = new Map();
    let after = null;
    do {
      const batch = await historyPage(profile, { after, limit: 100 });
      if (!relevant()) return counts;
      for (const record of batch.rows) {
        const day = intakeLocalDay(record.at);
        counts.set(day, (counts.get(day) || 0) + 1);
      }
      after = batch.next;
    } while (after !== null);
    return counts;
  }

  async function historyEvents(profile, summary, options) {
    const current = await read(profile, summary);
    if (!current || current.key !== summary.id) throw Error('Intake record is unavailable.');
    if(current.revision !== summary.revision || current.runId !== summary.runId){
      await directory(profile).repair(current.key);
      throw Error('Intake changed; reopen its history.');
    }
    return eventPage(profile, current, options);
  }

  function eventPage(profile, shipment, { before = null, limit = 100 } = {}) {
    const current = checked(shipment, profile, 'shipment');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        (before !== null && (!Number.isSafeInteger(before) || before < 1 || before > current.recorded))) {
      throw Error('Invalid intake history page.');
    }
    const parts = scope(current), prefix = key('event', profile, ...parts).slice(0, -1) + ',';
    const after = before === null ? current.recorded + 1 : before;
    const upper = key('event', profile, ...parts, String(after).padStart(16, '0'));
    return storage.transact('readonly', (store, finish) => {
      const request = store.openCursor(IDBKeyRange.bound(prefix, upper, false, true), 'prev'), rows = [];
      request.onsuccess = () => inTransaction(store, () => {
        const cursor = request.result;
        if (!cursor) { finish({ rows, next: null }); return; }
        const record = checked(cursor.value, profile, 'event', current);
        const compatibleLegacy = record.revision === current.startedAt &&
          (record.schemaVersion === undefined || current.runId.startsWith('legacy:'));
        if ((record.runId === current.runId || compatibleLegacy) && live(record)) {
          if (rows.length === limit) { finish({ rows, next: rows.at(-1).sequence }); return; }
          rows.push(record);
        }
        cursor.continue();
      });
    });
  }

  async function events(profile, shipment) {
    const rows = [];
    let before = null;
    do {
      const page = await eventPage(profile, shipment, { before });
      rows.push(...page.rows);
      before = page.next;
    } while (before !== null);
    return rows;
  }

  const pruning = new Map();
  function prune(profile) {
    if(pruning.has(profile))return pruning.get(profile);
    const cutoff=now().getTime()-intakeRetentionMs, index=directory(profile);
    const task=(async()=>{
      // The scoped summary lookup never clones live shipment data here.
      const candidates=await index.list(row=>Date.parse(row.at)<=cutoff);
      for(const day of candidates){
        await storage.transact('readwrite',(store,finish)=>{
          const request=store.get(day.id);
          request.onsuccess=()=>inTransaction(store,()=>{
            const decoded=decodeIntakeRecord(request.result);
            if(decoded?.owner.workspaceId===workspaceId&&decoded.owner.profileId===profile&&
               decoded.owner.kind==='shipment'&&Date.parse(decoded.record.at)<=cutoff){
              index.remove(store,decoded.record);
              store.delete(day.id);
            }
            finish();
          });
        });
      }
      const events=key('event',profile).slice(0,-1)+',';
      let after=null;
      do {
        const cursorAfter=after;
        after=await storage.transact('readwrite',(store,finish)=>{
          const all=IDBKeyRange.bound(cursorAfter??events,events+'\uffff',!!cursorAfter);
          const request=store.openCursor(all);
          let scanned=0;
          request.onsuccess=()=>inTransaction(store,()=>{
            const cursor=request.result;
            if(!cursor){finish(null);return;}
            const decoded=decodeIntakeRecord(cursor.value);
            if(decoded?.owner.workspaceId===workspaceId&&decoded.owner.profileId===profile&&
               decoded.owner.kind==='event'&&Date.parse(decoded.record.at)<=cutoff)cursor.delete();
            if(++scanned>=100){finish(cursor.key);return;}
            cursor.continue();
          });
        });
        if(after!==null)await new Promise(resolve=>setTimeout(resolve,0));
      }while(after!==null);
    })().finally(()=>pruning.delete(profile));
    pruning.set(profile,task);
    return task;
  }

  return { read, append, historyPage, historyDayCounts, historyEvents, eventPage, events, prune };
}
