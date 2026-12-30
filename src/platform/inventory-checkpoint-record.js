import {decodeManagedInventoryState} from './managed-inventory-record.js';
import { completionRetentionMs, decodeInspectionEvents, maxCompletionEvents } from './inspection-completion-record.js';

export const inventoryCheckpointKind = 'inventory-checkpoint';
export const inventoryCheckpointKey = scope => JSON.stringify([
  inventoryCheckpointKind, scope.workspaceId, scope.referenceId, scope.runId, scope.groupId, scope.box,
]);
export const inventoryCheckpointSummaryKind = 'inventory-checkpoint-summary';
export const inventoryCheckpointRetirementKind = 'inventory-checkpoint-retirement';
const relatedKey = (scope, kind) => JSON.stringify([
  kind, scope.workspaceId, scope.referenceId, scope.runId, scope.groupId, scope.box,
]);
export const inventoryCheckpointSummaryKey = scope => relatedKey(scope, inventoryCheckpointSummaryKind);
export const inventoryCheckpointRetirementKey = scope => relatedKey(scope, inventoryCheckpointRetirementKind);

export const inventoryCheckpointExpired = (entry, now) =>
  [inventoryCheckpointKind, inventoryCheckpointSummaryKind, inventoryCheckpointRetirementKind].includes(entry.kind) &&
    Number.isFinite(entry.savedAt) && entry.savedAt <= now - completionRetentionMs;

const text = (value, limit) => typeof value === 'string' && value.isWellFormed() && value.length <= limit;

export function inventoryCheckpointScope(key) {
  try {
    const [kind, workspaceId, referenceId, runId, groupId, box, ...extra] = JSON.parse(key);
    if (kind !== inventoryCheckpointKind || extra.length ||
        ![workspaceId, referenceId, runId, groupId].every(value => value && text(value, 256)) ||
        (box !== null && (!box || !text(box, 200)))) return null;
    return { workspaceId, referenceId, runId, groupId, box, workflow: 'inventory' };
  } catch { return null; }
}

// Accept only the fields needed to reproduce the effective scanner baseline.
export function decodeInventoryWorkingReference(value) {
  if (value?.version !== 1 || !Array.isArray(value.rows) || !value.rows.length ||
      value.rows.length > maxCompletionEvents) return null;
  const rows = [];
  for (const row of value.rows) {
    if (!row || !text(row.sku, 200) || !text(row.barcode, 200) || !(row.sku || row.barcode) ||
        !text(row.name, 1000) || !row.name || !text(row.brand, 1000) ||
        !Number.isSafeInteger(row.qty) || row.qty < 0) return null;
    const { sku, barcode, name, brand, qty } = row;
    rows.push({ sku, barcode, name, brand, qty });
  }
  return { version: /** @type {const} */ (1), rows };
}

export function deleteInventoryCheckpoint(records, scope) {
  records.delete(inventoryCheckpointKey(scope));
  records.delete(inventoryCheckpointSummaryKey(scope));
}

export function decodeInventoryCheckpoint(scope, entry) {
  if (entry.kind !== inventoryCheckpointKind || ![1, 2, 3].includes(entry.schemaVersion) ||
      entry.key !== inventoryCheckpointKey(scope) || !Number.isFinite(entry.savedAt) ||
      typeof entry.revision !== 'string' || !entry.revision) throw Error('Invalid inventory checkpoint');
  const managed=entry.schemaVersion===3;
  if(!managed&&entry.managedInventory!==undefined)throw Error('Invalid legacy inventory checkpoint');
  const state=managed?decodeManagedInventoryState(entry.managedInventory,entry.events):null;
  const events=managed?state?.events:decodeInspectionEvents(entry.events,'inventory');
  if (!events) throw Error('Invalid inventory checkpoint events');
  const reference = entry.schemaVersion === 2 || managed&&entry.reference!==undefined ? decodeInventoryWorkingReference(entry.reference) : null;
  if ((entry.schemaVersion === 2 || managed&&entry.reference!==undefined) && !reference) throw Error('Invalid inventory checkpoint reference');
  const recoveryBinding = entry.recoveryBinding;
  if (recoveryBinding !== undefined && (reference || typeof recoveryBinding !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(recoveryBinding))) throw Error('Invalid inventory recovery binding');
  return { revision: entry.revision, savedAt: entry.savedAt, events, reference, recoveryBinding, ...(state?{managedInventory:state.managedInventory}:{}) };
}

// A Location cannot be counted both as a whole and by individual carton,
// including when that work was started in another tab.
export function readOppositeInventoryCheckpoint(store, scope, keyRange, now, respond) {
  const key = inventoryCheckpointKey({ ...scope, box: null });
  if (scope.box !== null) {
    const request = store.get(key);
    request.onsuccess = () => respond(!!request.result && !inventoryCheckpointExpired(request.result, now));
    return;
  }
  const lower = key.slice(0, -5) + '"'; // Only string (carton) keys, never the null (whole) key.
  const request = store.openCursor(keyRange(lower, lower + '\uffff'));
  request.onsuccess = () => {
    const row = request.result;
    if (!row) respond(false);
    else if (!inventoryCheckpointExpired(row.value, now)) respond(true);
    else row.continue();
  };
}
