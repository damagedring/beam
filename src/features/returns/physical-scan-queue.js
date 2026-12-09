// In-memory only until the storage transaction commits.
export const physicalPendingLimit = Object.freeze({ count: 64, bytes: 64 * 1024, batch: 16 });
const encoder = new TextEncoder();

export function createPhysicalScanQueue({ count, bytes, batch } = physicalPendingLimit) {
  const pending = [];
  let usedBytes = 0;
  return {
    get length() { return pending.length; },
    admit(entry) {
      const size = encoder.encode(JSON.stringify(entry)).byteLength;
      if (pending.length >= count || usedBytes + size > bytes) return false;
      pending.push({ entry, size });
      usedBytes += size;
      return true;
    },
    some(predicate) { return pending.some(({ entry }) => predicate(entry)); },
    peek() { return pending.slice(0, batch).map(({ entry }) => entry); },
    release(committed) {
      if (committed.some((entry, i) => entry !== pending[i]?.entry)) throw Error('Pending scan order changed');
      for (const { size } of pending.splice(0, committed.length)) usedBytes -= size;
    },
  };
}
