import { getIndex } from '../../domain/reconcile.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { physicalGradeSheets } from './physical-count-model.js';
import { createPhysicalCountStore } from './physical-count-store.js';

export function finishedCountParts(data, records, workspaceId=defaultInspectionWorkspace) {
  const index=getIndex(data), codes=new Map(), reasons=new Map();
  const unique=values=>{const set=new Set(values.filter(Boolean));return set.size===1?[...set][0]:'';};
  function add(map,key,value) {
    if(!key||!value)return;
    const values=map.get(key)??[]; values.push(value);map.set(key,values);
  }
  for(const r of data.raw){
    add(codes,r.seller||r.company,r.storeCode);
    add(reasons,r.returnReasonCode,r.returnReason);
  }
  return records.filter(r=>r.finishedAt&&r.events.length).map(r=>{
    const batch=workspaceId===defaultInspectionWorkspace ? 'physical-return:'+r.waybill :
      'physical-return-scoped:'+JSON.stringify([workspaceId,r.waybill]);
    const grades=new Map(physicalGradeSheets(r).map(g=>[g.code,g.condition]));
    const observations=r.events.map(e=>({
      id:e.id, ...(e.source ? {sourceScanId:e.source} : {}),
      batch, sku:e.sku, code:e.code, at:e.at, qty:e.qty, store:r.store,
      storeCode:unique(codes.get(r.store)??[]), physicalWaybill:r.waybill,
      barcode:unique((index.skuBySku.get(e.sku)??[]).map(item=>item.barcode)),
      physicalGrade:e.grade&&grades.get(e.grade)?{code:e.grade,reason:unique(reasons.get(e.grade)??[]),condition:grades.get(e.grade),qty:e.qty}:null,
    }));
    return {batch,observations,stores:[r.store],waybills:[r.waybill],asns:[],lastScanAt:r.finishedAt,
      scanUnits:observations.reduce((sum,e)=>sum+e.qty,0)};
  });
}

export async function readFinishedCounts(data, workspaceId=defaultInspectionWorkspace) {
  return finishedCountParts(data, await createPhysicalCountStore(workspaceId).list(record => !!record.finishedAt), workspaceId);
}
