import {validLegacyReference} from './physical-legacy-comparison.js';
const referenceRowLimit=200_000;
const validReferenceKey=value=>typeof value==='string'&&value.length<=500&&value.trim()&&!/[\u0000-\u001f]/u.test(value);

export function validReferenceRows(rows) {
  return Array.isArray(rows)&&rows.length<=referenceRowLimit &&
    rows.every(row=>row&&validReferenceKey(row.asn)&&validReferenceKey(row.sku));
}

function validProductBarcodes(entries) {
  if(!Array.isArray(entries)||entries.length>referenceRowLimit)return false;
  const known=new Set();
  for(const pair of entries){
    if(!Array.isArray(pair)||pair.length!==2||!pair.every(validReferenceKey)||known.has(pair[0]))return false;
    known.add(pair[0]);
  }
  return true;
}

export function validateFolderReferences(selection) {
  const snapshots=selection.referenceSnapshots;
  if(selection.blindChecks!==undefined){
    if(!Array.isArray(selection.blindChecks)||selection.blindChecks.length>selection.batches.length)return false;
    const seen=new Set();
    for(const c of selection.blindChecks){
      if(!c||!selection.batches.includes(c.batch)||seen.has(c.batch)||!validReferenceKey(c.store)||
        !validReferenceKey(c.waybill)||!validReferenceKey(c.recordKey)||!Number.isSafeInteger(c.revision)||c.revision<1||
        c.reference!==null&&!validLegacyReference(c.reference)||
        c.productBarcodes!==undefined&&!validProductBarcodes(c.productBarcodes)||
        c.untracked!==undefined&&typeof c.untracked!=='boolean'||
        c.fieldInspection!==undefined&&typeof c.fieldInspection!=='boolean'||c.operatorName!==undefined&&!validReferenceKey(c.operatorName))return false;
      seen.add(c.batch);
    }
  }
  if(selection.reference!==undefined&&!validReferenceRows(selection.reference))return false;
  if(snapshots===undefined)return true;
  if(!Array.isArray(snapshots)||snapshots.length>selection.batches.length+1)return false;
  const seen=new Set(), batches=new Set(selection.batches);
  let total=0;
  for(const snapshot of snapshots){
    if(!snapshot||(snapshot.batch!==null&&!batches.has(snapshot.batch))||
      seen.has(snapshot.batch)||!validReferenceRows(snapshot.rows))return false;
    total+=snapshot.rows.length;
    if(total>referenceRowLimit)return false;
    seen.add(snapshot.batch);
  }
  return true;
}

const rowKey = ({asn, sku}) => JSON.stringify([asn, sku]);
const distinctRows = rows => [...new Map(rows.map(row => [rowKey(row), row])).values()];

const blindFields=blindChecks=>blindChecks.length?{blindChecks}:{};

function referenceFields(snapshots) {
  return {referenceSnapshots:snapshots, reference:distinctRows(snapshots.flatMap(snapshot=>snapshot.rows))};
}

export function referenceForParts(parts) {
  return {...referenceFields(parts.map(({batch,reference=[]})=>({batch,rows:distinctRows(reference)}))),
    ...blindFields(parts.flatMap(p=>p.blindCheck?[p.blindCheck]:[]))};
}

// Old folders kept a flat projection. Recover only batch ownership that can be
// inferred from saved observations and keep the rest as unattributed evidence.
export function folderReferenceSnapshots(selection) {
  if(selection.referenceSnapshots) return selection.referenceSnapshots;
  const rowsByAsn=new Map(), asnsByBatch=new Map(), attributed=new Set();
  for(const row of selection.reference??[]){
    if(!rowsByAsn.has(row.asn)) rowsByAsn.set(row.asn,[]);
    rowsByAsn.get(row.asn).push(row);
  }
  for(const event of selection.observations){
    if(!asnsByBatch.has(event.batch)) asnsByBatch.set(event.batch,new Set());
    for(const asn of [event.observedAsn,event.assignedAsn]) if(asn) asnsByBatch.get(event.batch).add(asn);
  }
  const snapshots=selection.batches.map(batch=>{
    const rows=[...(asnsByBatch.get(batch)??[])].flatMap(asn=>rowsByAsn.get(asn)??[]);
    for(const row of rows) attributed.add(row);
    return {batch,rows:distinctRows(rows)};
  });
  const unattributed=(selection.reference??[]).filter(row=>!attributed.has(row));
  if(unattributed.length) snapshots.push({batch:null,rows:distinctRows(unattributed)});
  return snapshots;
}

export function referenceAfterRefresh(selection, updated) {
  const snapshots=folderReferenceSnapshots(selection).map(snapshot=>{
    const live=updated.get(snapshot.batch);
    // No loaded reference is not a newer empty reference.
    return Array.isArray(live?.reference) ? {...snapshot,rows:distinctRows(live.reference)} : snapshot;
  });
  return referenceFields(snapshots);
}

export function combineFolderReferences(first, second) {
  const originals=[...folderReferenceSnapshots(first),...folderReferenceSnapshots(second)];
  const snapshots=originals.filter(snapshot=>snapshot.batch!==null);
  const unattributed=distinctRows(originals.filter(snapshot=>snapshot.batch===null).flatMap(snapshot=>snapshot.rows));
  if(unattributed.length)snapshots.push({batch:null,rows:unattributed});
  return {...referenceFields(snapshots),...blindFields([...(first.blindChecks??[]),...(second.blindChecks??[])])};
}

export function selectFolderSubset(selection, selected) {
  const batches=selection.batches.filter(batch=>selected.has(batch));
  const all=batches.length>0&&batches.length===selection.batches.length;
  const snapshots=folderReferenceSnapshots(selection)
    .filter(({batch})=>batch===null?all:selected.has(batch));
  const {blindChecks=[], ...remaining}=selection;
  return {...remaining, batches,
    observations:selection.observations.filter(event=>selected.has(event.batch)),
    ...blindFields(blindChecks.filter(c=>selected.has(c.batch))),
    workLinks:(selection.workLinks??[]).filter(([batch])=>selected.has(batch)),
    ...referenceFields(snapshots)};
}

export const workOrderFields=['observedExternalId','assignedExternalId'];

export function externalOrderId(rows) {
  const ids=new Set();
  for(const row of rows){
    const id=typeof row.external==='string'?row.external.trim():'';
    if(id&&id.length<=1024&&!/[\u0000-\u001f]/u.test(id))ids.add(id);
  }
  return ids.size===1 ? [...ids][0] : '';
}
