import { referenceKey } from './reference-search.js';
import { trackingExactKey, trackingNumericCore } from './search-keys.js';

function byWaybill(rows) {
 const exact = new Map(), numeric = new Map();
 const add = (map,key,id) => {
  if (!key) return;
  const ids = map.get(key) ?? new Set();
  ids.add(id);map.set(key,ids);
 };
 for (const row of rows) {
  const value = row.originalTracking;
  if (!value) continue;
  const key = waybillKey(value);
  if (!key) continue;
  add(exact,key,row.id);
  add(numeric,trackingNumericCore(value),row.id);
 }
 return query => new Set([...(exact.get(waybillKey(query)) ?? []), ...(numeric.get(trackingNumericCore(query)) ?? [])]);
}

function waybillKey(value) {
 const key = trackingExactKey(value).replace(/[\s\-‐‑‒–—−]/gu,'');
 return /^[A-Z0-9\p{L}]{6,64}$/u.test(key) && /[0-9]/u.test(key) ? key : '';
}

// Bind only disputed keys to the in-memory index. A return-only refresh
// can rebuild the search without losing claims or keeping discarded rows.
const conflictsByIndex = new WeakMap();
export function bindOrderConflicts(orders, {unresolvedShipments, disputedIds}) {
 const keys = new Set();
 for (const value of unresolvedShipments) {
  const key = waybillKey(value);
  if (key) keys.add(trackingNumericCore(value) || key);
 }
 conflictsByIndex.set(orders,{shipments:keys,disputedIds});
}

function contactKeys(rows) {
 const names = new Set(), phones = new Set();
 for (const row of rows) for (const [role, key] of row.keys) {
  if (role === 'phone') phones.add(key);
  if (role === 'customerName') names.add(key);
 }
 return { names, phones };
}

const intersects = (a,b) => [...a].some(value => b.has(value));

export function createOriginalOrderReturnSearch(returns, orders, returnRecords = [], orderRecords = []) {
 const returnWaybills = byWaybill(returnRecords), orderWaybills = byWaybill(orderRecords);
 const claims = conflictsByIndex.get(orders);
 const unresolved = value => claims?.shipments.has(trackingNumericCore(value) || waybillKey(value));
 const receiptWaybills = new Map();
 for (const row of returnRecords) if (row.originalTracking) {
  const values = receiptWaybills.get(row.id) ?? new Set();
  values.add(row.originalTracking); receiptWaybills.set(row.id, values);
 }
 const originalWaybills = new Map();
 for (const row of orderRecords) if (row.originalTracking) {
  const values = originalWaybills.get(row.id) ?? new Set();
  values.add(row.originalTracking); originalWaybills.set(row.id, values);
 }
 const originalIds = new Map();
 for (const id of orders?.byId.keys() ?? []) {
  const key = referenceKey(id);
  const ids = originalIds.get(key) ?? [];
  ids.push(id);
  originalIds.set(key, ids);
 }
 function addOrderCandidates(selected, allowedIds, rawRows, out) {
  for (const order of selected) {
   const rows = orders.byId.get(order), { names, phones } = contactKeys(rows);
   // Conflicting metadata on one order cannot back a useful candidate.
   if (names.size > 1 || phones.size > 1) continue;
   const hits = new Set();
   for (const value of names) for (const row of returns.byName.get(value) ?? []) hits.add(row.id);
   for (const value of phones) for (const row of returns.byKey.get(value) ?? []) hits.add(row.id);
   const skus = new Set(), barcodes = new Map();
   for (const row of rows) {
    const sku = referenceKey(row.sku), barcode = referenceKey(row.barcode);
    if (sku) skus.add(sku);
    if (barcode) {
     const codes = barcodes.get(barcode) ?? new Set();
     codes.add(sku);
     barcodes.set(barcode, codes);
    }
   }
   for (const receipt of hits) {
    if (out.has(receipt) || !allowedIds.has(receipt)) continue;
    // An excluded owner still restricts this receipt. An unclaimed waybill
    // leaves the ordinary contact and product checks available.
    const recorded = [...(receiptWaybills.get(receipt) ?? [])];
    if (recorded.some(unresolved)) continue;
    const linkedOrders = new Set(recorded.flatMap(value => [...orderWaybills(value)]));
    if (linkedOrders.size && !linkedOrders.has(order)) continue;
    const contact = contactKeys(returns.byId.get(receipt) ?? []);
    if (contact.names.size > 1 || contact.phones.size > 1 ||
        (phones.size && contact.phones.size && !intersects(phones, contact.phones)) ||
        (names.size && contact.names.size && !intersects(names, contact.names))) continue;
    if (rawRows(receipt).some(row => {
     const sku = referenceKey(row.sku), barcode = referenceKey(row.barcode), codes = barcodes.get(barcode);
     return !!sku && skus.has(sku) || !!codes && (sku ? ![...codes].some(code => code && code !== sku) : codes.size === 1);
    })) out.add(receipt);
   }
  }
 }
 function matchesOriginalIdentifier(query) {
  return originalIds.has(referenceKey(query)) || orderWaybills(query).size > 0 || !!unresolved(query);
 }
 function candidates(query, allowedIds, rawRows) {
  const out = new Set([...returnWaybills(query)].filter(id => allowedIds.has(id)));
  const key = referenceKey(query);
  const ids = claims?.disputedIds.has(key) ? [] : originalIds.get(key) ?? [];
  const selected = ids.length === 1 ? ids : ids.filter(id => id === String(query).trim());
  // Keep an independently matched ID even when shipment ownership is unresolved.
  const selectedOrders = new Set(selected);
  if (!unresolved(query)) for (const order of orderWaybills(query)) selectedOrders.add(order);
  // Actual return-side original tracking outranks a contact-based candidate.
  for (const order of selected) {
   const waybills = originalWaybills.get(order);
   if (waybills?.size !== 1) continue;
   const [waybill] = waybills;
   if (unresolved(waybill) || orderWaybills(waybill).size !== 1) continue;
   for (const id of returnWaybills(waybill)) if (allowedIds.has(id)) out.add(id);
  }
  if (!out.size) addOrderCandidates(selectedOrders, allowedIds, rawRows, out);
  return out;
 }
 function phoneCandidates(token, allowedIds, rawRows) {
  const out = new Set();
  for (const row of returns.byKey.get(token) ?? []) {
   if (allowedIds.has(row.id) && contactKeys(returns.byId.get(row.id)).phones.size === 1)
    out.add(row.id);
  }
  const ordersWithPhone = new Set((orders?.byKey.get(token) ?? []).map(row => row.id));
  addOrderCandidates(ordersWithPhone, allowedIds, rawRows, out);
  return out;
 }
 return { candidates, phoneCandidates, matchesOriginalIdentifier };
}
