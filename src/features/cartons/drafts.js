import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { createCartonIndex } from '../../domain/carton-verification.js';
import { maxCompletionEvents } from '../../platform/inspection-completion-record.js';

const keyOf=(workspace,order,box)=>JSON.stringify(['outbound-draft',workspace,order,box]);

// Store only the selected carton. The workbook, profile and unrelated rows never enter this store.
export const captureCarton=(group,box)=>[...group.boxes.get(box).values()].map(row=>({
  group:group.id,box,external:group.external,store:[...group.stores][0]||'',country:[...group.countries][0]||'',
  sku:row.sku,barcode:row.barcode,name:row.name,brand:row.brand,qty:row.expected,verification:row.verification,
  caseInput:row.caseInput,catalogPack:row.catalogPack,das:group.das,
}));
export function draftCarton(entry){
  if(!entry?.rows?.length||entry.rows.length>maxCompletionEvents||
    entry.rows.some(row=>row.box!==entry.box||row.group!==entry.order||!Number.isSafeInteger(row.qty)||row.qty<1))return null;
  try{return createCartonIndex(entry.rows).groups.get(entry.order)||null;}catch{return null;}
}
export function matchingDraftCarton(index,order,box){
  const matches=index?.boxes.get(box);
  return matches?.size===1&&matches.has(order)?index.groups.get(order):null;
}

export function createOutboundDrafts(workspace, {store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts'), onError=()=>{}}={}){
  const known=new Map(), owned=new Map(), pending=new Map(), dirty=new Set(), blocked=new Set();
  let chain=Promise.resolve(),timer,loading;
  const materialize=e=>{
    if(!e)return null;
    const state=e.state();
    if(!state)return null;
    if(state.events.length>maxCompletionEvents)throw Error('Too many draft scans');
    const {group,box,key,jobId,revision,savedAt}=e;
    return {...state,order:group.id,box,key,jobId,revision,savedAt,rows:captureCarton(group,box)};
  };
  const flush=()=>{
    clearTimeout(timer);timer=null;
    const batch=[...dirty].flatMap(key=>{
      const change=pending.get(key);
      try{return [[key,change,materialize(change)]];}catch{onError('unavailable');return [];}
    });dirty.clear();
    chain=chain.then(async()=>{
      for(const [key,change,entry] of batch){
        if(blocked.has(key))continue;
        const prior=owned.get(key)??null;
        try{
          const ok=entry?await store.write(entry,prior):!prior||await store.discard(key,prior);
          if(!ok){blocked.add(key);onError('conflict');continue;}
          if(entry){known.set(key,entry);owned.set(key,entry.revision);}
          else {known.delete(key);owned.delete(key);}
          if(pending.get(key)===change)pending.delete(key);
        }catch{onError('unavailable');}
      }
    });
    return chain;
  };
  function queue(group,box,state){
    const key=keyOf(workspace,group.id,box);
    if(blocked.has(key)){if(!state){blocked.delete(key);owned.delete(key);pending.delete(key);dirty.delete(key);}return;}
    if(!owned.has(key)){
      if(!state)return;
      if(known.has(key)){blocked.add(key);onError('conflict');return;}
      owned.set(key,null);
    }
    const jobId=pending.get(key)?.jobId??known.get(key)?.jobId??crypto.randomUUID();
    pending.set(key,state?{state,key,group,box,jobId,revision:crypto.randomUUID(),savedAt:Date.now()}:null);dirty.add(key);
    if(!timer)timer=setTimeout(()=>void flush(),350);
  }
  function list(){
    const all=new Map(known);
    for(const [key,change] of pending){try{all.set(key,materialize(change));}catch{}}
    return [...all.values()].filter(Boolean).sort((a,b)=>b.savedAt-a.savedAt);
  }
  function load(){
    if(loading)return loading;
    loading=flush().then(()=>store.transact('readonly',(records,finish)=>{
      const lower=JSON.stringify(['outbound-draft',workspace]).slice(0,-1)+',';
      const cursor=records.openCursor(IDBKeyRange.bound(lower,lower+'\uffff'));
      const rows=[];
      cursor.onsuccess=()=>{
        const item=cursor.result;
        if(!item){finish(rows);return;}
        const e=item.value;
        if(e?.key===item.primaryKey&&e.key===keyOf(workspace,e.order,e.box)&&typeof e.revision==='string'&&
          Array.isArray(e.events)&&e.events.length&&e.events.length<=maxCompletionEvents&&draftCarton(e))rows.push(e);
        item.continue();
      };
    })).then(rows=>{
      known.clear();
      for(const e of rows)known.set(e.key,e);
    }).catch(()=>onError('unavailable')).finally(()=>{loading=null;});
    return loading;
  }
  return {load,list,flush,queue,claim:entry=>{owned.set(entry.key,entry.revision);blocked.delete(entry.key);},unsaved:()=>pending.size>0||blocked.size>0,get:(order,box)=>{
    const key=keyOf(workspace,order,box);
    try{return pending.has(key)?materialize(pending.get(key)):known.get(key);}catch{return known.get(key);}
  }};
}
