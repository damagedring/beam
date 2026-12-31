import {validEntryValues} from '../domain/legacy-return-limits.js';
// Versioned local evidence for opt-in Inventory box management. Legacy
// Inventory events/archives retain their existing Each-only formats.
import {validInventoryObservation} from './inventory-observation.js';

export const managedInventoryVersion=1;
export const maxManagedInventoryActions=200_000;
export const managedInventoryBudget=12*1024*1024;
const positive=n=>Number.isSafeInteger(n)&&n>=1&&n<=200_000;
const time=n=>Number.isSafeInteger(n)&&Math.abs(n)<=8.64e15;
const text=(v,max=200)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.isWellFormed();
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const shape=(value,fields)=>object(value)&&Object.keys(value).sort().join(',')===fields;

export function decodeManagedInventoryEvent(value){
 if(!object(value)||!text(value.id)||!text(value.value)||!value.value.trim()||!time(value.at)||
    !['each','case'].includes(value.unit)||!validInventoryObservation(value.observation,value.at)||
    Object.keys(value).some(key=>!['id','value','at','unit','caseUnitsOverride','innerBox','observation'].includes(key)))return null;
 const full=value.unit==='case';
 if(full?(!positive(value.caseUnitsOverride)||value.caseUnitsOverride<2||value.innerBox!==undefined||!value.observation.product||value.observation.method==='paste'):
   (value.caseUnitsOverride!==undefined||value.innerBox!==undefined&&!positive(value.innerBox)))return null;
 const {id,value:input,at,unit,caseUnitsOverride,innerBox,observation}=value;
 return {id,value:input,at,unit,...(full?{caseUnitsOverride}:{}),...(innerBox!==undefined?{innerBox}:{}),observation};
}

export function managedInventoryActionSize(action){
 // Conservative UTF-8/JSON bound; originals and reversal evidence are never
 // silently discarded to fit the active working record.
 return 64+6*JSON.stringify(action).length;
}

// The effective event ledger is not authoritative by itself. Replay the
// original evidence, distinct box boundaries, and explicit recheck partition.
export function decodeManagedInventoryState(value,effective,{completed=false}={}){
 if(!shape(value,'audit,innerNext,innerOpen,settings,version,workId')||![managedInventoryVersion,2].includes(value.version)||
    !text(value.workId)||!shape(value.settings,'capacity,command')||!positive(value.settings.capacity)||
    !text(value.settings.command)||value.settings.command.trim()!==value.settings.command||
    /[\u0000-\u001f\u007f]/u.test(value.settings.command)||['[',']'].includes(value.settings.command)||
    !Array.isArray(value.audit)||!value.audit.length||value.audit.length>maxManagedInventoryActions||
    !Array.isArray(effective)||effective.length>200_000)return null;
 let open=0,next=1,held=false,bytes=0,reclassified=false,hasOverlay=false;
 const retained=new Map(),seen=new Set(),audit=[],order=[];let openIds=new Set(),reclassifiedIds=new Set();
 for(const entry of value.audit){
  if(!object(entry))return null;
  let action;
  if(entry.kind==='box-open'||entry.kind==='box-close'){
   if(!shape(entry,'at,innerBox,kind')||!time(entry.at)||!positive(entry.innerBox)||held)return null;
   if(entry.kind==='box-open'){
    if(open||entry.innerBox!==next)return null;
    open=next++;openIds=new Set();reclassified=false;
   }else{
    if(open!==entry.innerBox)return null;
    open=0;openIds.clear();
   }
   action={kind:entry.kind,innerBox:entry.innerBox,at:entry.at};
  }else if(entry.kind==='scan'){
   if(!shape(entry,'event,kind')||held)return null;
   const event=decodeManagedInventoryEvent(entry.event);
   if(!event||seen.has(event.id)||(event.unit==='each'&&(event.innerBox??0)!==open)||event.observation.result==='unexpected'&&!open)return null;
   seen.add(event.id);retained.set(event.id,event);order.push(event.id);if(event.innerBox===open)openIds.add(event.id);
   if(open&&event.innerBox===open&&event.observation.result==='unexpected')held=true;
   action={kind:'scan',event};
  }else if(entry.kind==='undo'){
   while(order.length&&!retained.has(order.at(-1)))order.pop();
   if(!shape(entry,'at,kind,scanId')||!time(entry.at)||held||!retained.has(entry.scanId)||
      order.at(-1)!==entry.scanId||
      (retained.get(entry.scanId).innerBox!==undefined&&retained.get(entry.scanId).innerBox!==open))return null;
   retained.delete(entry.scanId);order.pop();openIds.delete(entry.scanId);action={kind:'undo',scanId:entry.scanId,at:entry.at};
  }else if(entry.kind==='reclassify'){
   if(value.version!==2||hasOverlay||!held||entry.innerBox!==open||!shape(entry,'at,changes,innerBox,kind,reference')||!time(entry.at)||
      !shape(entry.reference,'after,before')||!Object.values(entry.reference).every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v))||
      entry.reference.before===entry.reference.after||!Array.isArray(entry.changes)||!entry.changes.length||entry.changes.length>openIds.size)return null;
   const changes=[],changed=new Set();
   for(const change of entry.changes){
    if(!shape(change,'observation,scanId')||!openIds.has(change.scanId)||changed.has(change.scanId))return null;
    const event=retained.get(change.scanId),observation=change.observation;
    if(event.observation.product!==null||!validInventoryObservation(observation,event.at)||!observation.product||observation.result!=='accepted'||
      Object.keys(event.observation).some(key=>!['product','result'].includes(key)&&event.observation[key]!==observation[key]))return null;
    const replacement={...event,observation};retained.set(event.id,replacement);changed.add(event.id);changes.push({scanId:event.id,observation});
   }
   hasOverlay=true;reclassified=true;reclassifiedIds=changed;action={kind:'reclassify',innerBox:open,at:entry.at,reference:{before:entry.reference.before,after:entry.reference.after},changes};
  }else if(entry.kind==='reconcile'){
   if(!shape(entry,'at,innerBox,kept,kind,separated')||!time(entry.at)||!held||entry.innerBox!==open||
      !Array.isArray(entry.kept)||!Array.isArray(entry.separated)||(!entry.separated.length&&!reclassified))return null;
   const group=[...openIds].map(id=>retained.get(id)),ids=[...entry.kept,...entry.separated],unique=new Set(ids),removed=new Set(entry.separated);
   if(ids.length!==group.length||unique.size!==ids.length||!group.every(event=>unique.has(event.id))||
      group.some(event=>event.observation.result==='unexpected'&&!removed.has(event.id))||[...reclassifiedIds].some(id=>removed.has(id)))return null;
   for(const id of entry.separated){retained.delete(id);openIds.delete(id);}
   held=false;reclassified=false;reclassifiedIds.clear();action={kind:'reconcile',innerBox:entry.innerBox,kept:[...entry.kept],separated:[...entry.separated],at:entry.at};
  }else return null;
  bytes+=managedInventoryActionSize(action);
  if(bytes>managedInventoryBudget)return null;
  audit.push(action);
 }
 if((value.version===2)!==hasOverlay||reclassified||open!==value.innerOpen||next!==value.innerNext||(completed&&(held||open))||retained.size!==effective.length)return null;
 const events=[];
 for(const [i,event] of [...retained.values()].entries()){
  const {entries,grade,...scan}=effective[i]??{};
  if(!validEntryValues(entries)||grade!==undefined&&(typeof grade!=='string'||grade.length>40))return null;
  const saved=decodeManagedInventoryEvent(scan);
  if(!saved||JSON.stringify(saved)!==JSON.stringify(event))return null;
  events.push({...saved,...(entries?{entries}:{}),...(grade?{grade}:{})});
 }
 return {events,managedInventory:{version:value.version,workId:value.workId,settings:{...value.settings},innerOpen:open,innerNext:next,audit},held,bytes};
}


export function managedInventoryComparisonMatches(snapshot,events,outcome){
 if(!shape(snapshot,'external,items,version')||snapshot.version!==4||typeof snapshot.external!=='string'||snapshot.external.length>200||
    !Array.isArray(snapshot.items)||!snapshot.items.length||snapshot.items.length>200_000||
    !Array.isArray(events)||!events.length||!['matched','difference'].includes(outcome))return false;
 const counts=new Map();let unknown=0,difference=false,budget=1_500_000;
 for(const event of events){
  const product=event.observation?.product,qty=event.unit==='case'?event.caseUnitsOverride:1;
  if(!positive(qty))return false;
  if(!product){unknown+=qty;continue;}
  const key=JSON.stringify([product.sku,product.barcode]),next=(counts.get(key)||0)+qty;
  if(!Number.isSafeInteger(next))return false;counts.set(key,next);
 }
 for(const item of snapshot.items){
  if(!Array.isArray(item)||item.length!==6||item.slice(0,3).some((v,i)=>typeof v!=='string'||v.length>(i===2?1000:200))||
     !Number.isSafeInteger(item[3])||item[3]<0||!Number.isSafeInteger(item[4])||item[4]<0||!['','conflict','unknown'].includes(item[5]))return false;
  budget-=item[0].length+item[1].length+item[2].length+32;if(budget<0)return false;
  if(item[5]==='unknown'){if(item[3]!==0)return false;unknown-=item[4];}
  else if(item[4]){
   const key=JSON.stringify(item.slice(0,2)),remaining=(counts.get(key)||0)-item[4];
   if(remaining<0)return false;if(remaining===0)counts.delete(key);else counts.set(key,remaining);
  }
  if(item[3]!==item[4]||item[5])difference=true;
 }
 return !counts.size&&unknown===0&&difference===(outcome==='difference');
}
