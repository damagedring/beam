const label = value => typeof value==='string' && value.length<=160 && !/[\u0000-\u001f]/u.test(value) ? value.trim() : '';
const positive = n => Number.isSafeInteger(n) && n>0;

function cartonBindings(cartons, observations) {
  const byScan=new Map(observations.map(event=>[event.id,event]));
  const ids=new Set(), assigned=new Map();
  return cartons.map(carton=>{
    const id=label(carton.id), sku=label(carton.labeledSku);
    if(!id||ids.has(id)||!sku||carton.markedQty!=null&&!positive(carton.markedQty)||
       typeof carton.confirmed!=='boolean'||!Array.isArray(carton.entries)||!carton.entries.length) {
      throw Error('Invalid inner carton observation');
    }
    ids.add(id);
    const entries=carton.entries.map(({id,qty})=>{
      const event=byScan.get(id), total=(assigned.get(id)||0)+qty;
      if(!event||!positive(qty)||!positive(total)||total>event.qty) throw Error('Inner carton observations exceed the recorded scan');
      assigned.set(id,total);
      return {event,qty};
    });
    return {id, label:label(carton.label), outerBox:label(carton.outerBox), sku, markedQty:carton.markedQty??null, confirmed:carton.confirmed, entries};
  });
}

export function validateInnerCartons(cartons, observations) {
  cartonBindings(cartons,observations);
}

export function innerCartonMixRows(cartons, observations, accepted, reference = []) {
  const matches=new Map(), rows=[];
  for(const {asn,sku} of reference) {
    if(!matches.has(sku))matches.set(sku,new Set());
    matches.get(sku).add(asn);
  }
  for(const box of cartonBindings(cartons,observations)) {
    if(!box.confirmed)throw Error('Confirm the physical contents of each inner carton before export');
    const inBox=new Map(), origin=new Set();
    for(const {event,qty} of box.entries) {
      const sku=accepted.get(event.id);
      if(!sku)throw Error('Review each scan attached to the inner carton before export');
      if(event.observedAsn)origin.add(event.observedAsn);
      const item=inBox.get(sku)??{qty:0,assigned:new Set()};
      item.qty+=qty;
      if(!Number.isSafeInteger(item.qty))throw Error('Invalid inner carton quantity');
      if(event.assignedAsn)item.assigned.add(event.assignedAsn);
      inBox.set(sku,item);
    }
    const actual=inBox.get(box.sku)?.qty??0;
    for(const [sku,item] of inBox){
      if(sku===box.sku)continue;
      // Known membership in the same selected work is not proof of physical position or assignment.
      const other=origin.size===1?[...(matches.get(sku)??[])].filter(asn=>!origin.has(asn)):[];
      rows.push([box.outerBox,box.label||box.id,box.sku,box.markedQty??null,actual,sku,item.qty,
        [...origin].join(' / '),[...item.assigned].join(' / '),other.join(' / ')]);
    }
  }
  return rows;
}
