import { mergeProductBrands } from '../../domain/product-identity.js';
import { beamInitialKey } from '../../domain/search-keys.js';
import { intakeItemType, intakeWaybill } from './intake-model.js';

// Codes are local labels for actual condition; the sender's ASN is never used to assign them.
export function physicalGradeSheets(record) {
  const sheets = new Map((record.gradeSheets ?? []).map(sheet => [sheet.code, sheet]));
  for (const event of record.events) {
    if (event.grade && !sheets.has(event.grade)) sheets.set(event.grade, {code:event.grade, condition:''});
  }
  return [...sheets.values()];
}
export const physicalGrade = value => String(value ?? '').trim().slice(0, 40);
export const physicalWaybill = value => {
  const raw = String(value ?? '').trim();
  return raw.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(raw) ? intakeWaybill(raw) : '';
};
export const physicalCountKey = waybill => 'physical-return-v1:' + waybill;
export function newPhysicalCount(waybill, store) {
  return { key: physicalCountKey(waybill), version: 1, revision: 0, waybill, store, events: [], finishedAt: null };
}
export function physicalProduct(code, index, correctedSku='') {
  const lookup=(barcodes,skus)=>correctedSku ? skus?.get(correctedSku)??[] :
    [...(barcodes?.get(code)??[]),...(skus?.get(code)??[])];
  const catalog=lookup(index.skuByBarcode,index.skuBySku);
  const raw=lookup(index.rawByBarcode,index.rawBySku);
  const candidates=catalog.length?catalog:raw;
  const types=new Set(candidates.map(row=>intakeItemType(row.intakeItemType)).filter(Boolean));
  const skus=new Set(candidates.map(row=>row.sku).filter(Boolean));
  if(types.size===1&&types.has('packaging')&&skus.size<=1)return {packaging:true,sku:''};
  const sku=skus.size===1&&types.size<=1?[...skus][0]:'';
  if(!sku)return {packaging:false,sku:''};
  const one=(rows,key)=>{const values=new Set(rows.map(row=>row[key]).filter(Boolean));return values.size===1?[...values][0]:'';};
  const sameRaw=raw.filter(row=>row.sku===sku);
  const name=one(candidates,'name')||(!candidates.some(row=>row.name)&&one(sameRaw,'name'));
  const barcode=one(candidates,'barcode')||(!candidates.some(row=>row.barcode)&&one(sameRaw,'barcode'));
  const brand=mergeProductBrands(candidates.map(row=>row.brand));
  const mappedBrand=brand===''?mergeProductBrands(sameRaw.map(row=>row.brand)):brand;
  return {packaging:false,sku,...(name?{name}:{}),...(barcode?{barcode}:{}),...(mappedBrand?{brand:mappedBrand}:{})};
}
export function appendPhysicalEvents(record, entries) {
  const source = new Set(record.events.map(e => e.source).filter(Boolean));
  const added = [];
  for (const e of entries) {
    if (e.source && source.has(e.source)) continue;
    if (e.source) source.add(e.source);
    added.push(e);
  }
  return added.length ? { ...record, events: [...record.events, ...added] } : record;
}
// Correct a quantity without losing the provenance or identity of its remaining units.
export function correctPhysicalAllocations(events, ids, {sku, grade, qty}, makeId) {
  const selected = new Set(ids);
  let remaining = qty;
  return events.flatMap(event => {
    if (!selected.has(event.id) || !remaining) return [event];
    const applied = Math.min(event.qty, remaining);
    remaining -= applied;
    const corrected = {...event, sku, grade, qty:applied};
    if (applied === event.qty) return [corrected];
    return [corrected, {...event, id:makeId(), qty:event.qty-applied}];
  });
}
export function summarizePhysicalCount(record) {
  const groups = new Map();
  let total = 0, review = 0;
  for (const e of record.events) {
    total += e.qty;
    const key = JSON.stringify([e.sku, e.grade, e.sku ? '' : e.code]);
    if (!e.sku || !e.grade) review += e.qty;
    const row = groups.get(key) ?? { sku: e.sku, grade: e.grade, code: e.code, qty: 0, ids: [] };
    row.qty += e.qty;
    row.ids.push(e.id);
    groups.set(key, row);
  }
  return { rows: [...groups.values()], total, review };
}
export function physicalExportRows(records) {
  return records.flatMap(r => {
    if (!r.finishedAt) return [];
    const { rows, review } = summarizePhysicalCount(r);
    if (review || !rows.length) throw Error('Incomplete physical return');
    return rows.map(e => [r.store, r.waybill, e.sku, e.grade, e.qty]);
  });
}

export function physicalReturnOrderLines(records, index) {
  const unique = values => { const keys=[...new Set(values.filter(Boolean))];return keys.length===1?keys[0]:''; };
  const storeCodes=new Map(), reasons=new Map();
  for(const row of index.raw){
    if(row.returnReasonCode&&row.returnReason){
      const values=reasons.get(row.returnReasonCode)??new Set();values.add(row.returnReason);reasons.set(row.returnReasonCode,values);
    }
    const store=row.seller||row.company;
    if(!store||!row.storeCode)continue;
    const codes=storeCodes.get(store)??new Set();codes.add(row.storeCode);storeCodes.set(store,codes);
  }
  return records.flatMap(r=>{
    if(!r.finishedAt)return [];
    const status=new Map(physicalGradeSheets(r).map(sheet=>[sheet.code,sheet.condition]));
    return physicalExportRows([r]).map(([store,waybill,sku,returnReasonCode,qty])=>({
      store,storeCode:unique([...(storeCodes.get(store)??[])]),waybill,sku,returnReasonCode,qty,
      expectedInventoryStatus:status.get(returnReasonCode)||'',returnReason:unique([...(reasons.get(returnReasonCode)??[])]),
      barcode:unique((index.skuBySku.get(sku)??[]).map(row=>row.barcode)),
    }));
  });
}

const storeKey = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu,'');
export function suggestedPhysicalStores(stores, value) {
  const key = storeKey(value), initials = beamInitialKey(value, true);
  if (!key) return [];
  return stores.map(name => {
    const candidate = storeKey(name);
    return { name, rank: candidate === key ? 0 : candidate.startsWith(key) ? 1 :
      candidate.includes(key) || initials && beamInitialKey(name).includes(initials) ? 2 : 3 };
  }).filter(x => x.rank < 3).sort((a,b) => a.rank-b.rank || a.name.localeCompare(b.name,'ko')).slice(0,8).map(x => x.name);
}
