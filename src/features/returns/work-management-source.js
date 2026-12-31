import { eventCode, getIndex, masterInfo, units } from '../../domain/reconcile.js';
import { externalOrderId } from './work-folder-reference.js';
import { intakeItemType } from './intake-model.js';
import { validateReturnsWorkSession } from './work-session-codec.js';

const text = value => typeof value === 'string' ? value.trim() : '';
const unique = values => [...new Set(values.map(text).filter(Boolean))];
const one = values => { const options = unique(values); return options.length === 1 ? options[0] : ''; };

function observedOrigins(sheet) {
  const origins = new Map();
  for (const item of sheet.audit ?? []) {
    if (!['스캔', '수동 입력', '혼입 유일 후보 자동 배정'].includes(item.action)) continue;
    for (const e of item.events) {
      const origin = e.holdOrigin || e.receipt || (item.action === '혼입 유일 후보 자동 배정' ? '' : item.receipt);
      if (e.id && origin && !origins.has(e.id)) origins.set(e.id, origin);
    }
  }
  return origins;
}

function extractPart(sheet, data, ix, savedAt, external) {
  if (sheet.searchMode === 'b2c') return null;
  const batch = text(sheet.currentBatch), observations = [], origins = observedOrigins(sheet);
  const physicalRows = [...sheet.scans.map(e => [e, false]), ...(sheet.pending ?? []).map(e => [e, true])];
  for (const [e, pending] of physicalRows) {
    if (batch && e.batch && e.batch !== batch) continue;
    const assigned = pending ? '' : text(e.receipt), observed = origins.get(e.id) || text(e.holdOrigin);
    if (ix.returnChannels.get(assigned || observed) === 'b2c') continue;
    if (!batch || !text(e.id)) throw Error('A work sheet has scans without a stable identity');
    const sku = masterInfo(data, e).sku, code = eventCode(e);
    const product = e.kind==='sku' ? ix.skuBySku.get(code) : ix.skuByBarcode.get(code);
    const catalog = product ?? (sku ? ix.skuBySku.get(sku) : null) ?? [];
    const types = new Set(catalog.map(r => intakeItemType(r.intakeItemType)).filter(Boolean));
    const packaging = types.size === 1 && types.has('packaging') && unique(catalog.map(r => r.sku)).length <= 1;
    const order = ix.rawByReceipt.get(observed || assigned) ?? [];
    observations.push({
      id:e.id,...(e.entries?{entries:e.entries}:{}),...(e.grade?{grade:e.grade}:{}), at:e.at, batch, code, sku, barcode:one(catalog.map(r=>r.barcode)), qty:units(e), pending,
      packaging, observedAsn:observed, assignedAsn:assigned, box:text(e.boxLabel),
      ...(external(observed)?{observedExternalId:external(observed)}:{}),
      ...(external(assigned)?{assignedExternalId:external(assigned)}:{}),
      store:one(order.map(r=>r.seller||r.company)) || text(sheet.storeSelection?.name || sheet.store),
      storeCode:one(order.map(r=>r.storeCode)),
      waybill:observed ? one(order.map(r=>r.returnTracking)) : '',
    });
  }
  if (!observations.length) return null;
  const lastScanAt=observations.reduce((last,e)=>Date.parse(e.at)>Date.parse(last)?e.at:last,observations[0].at);
  return {
    batch, ...(sheet.workName||sheet.workWaybill?{link:{mode:'B2B',label:text(sheet.workName)||one(observations.map(e=>e.store)),workName:text(sheet.workName),workWaybill:text(sheet.workWaybill)}}:{}),
    number:sheet.workNumber ?? null, savedAt:text(savedAt), lastScanAt,
    stores:unique(observations.map(e=>e.store)), waybills:unique(observations.map(e=>e.waybill)),
    asns:unique(observations.flatMap(e=>[e.observedAsn,e.assignedAsn])),
    scanUnits:observations.reduce((n,e)=>n+e.qty,0), observations,
  };
}

export function savedReturnWork(state, validateSheets) {
  validateReturnsWorkSession(state, { preserveIndex:true });
  validateSheets(state);
  const ix = getIndex(state.data), externalByReceipt=new Map();
  const external=asn=>{
    if(!asn)return '';
    if(!externalByReceipt.has(asn))externalByReceipt.set(asn,externalOrderId(ix.rawByReceipt.get(asn)??[]));
    return externalByReceipt.get(asn);
  };
  const parts=[state,...(state.workSheets ?? [])].map(w=>{
    if (w!==state) validateReturnsWorkSession({...w,version:1,data:{raw:[],sku:[],loc:[]}},{preserveIndex:true});
    return extractPart(w,state.data,ix,state.savedAt,external);
  }).filter(Boolean);
  const scanned=new Set(parts.flatMap(part=>part.observations.map(event=>event.sku).filter(Boolean)));
  for(const part of parts)part.reference=part.asns.flatMap(asn=>
    unique((ix.rawByReceipt.get(asn)??[]).map(row=>row.sku)).filter(sku=>scanned.has(sku)).map(sku=>({asn,sku})));
  return parts;
}

export function createReturnWorkReader({ workDelta, recoveryScope }) {
  const fromState = state => savedReturnWork(state, workDelta.validateWorkSheets);
  return {
    fromState,
    async fromFile(file) {
      if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > 50e6) throw Error('Invalid Beam work file size');
      const backup=JSON.parse(await file.text());
      const work=backup?.format==='logistics-work-delta'
        ? workDelta.finalizeRestore(await workDelta.prepareRestore(backup))
        : backup;
      return fromState(work);
    },
    fromRecovery(snapshot) {
      if (!recoveryScope) throw Error('Returns recovery scope not connected');
      // Prepare without applying; the active Returns work and its recovery remain untouched.
      return fromState(recoveryScope.prepareRestore(snapshot).candidate);
    },
  };
}
