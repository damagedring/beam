import { inventoryCheckpointKey } from '../../platform/inventory-checkpoint-record.js';

// Hold a lazy snapshot until the batch flush. A 2,500-row paste is one write;
// a scan stream cannot postpone the next batch indefinitely.
export function createInventoryCheckpoints(repository, onError) {
  const revisions = new Map(), pending = new Map(), unavailable = new Set();
  let timer, running = null;
  const keyFor = selection => JSON.stringify([selection.group.id, selection.box]);

  async function read(scope) {
    await flush();
    const key = inventoryCheckpointKey(scope);
    const record = await repository.readInventoryCheckpoint(scope);
    if (!pending.has(key)) revisions.set(key, record?.revision ?? null);
    return record;
  }

  function queue(selection, scope, snapshot) {
    const selectionKey = keyFor(selection);
    if (!scope) {
      if (snapshot) unavailable.add(selectionKey);
      else unavailable.delete(selectionKey);
      return;
    }
    unavailable.delete(selectionKey);
    const key = inventoryCheckpointKey(scope);
    pending.set(key, { scope, snapshot });
    if (!timer) timer = setTimeout(() => void flush(), 350);
  }

  async function saveBatch() {
    for (const [key, entry] of [...pending]) {
      if (pending.get(key) !== entry) continue;
      try {
        const checkpoint = entry.snapshot ? { revision: crypto.randomUUID(), events: entry.snapshot() } : null;
        const saved = await repository.saveInventoryCheckpoint(entry.scope, revisions.get(key) ?? null, checkpoint);
        if (!saved) { entry.conflict = true; onError('conflict'); continue; }
        revisions.set(key, checkpoint?.revision ?? null);
        if (pending.get(key) === entry) pending.delete(key);
      } catch { entry.conflict = false; onError('unavailable'); }
    }
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    if (running) return running.then(() => pending.size ? flush() : undefined);
    if (!pending.size) return Promise.resolve();
    running = saveBatch().finally(() => { running = null; });
    return running;
  }

  async function prepareFinish(scope) {
    await flush();
    const key = inventoryCheckpointKey(scope);
    const unsaved = pending.get(key);
    if (unsaved && !unsaved.conflict) throw Error('Inventory checkpoint did not save');
    return { conflict: !!unsaved?.conflict, revision: revisions.get(key) ?? null };
  }

  return {
    read, queue, flush, prepareFinish,
    committed(selection, scope) {
      unavailable.delete(keyFor(selection));
      revisions.delete(inventoryCheckpointKey(scope));
    },
    unsaved: () => pending.size > 0 || unavailable.size > 0,
  };
}
