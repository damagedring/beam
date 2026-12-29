import { trackingKey, trackingNumericCore } from '../../domain/search-keys.js';

export const intakeRetentionMs = 30 * 86_400_000;
export const intakeWaybill = printable => trackingNumericCore(printable) || trackingKey(printable);

export function intakeItemType(value) {
  const type = String(value ?? '').trim().normalize('NFKC').toUpperCase();
  if (type === 'PRODUCT' || type === '상품') return 'product';
  if (type === 'PACKAGING' || type === '포장재' || type === 'AUXILIARY' || type === '부자재') return 'packaging';
  return '';
}

export function makeIntakeCatalog(rows) {
  const sku = new Map(), barcode = new Map(), owners = new Map();
  const add = (map, key, value) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  };
  for (const row of rows) {
    const type = intakeItemType(row.intakeItemType);
    add(sku, row.sku, type);
    add(barcode, row.barcode, type);
    if (row.sku) add(owners, row.barcode, row.sku);
  }
  return { sku, barcode, owners };
}

export function makeIntakePlan(receipt, waybill, rows, catalog) {
  const scannable = new Map(), packageCodes = new Set(), identity = new Map(), itemTypes = new Map();
  const products = new Map(), aliases = new Map(), packageAliases = new Set();
  let expected = 0;
  for (const row of rows) {
    if (!Number.isSafeInteger(row.qty) || row.qty < 0) return { status: 'mapping' };
    if (!row.qty) continue;
    if (row.returnTracking && intakeWaybill(row.returnTracking) !== waybill) return { status: 'mixed' };
    // SKU is authoritative. Barcode fallback is only for an ASN row with no SKU.
    const types = row.sku ? catalog.sku.get(row.sku) : catalog.barcode.get(row.barcode);
    const explicit = String(row.intakeItemType ?? '').trim();
    const type = explicit ? intakeItemType(explicit) : types?.size === 1 ? types.values().next().value : '';
    const owners = catalog.owners.get(row.barcode);
    if (!type || owners?.size > 1 || (row.sku && owners?.size && !owners.has(row.sku))) return { status: 'mapping' };
    const code = row.barcode, item = row.sku || owners?.values().next().value;
    if (item && itemTypes.has(item) && itemTypes.get(item) !== type) return { status: 'mapping' };
    if (item) itemTypes.set(item, type);
    if (type === 'packaging') {
      if (code) packageCodes.add(code);
      if (item) packageAliases.add(item);
      continue;
    }
    if (!code || intakeWaybill(code) === waybill || !Number.isSafeInteger(expected += row.qty)) return { status: 'mapping' };
    const previous = identity.get(code);
    if (previous && item && previous !== item) return { status: 'mapping' };
    if (item) identity.set(code, item);
    scannable.set(code, (scannable.get(code) || 0) + row.qty);
    if (!products.has(code)) products.set(code, { code, sku: item || '', name: row.name || '', brand: row.brand || '' });
    if (item) aliases.set(item, aliases.has(item) && aliases.get(item) !== code ? null : code);
  }
  if (!expected) return { status: 'empty' };
  for (const code of packageCodes) if (scannable.has(code)) return { status: 'mapping' };
  const signature = JSON.stringify([...scannable].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([code, count]) => [code, identity.get(code) || '', count]));
  return { status: 'ready', receipt, waybill, scannable, packageCodes, expected, signature, products, aliases, packageAliases };
}

export function applyIntakeScan(previous, plan, code, when) {
  if (previous?.signature !== undefined && previous.signature !== plan.signature) return { status: 'changed' };
  if (previous?.recorded === plan.expected) return { status: 'complete' };
  const expected = plan.scannable.get(code);
  if (!expected) return { status: plan.packageCodes.has(code) ? 'packaging' : 'unknown' };
  const counts = new Map(previous?.counts || []), count = counts.get(code) || 0;
  if (count >= expected) return { status: 'excess' };
  counts.set(code, count + 1);
  const recorded = (previous?.recorded || 0) + 1;
  const record = {
    signature: plan.signature, receipt: plan.receipt, waybill: plan.waybill,
    expected: plan.expected, recorded, counts: [...counts],
    startedAt: previous?.startedAt || when.at, at: when.at, timezone: when.timezone,
  };
  return { status: 'recorded', record, event: { code, at: when.at, timezone: when.timezone, sequence: recorded } };
}

// Keep canonical barcode event keys and signatures compatible with saved records.
export function resolveIntakeScan(plan, value) {
  const barcode = plan.scannable.has(value);
  const sku = plan.aliases.get(value);
  const packaging = plan.packageCodes.has(value) || plan.packageAliases.has(value);
  if (sku === null || (barcode && sku && sku !== value) || (packaging && (barcode || sku))) {
    return { status: 'ambiguous' };
  }
  if (packaging) return { status: 'packaging' };
  return { status: 'resolved', code: sku || value };
}

export function intakeRecordMatches(plan, record) {
  return !!record && record.expected === plan.expected && record.signature === plan.signature &&
    record.receipt === plan.receipt && record.waybill === plan.waybill;
}

export function recoverIntakePlan(record, snapshot) {
  if (snapshot?.status !== 'ready') return null;
  const scannable = new Map(), aliases = new Map();
  for (const [code, item] of snapshot.products) {
    scannable.set(code, item.expected);
    if (item.sku) aliases.set(item.sku, aliases.has(item.sku) && aliases.get(item.sku) !== code ? null : code);
  }
  return {
    status: 'ready', receipt: record.receipt, waybill: record.waybill, label: record.waybill,
    expected: record.expected, signature: record.signature, scannable, aliases, products: snapshot.products,
    packageCodes: snapshot.packageCodes, packageAliases: snapshot.packageAliases,
  };
}

// Both the wheel and the reduced history timestamp use the viewing device's local date.
// Individual evidence timestamps still use the timezone saved with each scan.
export function intakeLocalDay(value) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}
