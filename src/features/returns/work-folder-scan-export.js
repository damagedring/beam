import { workFolderScanWorkbook } from '../../export/physical-returns-xlsx.js';

import { externalOrderId } from './work-folder-reference.js';
import { reviewReturnWork } from './work-management.js';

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
  const links=new Map(selection.workLinks??[]);
  const grouped=new Map(selection.batches.map((batch,index)=>[batch,{batch,number:index+1,ids:new Set(),
    workName:links.get(batch)?.workName||'',workWaybill:links.get(batch)?.workWaybill||''}]));
  const externalByScan=new Map(), lookups=new Map();
  for(const event of selection.observations){
    const external=externalIds(event,byReceipt,lookups);
    externalByScan.set(event.id,external);
    for(const id of external)if(id)grouped.get(event.batch).ids.add(id);
  }
  return {works:[...grouped.values()],externalByScan};
}

// The export reads the connected product master. Do not change the saved scan
// or override a manually reviewed SKU (including graded physical records).
export function projectDraftCatalog(selection, decisions, {sku:catalog,skuByBarcode,skuBySku,catalogBarcodes}) {
  const matchByCode=new Map();
  function match(code) {
    const hits=skuByBarcode.get(code)??[], candidates=new Set(hits.map(row=>row.sku).filter(Boolean));
    if(hits.length){
      if(skuBySku.has(code))candidates.add(code);
      return candidates.size===1&&hits.every(row=>row.sku) ? {sku:[...candidates][0],barcode:code} : {sku:'',barcode:code};
    }
    if(skuBySku.has(code))return {sku:code,barcode:catalogBarcodes.get(code)??''};
    return null;
  }
  return {...selection,observations:selection.observations.map(scan=>{
    if(decisions.get(scan.id)?.sku||scan.physicalGrade&&scan.sku)return scan;
    if(!matchByCode.has(scan.code))matchByCode.set(scan.code,match(scan.code));
    const identity=matchByCode.get(scan.code);
    // With a master connected, an old SKU is evidence, not a current match.
    return identity ? {...scan,...identity} : catalog.length ? {...scan,sku:''} : scan;
  })};
}

export function projectWorkFolderScans(source, decisions, scope, {layout,index}) {
  const selection=projectDraftCatalog(source,decisions,index);
  const result=reviewReturnWork(selection,decisions,{requireStoreCode:Number.isInteger(layout?.columns?.storeCode)});
  const unresolved=new Set(result.unresolved.map(row=>row.id));
  const totals=new Map(), evidence=[];
  const workNumbers=new Map(scope.works.map(work=>[work.batch,work.number]));
  for(const [i,e] of selection.observations.entries()){
    const d=decisions.get(e.id), excluded=e.packaging||d?.include===false;
    const state=excluded?'Excluded':unresolved.has(e.id)?'Unreviewed':'Reviewed';
    const sku=result.accepted.get(e.id)??e.sku??'';
    const barcode=sku===e.sku?e.barcode:'';
    const [observedId,assignedId]=scope.externalByScan.get(e.id);
    const row=[workNumbers.get(e.batch), observedId, assignedId, e.physicalWaybill || d?.waybill || '', e.box,
      e.at, e.id, e.sourceScanId, e.code, sku, e.qty, state, e.observedAsn, e.assignedAsn, e.waybill, source.observations[i].sku];
    evidence.push(row);
    if(state!=='Unreviewed')continue;
    const store=d?.store??e.store, storeCode=d?.storeCode??e.storeCode, waybill=e.physicalWaybill||d?.waybill||'';
    // Keep unknown SKU scans separated by scanned code without treating it as an SKU.
    const key=JSON.stringify([store,storeCode,waybill,sku,sku?'':e.code]);
    const line=totals.get(key)??{store,storeCode,waybill,sku,barcode,qty:0,scannedCode:sku?'':e.code};
    if(line.barcode!==barcode)line.barcode='';
    line.qty+=e.qty;
    totals.set(key,line);
  }
  return {lines:[...result.lines,...totals.values()],evidence};
}

export function exportWorkFolderScans(source, decisions, scope, cartons, {layout,english,index}) {
  const {lines,evidence}=projectWorkFolderScans(source,decisions,scope,{layout,index});
  const evidenceById=new Map(evidence.map(row=>[row[6],row])),mix=[];
  for(const carton of cartons){
    for(const entry of carton.entries){
      const match=evidenceById.get(entry.id);
      if(!match)continue;
      const row=match;
      mix.push([row[0],carton.waybill,carton.outerBox,carton.label,carton.labeledSku,carton.markedQty,
        row[6],row[8],row[9],entry.qty,carton.confirmed?'Recorded':'Unreviewed']);
    }
  }
  const workRows=scope.works.flatMap(({number,ids,workName,workWaybill})=>
    (ids.size?[...ids].sort():['']).map(id=>[number,id,workName,workWaybill]));
  const fields=new Map(),byId=new Map();
  for(const scan of source.observations){
    byId.set(scan.id,scan);
    if(scan.grade)fields.set('grade',english?'Physical Grade':'실물 등급');
    for(const [id,cell] of Object.entries(scan.entries??{}))fields.set(id,cell.name);
  }
  for(const row of evidence){
    const scan=byId.get(row[6]);
    for(const id of fields.keys())row.push(id==='grade'?scan?.grade??'':scan?.entries?.[id]?.value??'');
  }
  return workFolderScanWorkbook({lines,layout,workRows,evidence,mix,english,fields:[...fields.values()]});
}
