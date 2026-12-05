export const unfiledReturnWorkId='beam-unfiled-moved-records';

function partition(folder,batches,cartons) {
  const stored=folder.selection;
  const observations=stored.observations.filter(event=>batches.has(event.batch));
  const ids=new Set(observations.map(event=>event.id));
  const asns=new Set(observations.flatMap(event=>[event.observedAsn,event.assignedAsn]).filter(Boolean));
  return {...folder,selection:{
    ...stored,batches:stored.batches.filter(batch=>batches.has(batch)),observations,
    workLinks:(stored.workLinks??[]).filter(([batch])=>batches.has(batch)),
    // A physical carton can reference another ASN from the original comparison.
    reference:(stored.reference??[]).filter(row=>cartons.length||asns.has(row.asn)),
  },decisions:new Map([...folder.decisions].filter(([id])=>ids.has(id))),innerCartons:cartons};
}

export function planReturnWorkMove(source,destination,selected) {
  const batches=new Set(source.selection.batches);
  if(source.id===destination.id||!selected.size||[...selected].some(batch=>!batches.has(batch)))throw Error('invalid-move');
  const ids=new Set(source.selection.observations.filter(event=>selected.has(event.batch)).map(event=>event.id));
  const leaving=[], remaining=[];
  for(const carton of source.innerCartons??[]){
    const count=carton.entries.filter(entry=>ids.has(entry.id)).length;
    if(count&&count!==carton.entries.length)throw Error('split-carton');
    (count?leaving:remaining).push(carton);
  }
  const target=destination.selection;
  const duplicateScan=target.observations.some(event=>ids.has(event.id));
  if(duplicateScan||target.batches.some(batch=>selected.has(batch)))throw Error('already-filed');
  const moving=partition(source,selected,leaving);
  const combined={
    ...target,
    batches:[...target.batches,...moving.selection.batches],
    observations:[...target.observations,...moving.selection.observations],
    reference:[...new Map([...(target.reference??[]),...moving.selection.reference].map(row=>[JSON.stringify([row.asn,row.sku]),row])).values()],
    workLinks:[...(target.workLinks??[]),...moving.selection.workLinks],
  };
  return [partition(source,new Set([...batches].filter(batch=>!selected.has(batch))),remaining),{
    ...destination,selection:combined,decisions:new Map([...destination.decisions,...moving.decisions]),
    innerCartons:[...(destination.innerCartons??[]),...leaving],
  }];
}
