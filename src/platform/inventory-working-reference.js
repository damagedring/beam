// Scoped scanner baseline: no workbook, demand, mappings, or unrelated scope.
const text = (value, limit) => typeof value === 'string' && value.isWellFormed() && value.length <= limit;

export function decodeInventoryWorkingReference(value) {
  if (value?.version !== 1 || !Array.isArray(value.rows) || !value.rows.length ||
      value.rows.length > 200000) return null;
  const rows = [];
  for (const row of value.rows) {
    if (!row || !text(row.sku, 200) || !text(row.barcode, 200) || !(row.sku || row.barcode) ||
        !text(row.name, 1000) || !row.name || !text(row.brand, 1000) ||
        !Number.isSafeInteger(row.qty) || row.qty < 0) return null;
    const { sku, barcode, name, brand, qty } = row;
    rows.push({ sku, barcode, name, brand, qty });
  }
  return { version: /** @type {const} */ (1), rows };
}
export async function inventoryWorkingReferenceDigest(reference) {
  const parsed=decodeInventoryWorkingReference(reference);
  if(!parsed)return null;
  const bytes=new TextEncoder().encode(JSON.stringify(['beam-inventory-working-reference-v1',parsed]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function managedInventoryReferenceMatchesArchive(reference,archive) {
  const parsed=decodeInventoryWorkingReference(reference);
  if(!parsed||archive?.version!==4||!Array.isArray(archive.items))return false;
  const expected=new Map();
  for(const row of parsed.rows){
    const key=JSON.stringify([row.sku,row.barcode]);
    if(expected.has(key))return false;
    expected.set(key,row);
  }
  for(const item of archive.items){
    if(!Array.isArray(item)||item.length!==6)return false;
    if(item[5]==='unknown'){if(item[3]!==0)return false;continue;}
    const key=JSON.stringify(item.slice(0,2)),row=expected.get(key);
    if(!row||row.name!==item[2]||row.qty!==item[3])return false;
    expected.delete(key);
  }
  return expected.size===0;
}
