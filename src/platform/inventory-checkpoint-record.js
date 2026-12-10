import { completionRetentionMs, decodeInspectionEvents } from './inspection-completion-record.js';

export const inventoryCheckpointKind = 'inventory-checkpoint';
export const inventoryCheckpointKey = scope => JSON.stringify([
  inventoryCheckpointKind, scope.workspaceId, scope.referenceId, scope.runId, scope.groupId, scope.box,
]);

export const inventoryCheckpointExpired = (entry, now) =>
  entry.kind === inventoryCheckpointKind && Number.isFinite(entry.savedAt) && entry.savedAt <= now - completionRetentionMs;

export function decodeInventoryCheckpoint(scope, entry) {
  if (entry.kind !== inventoryCheckpointKind || entry.schemaVersion !== 1 ||
      entry.key !== inventoryCheckpointKey(scope) || !Number.isFinite(entry.savedAt) ||
      typeof entry.revision !== 'string' || !entry.revision) throw Error('Invalid inventory checkpoint');
  const events = decodeInspectionEvents(entry.events, 'inventory');
  if (!events) throw Error('Invalid inventory checkpoint events');
  return { revision: entry.revision, events };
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
