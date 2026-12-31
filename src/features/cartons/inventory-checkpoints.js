import { inventoryCheckpointKey } from '../../platform/inventory-checkpoint-record.js';

export class InventoryRecoveryAccessError extends Error {}

// Hold a lazy snapshot until the batch flush. A 2,500-row paste is one write;
// a scan stream cannot postpone the next batch indefinitely.
export function createInventoryCheckpoints(repository, onError, recoveryBinding = () => undefined) {
  const revisions = new Map(), pending = new Map(), unavailable = new Set();
  let timer, running = null;
  const keyFor = selection => JSON.stringify([selection.group.id, selection.box]);

  async function read(scope, revision) {
    await flush();
    const key = inventoryCheckpointKey(scope);
    const record = await (revision === undefined ? repository.readInventoryCheckpoint(scope) :
      repository.currentInventoryCheckpoint(scope, revision));
    if (record?.recoveryBinding && record.recoveryBinding !== recoveryBinding()) throw new InventoryRecoveryAccessError();
    if (!pending.has(key)) revisions.set(key, record?.revision ?? null);
    return record;
  }

  function queue(selection, scope, snapshot, reference, binding) {
    const selectionKey = keyFor(selection);
    if (!scope) {
      if (snapshot) unavailable.add(selectionKey);
      else unavailable.delete(selectionKey);
      return;
    }
    unavailable.delete(selectionKey);
    const key = inventoryCheckpointKey(scope);
    const queued={scope,snapshot,reference,binding};
    pending.set(key,queued);
    if (!timer) timer = setTimeout(() => void flush(), 350);
    return async()=>{
      await flush();
      if(pending.get(key)===queued)pending.delete(key);
      return queued.saved===true;
    };
  }

  async function saveBatch() {
    for (const [key, entry] of [...pending]) {
      if (pending.get(key) !== entry) continue;
      entry.attempted = true;
      try {
        if (entry.binding && entry.binding !== recoveryBinding()) throw Error('Inventory recovery authorization changed');
        const snapshot=entry.snapshot?.();
        const checkpoint = snapshot ? { revision: crypto.randomUUID(), ...(Array.isArray(snapshot)?{events:snapshot}:snapshot),
          reference: entry.reference?.() } : null;
        const saved = await repository.saveInventoryCheckpoint(entry.scope, revisions.get(key) ?? null, checkpoint, entry.binding);
        if (!saved) { entry.conflict = true; onError('conflict'); continue; }
        entry.saved=true;
        revisions.set(key, checkpoint?.revision ?? null);
        if (pending.get(key) === entry) pending.delete(key);
      } catch { entry.conflict = false; onError('unavailable'); }
    }
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    if (running) return running.then(() => {
      if ([...pending.values()].some(entry => !entry.attempted)) return flush();
    });
    if (!pending.size) return Promise.resolve();
    running = saveBatch().finally(() => { running = null; });
    return running;
  }

  async function verifiedManaged(scope,expected){
    await flush();
    const key=inventoryCheckpointKey(scope),revision=revisions.get(key);
    if(!revision||pending.has(key)||expected!==undefined&&expected!==revision)return null;
    const record=await repository.currentInventoryCheckpoint(scope,revision);
    if(!record?.managedInventory||record.recoveryBinding&&record.recoveryBinding!==recoveryBinding())return null;
    return record;
  }
  async function commitManagedRecheck(scope,expected,state,current=()=>true){
    const prior=await verifiedManaged(scope,expected);
    if(!prior||!current()||state.managedInventory.workId!==prior.managedInventory.workId)return null;
    const {events,managedInventory}=state,checkpoint={revision:crypto.randomUUID(),events,managedInventory,
      reference:state.reference??prior.reference??undefined};
    if(!await repository.saveInventoryCheckpoint(scope,expected,checkpoint,prior.recoveryBinding))return null;
    const proof=await repository.currentInventoryCheckpoint(scope,checkpoint.revision);
    if(!proof?.managedInventory||!current()||JSON.stringify(proof.events)!==JSON.stringify(events)||
       JSON.stringify(proof.managedInventory)!==JSON.stringify(managedInventory)||
       JSON.stringify(proof.reference)!==JSON.stringify(checkpoint.reference??null))return null;
    revisions.set(inventoryCheckpointKey(scope),proof.revision);
    return proof;
  }
  async function prepareFinish(scope) {
    await flush();
    const key = inventoryCheckpointKey(scope);
    const unsaved = pending.get(key);
    if (unsaved && !unsaved.conflict) throw Error('Inventory checkpoint did not save');
    return { conflict: !!unsaved?.conflict, revision: revisions.get(key) ?? null };
  }

  return {
    read, queue, flush, prepareFinish, verifiedManaged, commitManagedRecheck,
    committed(selection, scope) {
      unavailable.delete(keyFor(selection));
      revisions.delete(inventoryCheckpointKey(scope));
    },
    unsaved: () => pending.size > 0 || unavailable.size > 0,
  };
}
