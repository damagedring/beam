import {decodeInventoryWorkingReference} from './inventory-working-reference.js';
export {decodeInventoryWorkingReference,inventoryWorkingReferenceDigest} from './inventory-working-reference.js';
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

export function deleteInventoryCheckpoint(records, scope) {
  records.delete(inventoryCheckpointKey(scope));
  records.delete(inventoryCheckpointSummaryKey(scope));
}

export function decodeInventoryCheckpoint(scope, entry) {
  if (entry.kind !== inventoryCheckpointKind || ![1, 2, 3, 4].includes(entry.schemaVersion) ||
      entry.key !== inventoryCheckpointKey(scope) || !Number.isFinite(entry.savedAt) ||
      typeof entry.revision !== 'string' || !entry.revision) throw Error('Invalid inventory checkpoint');
  const managed=entry.schemaVersion===3||entry.schemaVersion===4;
  const overlay=entry.schemaVersion===4;
  if(managed&&entry.managedInventory?.version!==(overlay?2:1))throw Error('Invalid managed inventory schema');
  if(overlay&&(entry.recoveryBinding!==undefined||!entry.reference))throw Error('Unsupported scoped inventory reference');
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
