import { actionBudget, actionSize, isInspectionAction, maxInspectionActions, validateActionCoverage } from '../../platform/inspection-action-history.js';

// Only accepted actions use this log. Clearing the active draft discards it.
export function createOutboundActionLedger() {
  const timezoneFor = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  let timezone;
  const empty = () => ({ actions: [], bytes: 0, partial: false, capped: false, scanned: false, positions: new Map() });
  function append(ledger, kind, at, facts) {
    if (ledger.capped) return;
    const source = kind === 'adjust' || kind === 'undo'||kind==='reclassify' ? ledger.positions.get(facts.scanId) : undefined;
    const action = {
      kind, id: crypto.randomUUID(), sequence: ledger.actions.length + 1,
      at, timezone: timezone ??= timezoneFor(), ...facts,
      ...(source === undefined ? {} : {scanSequence:source}),
    };
    if (!isInspectionAction(action, action.sequence)) { ledger.partial = true; return; }
    const size = actionSize(action);
    if (ledger.actions.length >= maxInspectionActions || ledger.bytes + size > actionBudget) {
      ledger.capped = ledger.partial = true;
      return;
    }
    ledger.actions.push(action);
    if (kind === 'scan') ledger.positions.set(facts.scanId, action.sequence);
    ledger.bytes += size;
  }
  function scan(ledger, event, inputSource) {
    ledger.scanned = true;
    const product = event.product || { sku:event.sku || '', barcode:event.barcode || '', name:event.name || '',
      known:event.key !== null, ...(event.brand ? {brand:event.brand} : {}) };
    append(ledger, 'scan', event.at, {
      scanId:event.id, input:event.value, unit:event.unit, product, outcome:event.result, quantity:event.qty,
      ...(inputSource === 'camera' ? {inputSource} : {}), ...(event.innerBox === undefined ? {} : {innerBox:event.innerBox}),
    });
  }
  function checkpoint(ledger) {
    if (!ledger.scanned) return null;
    const manifest = { version:ledger.actions.some(action=>action.kind==='reclassify')?2:1, count:ledger.actions.length, bytes:ledger.bytes, partial:ledger.partial, capped:ledger.capped, lastId:ledger.actions.at(-1)?.id ?? null };
    return { manifest, idAt: sequence => ledger.actions[sequence-1]?.id, tail: start => ledger.actions.slice(start, manifest.count), repairRevision:ledger.repairRevision };
  }
  function restore(draft) {
    const ledger = empty(), capture = draft.actionCapture;
    ledger.scanned = true;
    if (!capture) { ledger.partial = true; return ledger; }
    const { manifest, tail } = capture;
    const actions = tail(0);
    if (!validateActionCoverage(actions, manifest, draft.events)) return null;
    for (const action of actions) if (action.kind === 'scan') ledger.positions.set(action.scanId, action.sequence);
    return { ...ledger, actions, bytes:manifest.bytes, partial:manifest.partial, capped:manifest.capped, repairRevision:capture.repairRevision };
  }
  return { empty, append, scan, checkpoint, restore };
}
