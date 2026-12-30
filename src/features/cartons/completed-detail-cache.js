// This budget is for reloadable records, not in-flight/unfinished work or the
// only in-tab copy. A successful print already owns a detached projection.
export const completedDetailBudget = Object.freeze({ scopes: 24, bytes: 2 * 1024 * 1024 });

export function createCompletedDetailCache({ work, readHistorical, now = Date.now, budget = completedDetailBudget }) {
 const resident=new Map(),evicted=new Map();
 let bytes=0,clearing=false;
 const key=(mode,group,box)=>JSON.stringify([mode,group.id,mode==='outbound'?group.external||'':'',box]);
 const eligible=entry=>entry.expiresAt>now()&&work.locked(entry.mode,entry.group,entry.box);
 function remove(id){
  const old=resident.get(id);
  if(old){resident.delete(id);bytes-=old.bytes;}
 }
 function trim(selected=null){
  if(clearing)return;
  const pinned=selected&&key(selected.mode,selected.group,selected.box);
  for(const [id,entry] of resident){
   if(resident.size<=budget.scopes&&bytes<=budget.bytes)break;
   if(id===pinned)continue;
   if(eligible(entry)&&work.evictCompletion(entry.mode,entry.group,entry.box))evicted.set(id,entry);
   // A protected/expired detail is ineligible for this budget and stays in-tab.
   remove(id);
  }
 }
 function remember(selection,scope,record,retentionMs,selected){
  const {mode,group,box}=selection,id=key(mode,group,box);
  const size=work.completionDetailBytes(mode,group,box);
  if(!record.revision||!size||!work.locked(mode,group,box))return;
  remove(id);evicted.delete(id);
  const entry={mode,group,box,scope,revision:record.revision,expiresAt:Date.parse(record.completedAt)+retentionMs,bytes:size};
  resident.set(id,entry);bytes+=size;trim(selected);
 }
 function find(selection){return evicted.get(key(selection.mode,selection.group,selection.box));}
 async function restore(entry,current=()=>true){
  const record=await readHistorical(entry.scope);
  if(!current()||!record||record.revision!==entry.revision)return null;
  const id=key(entry.mode,entry.group,entry.box);
  if(evicted.get(id)!==entry)return null;
  if(!work.restoreCompletion(entry.mode,entry.group,entry.box,record.events,record.managedInventory,record.managedReference,record.scopedReference))return null;
  evicted.delete(id);
  resident.set(id,entry);bytes+=entry.bytes;
  return record;
 }
 async function beforeClear(action,selected=()=>null){
  if(clearing)throw Error('Saved-record action in progress');
  clearing=true;
  try{
   for(const entry of evicted.values()){
    if(entry.expiresAt<=now())continue;
    // Explicit Clear converts these into protected in-tab evidence; count
    // and export details must be restored before the durable copy is removed.
    if(!await restore(entry))throw Error('Unable to preserve an in-tab inspection');
   }
   await action();
   // Expired evicted scopes have no permitted durable copy. Keep their
   // lightweight unavailable receipt; Clear must not make them scannable.
   resident.clear();bytes=0;
  }finally{clearing=false;trim(selected());}
 }
 function forget(mode){
  for(const [id,entry] of resident)if(entry.mode===mode)remove(id);
  for(const [id,entry] of evicted)if(entry.mode===mode)evicted.delete(id);
 }
 return {trim,remember,find,restore,beforeClear,forget,summary:()=>({resident:resident.size,bytes,evicted:evicted.size})};
}
