import {legacyReturnWorkbookRowLimit} from '../../domain/legacy-return-limits.js';
// Historical reference is read-only. It is not a physical scan or a completion.
export function compareLegacyChecks(reference, observations) {
  const expected = new Map();
  const scanned = new Map();
  let unresolvedUnits = 0;
  const add = (a, b) => {
    if (!Number.isSafeInteger(b) || b < 0 || !Number.isSafeInteger(a + b))
      throw new RangeError('Invalid unit count.');
    return a + b;
  };
  for (const {sku, checked, source, name} of reference) {
    if (typeof sku !== 'string' || !sku.trim() || sku !== sku.trim() ||
        expected.has(sku) || !source)
      throw new Error('One confirmed historical row per SKU and source is required.');
    expected.set(sku, {expected:checked === null ? null : add(0, checked), source, name});
  }
  for (const {sku, qty} of observations) {
    if (!sku) unresolvedUnits = add(unresolvedUnits, qty);
    else scanned.set(sku, add(scanned.get(sku) ?? 0, qty));
  }
  const rows = [...new Set([...expected.keys(), ...scanned.keys()])].map(sku => {
    const previous = expected.get(sku);
    const actual = scanned.get(sku) ?? 0;
    const planned = previous?.expected ?? null;
    return {sku, ...(previous?.name?{name:previous.name}:{}), planned, actual, delta:planned === null ? null : actual - planned, source:previous?.source ?? null};
  });
  return {rows, unresolvedUnits};
}

export function validLegacyReference(ref) {
  if(!ref || typeof ref.file!=='string'||!ref.file||ref.file.length>255||
    !Array.isArray(ref.rows)||ref.rows.length<1||ref.rows.length>legacyReturnWorkbookRowLimit||
    !ref.rows.some(r=>r?.checked!==null))return false;
  const safeOrderField=value=>typeof value==='string'&&value.length>0&&value.length<=120&&value.trim()===value&&
    value.isWellFormed()&&!/[\u0000-\u001f\u007f]/u.test(value);
  if(ref.order!==undefined&&(!ref.order||!safeOrderField(ref.order.id)||!safeOrderField(ref.order.grade)))return false;
  try {
    if(!ref.rows.every(r=>r&&typeof r.source==='string'&&r.source.length<=80&&(r.name===undefined||typeof r.name==='string'&&r.name.length>0&&r.name.length<=512&&
      r.name.isWellFormed()&&r.name.trim()===r.name&&!/[\u0000-\u001f\u007f]/u.test(r.name))))return false;
    compareLegacyChecks(ref.rows,[]);
    return true;
  } catch {return false;}
}
