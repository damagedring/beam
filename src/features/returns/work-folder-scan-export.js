import { workFolderScanWorkbook } from '../../export/physical-returns-xlsx.js';

import {externalOrderId} from './work-folder-reference.js';

// An older saved folder may lack captured external IDs. Match only the same
// stored ASN and store in the current RAW; a missing ID is never the ASN itself.
function externalIds(event, byReceipt, lookups) {
  const lookup=asn=>{
    if(!asn||!(event.storeCode||event.store))return '';
    const key=JSON.stringify([asn,event.storeCode,event.store]);
    if(!lookups.has(key))lookups.set(key,externalOrderId((byReceipt.get(asn)??[]).filter(row=>
      event.storeCode ? row.storeCode===event.storeCode : (row.seller||row.company)===event.store)));
    return lookups.get(key);
  };
  return [event.observedExternalId||lookup(event.observedAsn),event.assignedExternalId||lookup(event.assignedAsn)];
}

export function summarizeWorkOrderIds(selection, byReceipt) {
  const grouped=new Map(selection.batches.map((batch,index)=>[batch,{batch,number:index+1,ids:new Set()}]));
  const externalByScan=new Map(), lookups=new Map();
  for(const event of selection.observations){
    const external=externalIds(event,byReceipt,lookups);
    externalByScan.set(event.id,external);
    for(const id of external)if(id)grouped.get(event.batch).ids.add(id);
  }
  return {works:[...grouped.values()],externalByScan};
}

export function exportWorkFolderScans(selection, decisions, result, scope, cartons, layout, english) {
  const unresolved=new Set(result.unresolved.map(row=>row.id));
  const totals=new Map(), evidence=[], mix=[];
  const workNumbers=new Map(scope.works.map(work=>[work.batch,work.number]));
  const evidenceById=new Map();
  for(const e of selection.observations){
    const d=decisions.get(e.id), excluded=e.packaging||d?.include===false;
    const state=excluded?'Excluded':unresolved.has(e.id)?'Unreviewed':'Reviewed';
    const sku=result.accepted.get(e.id)??e.sku??'';
    const barcode=sku===e.sku?e.barcode:'';
    const [observedId,assignedId]=scope.externalByScan.get(e.id);
    const row=[workNumbers.get(e.batch), observedId, assignedId, e.physicalWaybill || d?.waybill || '', e.box,
      e.at, e.id, e.sourceScanId, e.code, sku, e.qty, state, e.observedAsn, e.assignedAsn, e.waybill];
    evidence.push(row);
    evidenceById.set(e.id,{e,row});
    if(state!=='Unreviewed')continue;
    const store=d?.store??e.store, storeCode=d?.storeCode??e.storeCode, waybill=e.physicalWaybill||d?.waybill||'';
    // Keep unknown SKU scans separated by scanned code without treating it as an SKU.
    const key=JSON.stringify([store,storeCode,waybill,sku,sku?'':e.code]);
    const line=totals.get(key)??{store,storeCode,waybill,sku,barcode,qty:0,scannedCode:sku?'':e.code};
    if(line.barcode!==barcode)line.barcode='';
    line.qty+=e.qty;
    totals.set(key,line);
  }
  for(const carton of cartons){
    for(const entry of carton.entries){
      const match=evidenceById.get(entry.id);
      if(!match)continue;
      const {e,row}=match;
      mix.push([row[0],carton.waybill,carton.outerBox,carton.label,carton.labeledSku,carton.markedQty,
        row[6],e.code,row[9],entry.qty,carton.confirmed?'Recorded':'Unreviewed']);
    }
  }
  const workRows=scope.works.flatMap(({number,ids})=>ids.size
    ? [...ids].sort().map(id=>[number,id]) : [[number,'']]);
  return workFolderScanWorkbook({lines:[...result.lines,...totals.values()],layout,workRows,evidence,mix,english});
}
