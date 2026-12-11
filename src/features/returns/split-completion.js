// A local split changes the work that owns a completion, not the evidence
// signed off at Finish. Reconstruct its original batch only for comparison.
const prefix = 'v2:sha256-chunks:';

export function splitCompletionMatches(record, referenceRoot, scans, pending) {
  if (!record.originalBatch || !referenceRoot || pending.length) return false;
  return record.signature === prefix + JSON.stringify([
    referenceRoot, record.originalBatch, record.receipt,
    scans.map(event => ({...event,batch:record.originalBatch})), [],
  ]);
}

export function movableCompletion(record, scans, batch) {
  if (record.batch !== batch || typeof record.signature !== 'string' || !record.signature.startsWith(prefix)) return false;
  try {
    const [root] = JSON.parse(record.signature.slice(prefix.length));
    return typeof root === 'string' && /^[a-f0-9]{64}$/.test(root) &&
      splitCompletionMatches({...record,originalBatch:record.originalBatch || batch}, root, scans, []);
  } catch {
    return false;
  }
}
