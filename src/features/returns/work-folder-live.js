import { validateInnerCartons } from './inner-carton-mix.js';
import { selectReturnWork } from './work-management.js';

const asnsFor=events=>new Set(events.flatMap(e=>[e.observedAsn,e.assignedAsn]).filter(Boolean));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function refreshLinkedReturnWork(folder, current, selected) {
  const stored=folder.selection, links=new Map(stored.workLinks??[]);
  const sources=new Map(current.filter(p=>p.link?.mode==='B2B').map(p=>[p.batch,p]));
  const old=new Map(), next=new Map();
  for(const event of stored.observations){
    if(!old.has(event.batch))old.set(event.batch,[]);
    old.get(event.batch).push(event);
  }
  for(const batch of stored.batches){
    if(!selected.has(batch)||links.get(batch)?.mode!=='B2B'||!sources.has(batch))continue;
    const live=sources.get(batch);
    if(!same(old.get(batch)??[],live.observations))next.set(batch,live);
  }
  if(!next.size)return null;
  const parts=stored.batches.map(batch=>{
    if(next.has(batch))return next.get(batch);
    const observations=old.get(batch)??[], asns=asnsFor(observations);
    return {batch,observations,reference:(stored.reference??[]).filter(row=>asns.has(row.asn))};
  });
  const selection={...selectReturnWork(parts,stored.batches),workLinks:stored.workLinks};
  const original=new Map(stored.observations.map(event=>[event.id,event]));
  const updated=new Map(selection.observations.map(event=>[event.id,event]));
  const changed=id=>!same(original.get(id),updated.get(id));
  const innerCartons=folder.innerCartons??[];
  if(innerCartons.some(carton=>carton.entries.some(({id})=>changed(id))))return {cartonConflict:true};
  validateInnerCartons(innerCartons,selection.observations);
  const decisions=new Map([...folder.decisions].filter(([id])=>updated.has(id)&&!changed(id)));
  return {draft:{...folder,selection,decisions}};
}
