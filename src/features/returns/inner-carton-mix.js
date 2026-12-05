import { validReferenceRows } from './work-folder-reference.js';

const label = value => typeof value==='string' && value.length<=160 && !/[\u0000-\u001f]/u.test(value) ? value.trim() : '';
const positive = n => Number.isSafeInteger(n) && n>0;

function cartonBindings(cartons, observations) {
  const byScan=new Map(observations.map(event=>[event.id,event]));
  const ids=new Set(), assigned=new Map(), snapshots=new Set();
  return cartons.map(carton=>{
    const id=label(carton.id), sku=label(carton.labeledSku), waybill=label(carton.waybill), outerBox=label(carton.outerBox);
    if(!id||ids.has(id)||!sku||carton.markedQty!=null&&!positive(carton.markedQty)||
       typeof carton.confirmed!=='boolean'||!Array.isArray(carton.entries)||!carton.entries.length) {
      throw Error('Invalid inner carton observation');
    }
    if(carton.confirmed&&!waybill&&!outerBox)throw Error('Record a physical waybill or outer box number');
    if(carton.referenceSnapshot!==undefined&&!snapshots.has(carton.referenceSnapshot)){
      if(!validReferenceRows(carton.referenceSnapshot))throw Error('Invalid carton comparison reference');
      snapshots.add(carton.referenceSnapshot);
    }
    ids.add(id);
    const entries=carton.entries.map(({id,qty})=>{
      const event=byScan.get(id), total=(assigned.get(id)||0)+qty;
      if(!event||!positive(qty)||!positive(total)||total>event.qty) throw Error('Inner carton observations exceed the recorded scan');
      assigned.set(id,total);
      return {event,qty};
    });
    return {id, label:label(carton.label), waybill, outerBox, sku, markedQty:carton.markedQty??null,
      confirmed:carton.confirmed, entries, referenceSnapshot:carton.referenceSnapshot};
  });
}

export function validateInnerCartons(cartons, observations) {
  cartonBindings(cartons,observations);
}

// Pin what the carton was compared to before refreshing or changing folders.
export function pinInnerCartonReferences(cartons, reference = []) {
  let snapshot;
  return cartons.map(carton=>carton.referenceSnapshot ? carton : {...carton,referenceSnapshot:snapshot??=structuredClone(reference)});
}

function skuMembership(reference) {
  const matches=new Map();
  for(const {asn,sku} of reference) {
    if(!matches.has(sku))matches.set(sku,new Set());
    matches.get(sku).add(asn);
  }
  return matches;
}

export function innerCartonMixRows(cartons, observations, accepted, reference = []) {
  const cached=new Map(), rows=[];
  for(const box of cartonBindings(cartons,observations)) {
    const snapshot=box.referenceSnapshot??reference;
    if(!cached.has(snapshot)) cached.set(snapshot,skuMembership(snapshot));
    const matches=cached.get(snapshot);
    if(!box.confirmed)throw Error('Confirm the physical contents of each inner carton before export');
    const inBox=new Map();
    for(const {event,qty} of box.entries) {
      const sku=accepted.get(event.id);
      if(!sku)throw Error('Review each scan attached to the inner carton before export');
      const actual=(inBox.get(sku)??0)+qty;
      if(!Number.isSafeInteger(actual))throw Error('Invalid inner carton quantity');
      inBox.set(sku,actual);
    }
    const actual=inBox.get(box.sku)??0;
    for(const [sku,qty] of inBox){
      if(sku===box.sku)continue;
      // Actual tracking is entered on the carton, never filled from an ASN.
      // SKU membership in the selected reference is informational only.
      const registered=[...(matches.get(sku)??[])].sort();
      rows.push([box.waybill,box.outerBox,box.label,box.sku,box.markedQty,actual,sku,qty,registered.join(' / ')]);
    }
  }
  return rows;
}
