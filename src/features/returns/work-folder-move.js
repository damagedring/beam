import { pinInnerCartonReferences } from './inner-carton-mix.js';
import { combineFolderReferences, selectFolderSubset } from './work-folder-reference.js';

export const unfiledReturnWorkId='beam-unfiled-moved-records';

function partition(folder,batches,cartons) {
  const selection=selectFolderSubset(folder.selection,batches);
  const ids=new Set(selection.observations.map(event=>event.id));
  return {...folder,selection,decisions:new Map([...folder.decisions].filter(([id])=>ids.has(id))),innerCartons:cartons};
}

export function planReturnWorkMove(source,destination,selected) {
  const batches=new Set(source.selection.batches);
  if(source.id===destination.id||!selected.size||[...selected].some(batch=>!batches.has(batch)))throw Error('invalid-move');
  const ids=new Set(source.selection.observations.filter(event=>selected.has(event.batch)).map(event=>event.id));
  const leaving=[], remaining=[];
  for(const carton of pinInnerCartonReferences(source.innerCartons??[],source.selection.reference)){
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
    ...combineFolderReferences(target,moving.selection),
    workLinks:[...(target.workLinks??[]),...moving.selection.workLinks],
  };
  return [partition(source,new Set([...batches].filter(batch=>!selected.has(batch))),remaining),{
    ...destination,selection:combined,decisions:new Map([...destination.decisions,...moving.decisions]),
    innerCartons:[...pinInnerCartonReferences(destination.innerCartons??[],target.reference),...leaving],
  }];
}
