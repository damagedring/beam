import { actionBudget, actionSize, isActionManifest, isInspectionAction, validateActionCoverage } from '../../platform/inspection-action-history.js';

const actionPrefix = entry => JSON.stringify(['outbound-actions', entry.workspaceId, entry.jobId]).slice(0, -1) + ',';
const actionKey = (entry, sequence) => actionPrefix(entry) + JSON.stringify(String(sequence).padStart(8, '0')) + ']';
const actionRange = entry => IDBKeyRange.bound(actionPrefix(entry), actionPrefix(entry) + '\uffff');

export function verifyOutboundDraftCoordination() {
  if (globalThis.indexedDB && !globalThis.navigator?.locks?.request) {
    throw Error('Outbound checkpoint coordination unavailable');
  }
}

export function withOutboundDraftLock(key, task) {
  verifyOutboundDraftCoordination();
  const locks = globalThis.navigator?.locks;
  if (locks?.request) return locks.request(`beam-checkpoint:${key}`, task);
  return Promise.resolve().then(task); // In-memory test stores.
}

export function writeOutboundCheckpoint(storage, entry, expected, capture) {
  if (!capture) return storage.write(entry, expected);
  return storage.transact('readwrite', (records, finish) => {
    const request = records.get(entry.key);
    request.onsuccess = () => {
      const prior = request.result;
      if ((prior?.revision ?? null) !== expected) { finish(false); return; }
      const sameWork = prior?.jobId === entry.jobId;
      const repair = sameWork && expected !== null && capture.repairRevision === expected;
      const saved = sameWork && !repair ? prior.actionManifest : undefined;
      if (saved !== undefined && (!isActionManifest(saved) || saved.count > capture.manifest.count ||
          saved.count === capture.manifest.count && saved.lastId !== capture.manifest.lastId ||
          saved.count > 0 && capture.idAt(saved.count) !== saved.lastId)) { finish(false); return; }
      if (prior && (repair || (sameWork && !saved) || (!sameWork && isActionManifest(prior.actionManifest)))) {
        // Repair the exact retained prefix, or replace a different work's
        // ledger. Unsupported earlier actions are never inferred.
        records.delete(actionRange({ ...prior, workspaceId:entry.workspaceId }));
      }
      const start = saved?.count ?? 0;
      const delta = capture.tail(start);
      if (delta.length !== capture.manifest.count - start ||
          !delta.every((action, i) => isInspectionAction(action, start + i + 1))) {
        records.transaction.abort();
        return;
      }
      for (const action of delta) {
        records.add({ key: actionKey(entry, action.sequence), action });
      }
      records.put(entry);
      finish(true);
    };
  });
}

export function discardOutboundCheckpoint(storage, key, revision) {
  // Inspect the persisted owner at its exact revision, not a cached manifest
  // hint; this transaction owns deletion of both the parent and its actions.
  if (!storage.transact) return storage.discard(key, revision);
  return storage.transact('readwrite', (records, finish) => {
    const request = records.get(key);
    request.onsuccess = () => {
      const saved = request.result;
      if (!saved || saved.revision !== revision) { finish(false); return; }
      if (saved.actionManifest !== undefined || saved.schemaVersion === 3) records.delete(actionRange(saved));
      records.delete(key);
      finish(true);
    };
  });
}

function recoverPartial(entry, rows) {
  let actions = [], bytes = 0;
  for (const row of rows) {
    const sequence = actions.length + 1;
    if (row.key !== actionKey(entry, sequence) || !isInspectionAction(row.action, sequence)) break;
    const size = actionSize(row.action);
    if (bytes + size > actionBudget) break;
    actions.push(row.action);
    bytes += size;
  }
  const manifest = () => ({
    version:1, count:actions.length, bytes, partial:true, capped:false, lastId:actions.at(-1)?.id ?? null,
  });
  if (!validateActionCoverage(actions, manifest(), entry.events)) { actions = []; bytes = 0; }
  return { ...entry, historyRecovered:true, actionCapture:{
    manifest:manifest(), tail:start=>actions.slice(start), repairRevision:entry.revision,
  } };
}

export function readOutboundCheckpoint(storage, entry) {
  return storage.transact('readonly', (records, finish) => {
    const current = records.get(entry.key);
    current.onsuccess = () => {
      if (current.result?.revision !== entry.revision || current.result.jobId !== entry.jobId) {
        finish(null);
        return;
      }
      const manifest = entry.actionManifest;
      if (!isActionManifest(manifest)) {
        // A known corrupt envelope must not erase valid effective counts.
        // A future format is not ours to reinterpret or delete.
        if (manifest?.version && manifest.version !== 1) { records.transaction.abort(); return; }
        finish(recoverPartial(entry, []));
        return;
      }
      const rows = records.getAll(actionRange(entry), manifest.count + 1);
      rows.onsuccess = () => {
        const actions = rows.result.map(row => row.action);
        if (!validateActionCoverage(actions, manifest, entry.events) ||
            rows.result.some((row, i) => row.key !== actionKey(entry, i + 1))) {
          finish(recoverPartial(entry, rows.result));
          return;
        }
        finish({ ...entry, actionCapture:{manifest, tail:start=>actions.slice(start)} });
      };
    };
  });
}
