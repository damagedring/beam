import { pinInnerCartonReferences, validateInnerCartons } from './inner-carton-mix.js';
import { selectReturnWork } from './work-management.js';

import { referenceAfterRefresh } from './work-folder-reference.js';
function retainExternalIds(before,event){
  if(!before)return event;
  const next={...event};
  for(const key of ['observed','assigned']){
    const field=key+'ExternalId';
    if(!next[field]&&before[field]&&before[key+'Asn']===event[key+'Asn'])next[field]=before[field];
  }
  return next;
}
const scanFacts=({observedExternalId,assignedExternalId,...scan})=>scan;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function refreshLinkedReturnWork(folder, current, selected) {
  const stored=folder.selection, links=new Map(stored.workLinks??[]);
  const sources=new Map(current.filter(p=>p.link?.mode==='B2B').map(p=>[p.batch,p]));
  const old=new Map(), next=new Map(), nextLinks=new Map();
  for(const event of stored.observations){
    if(!old.has(event.batch))old.set(event.batch,[]);
    old.get(event.batch).push(event);
  }
  for(const batch of stored.batches){
    if(!selected.has(batch)||links.get(batch)?.mode!=='B2B'||!sources.has(batch))continue;
    const live=sources.get(batch);
    const previousLink=links.get(batch);
    if((previousLink.workName||'')!==(live.link.workName||'')||
      (previousLink.workWaybill||'')!==(live.link.workWaybill||''))nextLinks.set(batch,live.link);
    const byId=new Map((old.get(batch)??[]).map(e=>[e.id,e]));
    const observations=live.observations.map(event=>retainExternalIds(byId.get(event.id),event));
    if(!same(old.get(batch)??[],observations))next.set(batch,{...live,observations});
  }
  const workLinks=stored.workLinks?.map(([batch,link])=>[batch,nextLinks.get(batch)??link]);
  if(!next.size)return nextLinks.size ? {draft:{...folder,selection:{...stored,workLinks}}} : null;
  const parts=stored.batches.map(batch=>{
    if(next.has(batch))return next.get(batch);
    return {batch,observations:old.get(batch)??[]};
  });
  const selection={...selectReturnWork(parts,stored.batches),...referenceAfterRefresh(stored,next),workLinks};
  const original=new Map(stored.observations.map(event=>[event.id,event]));
  const updated=new Map(selection.observations.map(event=>[event.id,event]));
  const changed=id=>!updated.has(id)||!same(scanFacts(original.get(id)),scanFacts(updated.get(id)));
  const innerCartons=pinInnerCartonReferences(folder.innerCartons??[],stored.reference);
  if(innerCartons.some(carton=>carton.entries.some(({id})=>changed(id))))return {cartonConflict:true};
  validateInnerCartons(innerCartons,selection.observations);
  const decisions=new Map([...folder.decisions].filter(([id])=>updated.has(id)&&!changed(id)));
  return {draft:{...folder,selection,decisions,innerCartons}};
}
