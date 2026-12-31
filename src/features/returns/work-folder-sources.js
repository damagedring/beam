import { getIndex } from '../../domain/reconcile.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { physicalGradeSheets, physicalWaybill } from './physical-count-model.js';
import { createPhysicalCountStore, scopedPhysicalCountKey } from './physical-count-store.js';

export function fieldProductBarcodes(r,index) {
  const unique=values=>{const set=new Set(values.filter(Boolean));return set.size===1?[...set][0]:'';};
  const aliasesBySku=new Map(), relevantSkus=new Set([
    ...(r.legacyReference?.rows??[]).map(row=>row.sku),...r.events.map(event=>event.sku),
  ].filter(Boolean));
  const ambiguous=new Set();
  for (const [barcode,sku] of r.legacyCodes??[]) {
    const aliases=aliasesBySku.get(sku)??[];
    aliases.push(barcode);aliasesBySku.set(sku,aliases);
    if ((index.skuByBarcode.get(barcode)??[]).some(row=>row.sku!==sku)||
      (index.skuBySku.get(barcode)??[]).some(row=>row.sku!==sku))ambiguous.add(sku);
  }
  return new Map([...relevantSkus].map(sku=>{
    const barcode=unique([...(aliasesBySku.get(sku)??[]),
      ...(index.skuBySku.get(sku)??[]).map(item=>item.barcode)]);
    return [sku,ambiguous.has(sku)||(index.skuByBarcode.get(barcode)??[]).some(row=>row.sku!==sku)?'':barcode];
  }));
}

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
    const barcodeBySku=r.fieldInspection||r.untracked?fieldProductBarcodes(r,index):null;
    const observations=r.events.map(e=>({
      id:e.id,...(e.entries?{entries:e.entries}:{}), ...(e.source ? {sourceScanId:e.source} : {}),
      batch, sku:e.sku, code:e.code, at:e.at, qty:e.qty, store:r.store,
      storeCode:unique(codes.get(r.store)??[]), physicalWaybill:r.waybill,
      barcode:barcodeBySku?(barcodeBySku.get(e.sku)??''):unique((index.skuBySku.get(e.sku)??[]).map(item=>item.barcode)),
      physicalGrade:e.grade&&grades.get(e.grade)?{code:e.grade,reason:unique(reasons.get(e.grade)??[]),condition:grades.get(e.grade),qty:e.qty}:null,
    }));
    return {batch,observations,...(r.key&&r.revision?{blindCheck:{batch,store:r.store,waybill:r.waybill,recordKey:r.key,revision:r.revision,reference:r.legacyReference??null,
      ...(r.untracked?{untracked:true}:{}),...(r.fieldInspection?{fieldInspection:true}:{}),...(barcodeBySku?{productBarcodes:[...barcodeBySku].filter(([,barcode])=>barcode)}:{}),...(r.operatorName?{operatorName:r.operatorName}:{})}}:{}),stores:[r.store],waybills:r.untracked?[]:[r.waybill],asns:[],lastScanAt:r.finishedAt,
      scanUnits:observations.reduce((sum,e)=>sum+e.qty,0)};
  });
}

export async function readFinishedCounts(data, workspaceId=defaultInspectionWorkspace) {
  return finishedCountParts(data, await createPhysicalCountStore(workspaceId).list(record => !!record.finishedAt), workspaceId);
}

function blindBatchWaybill(batch, workspace) {
  if (workspace===defaultInspectionWorkspace)
    return batch.startsWith('physical-return:')?batch.slice('physical-return:'.length):null;
  if(!batch.startsWith('physical-return-scoped:'))return null;
  try{
    const pair=JSON.parse(batch.slice('physical-return-scoped:'.length));
    return pair.length===2&&pair[0]===workspace&&typeof pair[1]==='string'?pair[1]:null;
  }catch{return null;}
}

// Resolve only selected Blind batches. Keep the filed evidence unchanged, and
// bind all current reports to the exact immutable effective correction.
export async function currentBlindFolderParts(data, workspace, batches) {
  const source=createPhysicalCountStore(workspace), records=[], versions=[];
  for(const batch of batches){
    const waybill=blindBatchWaybill(batch,workspace);
    if(!waybill||physicalWaybill(waybill)!==waybill)continue;
    const key=scopedPhysicalCountKey(waybill,workspace), record=await source.read(key);
    if(!record?.finishedAt||record.key===key)continue;
    records.push(record);
    versions.push([batch,record.key,record.revision]);
  }
  return {parts:finishedCountParts(data,records,workspace),revision:JSON.stringify(versions)};
}
