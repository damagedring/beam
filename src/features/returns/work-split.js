import { splitReturnArchive } from '../../inspection-archive/returns.js';
import {movableCompletion} from './split-completion.js';

// Move local work membership without changing ASN assignment or signing off again.
export function planReturnWorkSplit(work, asn, storeFor) {
  if (!work?.currentBatch || work.searchMode === 'b2c') return { reason: 'scope' };
  const moved = [], kept = [], ids = new Set();
  for (const event of work.scans ?? []) {
    if (!event.id || ids.has(event.id) || event.batch !== work.currentBatch) return { reason: 'evidence' };
    ids.add(event.id);
    (event.receipt === asn ? moved : kept).push(event);
  }
  const target = storeFor(asn);
  if (!target || !moved.length || !kept.length) return { reason: 'scope' };
  const remainingAsn = work.receipt !== asn && kept.some(e => e.receipt === work.receipt) ? work.receipt : kept.at(-1).receipt;
  const remaining = storeFor(remainingAsn);
  if (!remaining || remaining.key === target.key) return { reason: 'scope' };
  const completed = (work.confirmations ?? []).filter(record => record.receipt === asn);
  if (work.confirmationCommitments?.some(e => e.receipt === asn) || completed.length > 1 ||
      completed.some(record => !movableCompletion(record,moved,work.currentBatch))) return { reason: 'complete' };
  if (work.pending?.length || work.archivedPending?.length || work.archivedScans?.some(e => e.receipt === asn)) return { reason: 'evidence' };

  const movedIds = new Set(moved.map(e => e.id));
  for (const event of moved) {
    if (event.holdOrigin && event.holdOrigin !== asn) return { reason: 'evidence' };
  }
  const childAudit = [];
  for (const entry of work.audit ?? []) {
    const events = entry.events ?? [];
    if (entry.receipt === asn && events.some(e => ids.has(e.id) && !movedIds.has(e.id))) return { reason: 'evidence' };
    const touches = events.some(e => movedIds.has(e.id));
    if (touches && (entry.receipt && entry.receipt !== asn || events.some(e => !movedIds.has(e.id)))) {
      return { reason: 'evidence' };
    }
    // Parent retains its historical audit. The child's copy is history only,
    // not a second counted event; it preserves observed ASN/source details.
    if (touches || entry.receipt === asn && events.length === 0) childAudit.push(entry);
  }
  return { moved, kept, childAudit, completed, target, remaining, remainingAsn };
}

export function applyReturnWorkSplit(work, asn, plan, batch, number) {
  const { moved, kept, childAudit, completed, target, remaining, remainingAsn } = plan;
  return {
    parent: {
      ...work,
      scans: kept,
      confirmations: (work.confirmations ?? []).filter(record => record.receipt !== asn),
      receipt: remainingAsn,
      store: remaining.selection.name,
      storeSelection: remaining.selection,
      orderTabs: (work.orderTabs ?? []).filter(id => id !== asn),
      receiptLocked: work.receipt === remainingAsn && !!work.receiptLocked,
      autoPaused: true,
    },
    child: {
      currentBatch: batch,
      workNumber: number,
      searchMode: 'b2b',
      receipt: asn,
      store: target.selection.name,
      storeSelection: target.selection,
      scans: moved.map(event => ({ ...event, batch })),
      pending: [],
      audit: childAudit,
      orderTabs: [asn],
      assignment: '',
      receiptLocked: work.receipt === asn && !!work.receiptLocked,
      autoPaused: true,
      confirmations: completed.map(record => {
        const movedRecord={...record,batch,originalBatch:record.originalBatch || record.batch};
        return record.archive?splitReturnArchive(movedRecord,record.archive,crypto.randomUUID()):movedRecord;
      }),
    },
  };
}
