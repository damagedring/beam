import { key, matches } from '../../domain/reconcile.js';

// Rank observed products by how evenly they distinguish the current ASN choices.
export function suggestExpectedProducts(raw, receiptIds, entered = [], limit = 2) {
  const eligibleReceipts = new Set(receiptIds);
  if (eligibleReceipts.size < 2) return [];
  const index = new Map(), proposals = new Set();
  for (const row of raw) {
    if (!eligibleReceipts.has(row.receipt)) continue;
    if (row.qty > 0 && (row.barcode || row.sku)) proposals.add(row.barcode || row.sku);
    for (const code of new Set([row.barcode, row.sku].filter(Boolean))) {
      if (!index.has(code)) index.set(code, []);
      index.get(code).push(row);
    }
  }
  const ranked = [];
  for (const code of proposals) {
    const candidates = index.get(code) || [];
    const receipts = new Set(candidates.map(row => row.receipt));
    if (!receipts.size || receipts.size === eligibleReceipts.size) continue;
    if (entered.some(event => candidates.some(row => matches(row, event)))) continue;
    const perReceipt = new Map();
    for (const row of candidates) {
      if (!perReceipt.has(row.receipt)) perReceipt.set(row.receipt, new Set());
      perReceipt.get(row.receipt).add(key(row));
    }
    if ([...perReceipt.values()].some(keys => keys.size > 1)) continue;
    const skus = [...new Set(candidates.map(row => row.sku).filter(Boolean))];
    const names = [...new Set(candidates.map(row => row.name).filter(Boolean))];
    if (skus.length > 1 || names.length > 1) continue;
    const count = receipts.size;
    ranked.push({ code, sku: skus[0] || '', name: names[0] || '',
      score: count * (eligibleReceipts.size - count), membership: [...receipts].sort().join('\u001f') });
  }
  ranked.sort((first, second) => second.score - first.score || first.code.localeCompare(second.code, 'en'));
  const result = [], seen = new Set();
  for (const item of ranked) {
    if (seen.has(item.membership)) continue;
    seen.add(item.membership);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}
