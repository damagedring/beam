import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';

const valid = record => record?.version === 1 && typeof record.waybill === 'string' &&
  typeof record.store === 'string' && Array.isArray(record.events) && Number.isSafeInteger(record.revision);
export function createPhysicalCountStore() {
  const db = createIndexedRecoveryStore(undefined, 'beam-physical-returns');
  return {
    async read(key) {
      const record = await db.read(key);
      if (record && !valid(record)) throw Error('Unsupported physical return record');
      return record;
    },
    save(record, expected) {
      return db.write({ ...record, revision: (expected ?? 0) + 1 }, expected);
    },
    list() {
      return db.transact('readonly', (store, finish) => {
        const entries = [], cursor = store.openCursor();
        cursor.onsuccess = () => {
          if (!cursor.result) { finish(entries); return; }
          if (valid(cursor.result.value)) entries.push(cursor.result.value);
          cursor.result.continue();
        };
      });
    },
  };
}
