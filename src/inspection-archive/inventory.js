import { archiveCanonicalBytes } from './canonical-json.js';
import { validInventoryObservation } from '../platform/inventory-observation.js';
import { decodeManagedInventoryState,maxManagedInventoryActions } from '../platform/managed-inventory-record.js';

const known='contacts,providerState,referenceWorkbook,siblings,undoActions';
const validOmissions=new Set([...known.split(','),'pastePhysicalTime','unverifiedInput']);
const checked=(value,max=200)=>typeof value==='string'&&!!value.length&&value.length<=max&&value.isWellFormed();
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value));
const sameShape=(value,expected)=>value&&typeof value==='object'&&Object.keys(value).sort().join(',')===expected;

function validateLegacyPortableInventory(value){
 if(!sameShape(value,'carton,completedAt,events,items,location,method,omissions,originalCompletedAt,outcome,parentRevisionIds,revisionId,runId,workId,workflow')||
    value.workflow!=='inventory'||!checked(value.workId,64)||!(/^[a-f0-9]{64}$/u.test(value.workId))||
    [value.runId,value.location,value.revisionId].some(token=>!checked(token))||
    (value.method==='location'?value.carton!==null:value.method!=='carton'||!checked(value.carton))||
    !date(value.originalCompletedAt)||!date(value.completedAt)||value.completedAt<value.originalCompletedAt||
    !['matched','difference'].includes(value.outcome)||
    !Array.isArray(value.parentRevisionIds)||value.parentRevisionIds.length>1||value.parentRevisionIds.some(token=>!checked(token)||token===value.revisionId)||
    !Array.isArray(value.events)||!value.events.length||value.events.length>200000||
    !Array.isArray(value.items)||!value.items.length||value.items.length>200000||
    !Array.isArray(value.omissions)||new Set(value.omissions).size!==value.omissions.length||
    value.omissions.some(item=>!validOmissions.has(item))||!known.split(',').every(item=>value.omissions.includes(item)))return false;
 const ids=new Set();
 const knownItems=new Map(),imports=new Map();
 let observedUnknown=0,comparedUnknown=0,hasPaste=false,hasDifference=false;
 for(const [i,event] of value.events.entries()){
  if(!sameShape(event,'id,input,observation,quantity,sequence,unit')||!checked(event.id)||ids.has(event.id)||
     event.sequence!==i+1||event.quantity!==1||event.unit!=='EA'||
     !validInventoryObservation(event.observation,event.observation?.recordedAt))return false;
  ids.add(event.id);
  const {observation}=event;
  if(observation.product===null){if(event.input!==null)return false;observedUnknown++;}
  else {
   if(!checked(event.input))return false;
   const {sku,barcode}=observation.product,item=JSON.stringify([sku,barcode]);
   knownItems.set(item,(knownItems.get(item)||0)+1);
  }
  if(observation.method==='paste'){
   const batch=imports.get(observation.importId);
   if(batch&&(batch.position!==i-1||batch.recordedAt!==observation.recordedAt||batch.line>=observation.importRow))return false;
   imports.set(observation.importId,{position:i,recordedAt:observation.recordedAt,line:observation.importRow});
   hasPaste=true;
  }
 }
 for(const item of value.items){
  if(!Array.isArray(item)||item.length!==6||item.slice(0,3).some((code,i)=>typeof code!=='string'||!code.isWellFormed()||code.length>(i===2?1000:200))||
    !amount(item[3])||!amount(item[4])||!['','conflict','unknown'].includes(item[5])||
    item[5]==='unknown'&&(item[0]||item[1]||item[2]||item[3]!==0))return false;
  if(item[5]==='unknown')comparedUnknown+=item[4];
  else if(item[4]){
   const identity=JSON.stringify(item.slice(0,2)),count=knownItems.get(identity)??0;
   if(count<item[4])return false;
   if(count===item[4])knownItems.delete(identity);else knownItems.set(identity,count-item[4]);
  }
  if(item[3]!==item[4]||item[5])hasDifference=true;
 }
 return !knownItems.size&&observedUnknown===comparedUnknown&&hasDifference===(value.outcome==='difference')&&
  hasPaste===value.omissions.includes('pastePhysicalTime')&&!!observedUnknown===value.omissions.includes('unverifiedInput');
}

// Version 1 managed inventory is a distinct portable projection. The
// original Each-only portable record above remains byte/shape compatible.
const managedOmissions=known.split(',').filter(item=>item!=='undoActions');
const managedAllowedOmissions=new Set([...managedOmissions,'pastePhysicalTime','unverifiedInput']);
const hiddenInventoryInput='[unverified input omitted]';
const time=value=>Number.isSafeInteger(value)&&Math.abs(value)<=8.64e15;
const boundedPositive=value=>Number.isSafeInteger(value)&&value>=1&&value<=200000;

function portableManagedEvent(event,sequence,redacted=false){
 const {observation}=event;
 return {id:event.id,...(sequence===undefined?{}:{sequence}),
  input:observation.product&&!redacted?event.value:null,quantity:event.unit==='case'?event.caseUnitsOverride:1,
  unit:event.unit==='case'?'FULL':'EA',...(event.innerBox===undefined?{}:{innerBox:event.innerBox}),
  observation:{...observation,product:observation.product?{...observation.product}:null}};
}

// Only the explicitly declared sanitized event shape may enter replay.
// Reconstituting unknown input uses a fixed marker, never original text.
function localManagedEvent(event,sequence,redacted=false){
 const fields=['id','input','observation','quantity','unit',
  ...(sequence===undefined?[]:['sequence']),...(event?.innerBox===undefined?[]:['innerBox'])].sort().join(',');
 if(!sameShape(event,fields)||!checked(event.id)||
    (sequence!==undefined&&event.sequence!==sequence)||
    !validInventoryObservation(event.observation,event.observation?.recordedAt))return null;
 const {observation}=event,full=event.unit==='FULL';
 if(!['EA','FULL'].includes(event.unit)||!boundedPositive(event.quantity)||
    (full?(event.quantity<2||!observation.product||event.innerBox!==undefined||observation.method==='paste'):
      (event.quantity!==1||event.innerBox!==undefined&&!boundedPositive(event.innerBox)))||
    (observation.product&&!redacted? !checked(event.input):event.input!==null))return null;
 return {id:event.id,value:observation.product&&!redacted?event.input:hiddenInventoryInput,at:observation.recordedAt,
  unit:full?'case':'each',...(full?{caseUnitsOverride:event.quantity}:{}),
  ...(event.innerBox===undefined?{}:{innerBox:event.innerBox}),observation};
}

function validateManagedPortableInventory(value){
 if(!sameShape(value,'audit,carton,completedAt,events,items,location,method,omissions,originalCompletedAt,outcome,parentRevisionIds,portableVersion,revisionId,runId,workId,workflow')||
    ![1,2].includes(value.portableVersion)||value.workflow!=='inventory'||!checked(value.workId,64)||!(/^[a-f0-9]{64}$/u.test(value.workId))||
    [value.runId,value.location,value.revisionId].some(token=>!checked(token))||
    (value.method==='location'?value.carton!==null:value.method!=='carton'||!checked(value.carton))||
    !date(value.originalCompletedAt)||!date(value.completedAt)||value.completedAt<value.originalCompletedAt||
    !['matched','difference'].includes(value.outcome)||
    !Array.isArray(value.parentRevisionIds)||value.parentRevisionIds.length>1||value.parentRevisionIds.some(token=>!checked(token)||token===value.revisionId)||
    !Array.isArray(value.events)||!value.events.length||value.events.length>200000||
    !Array.isArray(value.audit)||!value.audit.length||value.audit.length>maxManagedInventoryActions||
    !Array.isArray(value.items)||!value.items.length||value.items.length>200000||
    !Array.isArray(value.omissions)||new Set(value.omissions).size!==value.omissions.length||
    value.omissions.some(item=>!managedAllowedOmissions.has(item))||!managedOmissions.every(item=>value.omissions.includes(item)))return false;
 const version=value.portableVersion;
 const redacted=new Set(version===2?value.audit.filter(action=>action?.kind==='scan'&&action.event?.observation?.product===null).map(action=>action.event.id):[]);
 const localEvents=value.events.map((event,index)=>localManagedEvent(event,index+1,redacted.has(event?.id)));
 if(localEvents.some(event=>!event))return false;
 const audit=[],imports=new Map();
 let next=1,scanPosition=0,hasPaste=false,hasUnknown=false,links=0;
 const finishedAt=Date.parse(value.completedAt);
 for(const action of value.audit){
  if(action?.kind==='scan'){
   if(!sameShape(action,'event,kind'))return false;
   const event=localManagedEvent(action.event,undefined,redacted.has(action.event?.id));
   if(!event||event.at>finishedAt)return false;
   const {observation}=event;
   if(!observation.product)hasUnknown=true;
   if(observation.method==='paste'){
    const batch=imports.get(observation.importId);
    if(batch&&(batch.position!==scanPosition-1||batch.recordedAt!==observation.recordedAt||batch.line>=observation.importRow))return false;
    imports.set(observation.importId,{position:scanPosition,recordedAt:observation.recordedAt,line:observation.importRow});
    hasPaste=true;
   }
   scanPosition++;audit.push({kind:'scan',event});
  }else if(action?.kind==='box-open'||action?.kind==='box-close'){
   if(!sameShape(action,'at,innerBox,kind')||!time(action.at)||action.at>finishedAt||!boundedPositive(action.innerBox))return false;
   if(action.kind==='box-open')next++;
   audit.push(action);
  }else if(action?.kind==='undo'){
   if(!sameShape(action,'at,kind,scanId')||!checked(action.scanId)||!time(action.at)||action.at>finishedAt)return false;
   audit.push(action);
  }else if(action?.kind==='reclassify'){
   if(version!==2||!sameShape(action,'at,changes,innerBox,kind,reference')||!time(action.at)||action.at>finishedAt||
      !boundedPositive(action.innerBox)||!sameShape(action.reference,'after,before')||
      ![action.reference.before,action.reference.after].every(digest=>typeof digest==='string'&&/^[a-f0-9]{64}$/u.test(digest))||
      !Array.isArray(action.changes)||!action.changes.length||action.changes.length>200000)return false;
   links+=action.changes.length;
   if(links>2_000_000||action.changes.some(change=>!sameShape(change,'observation,scanId')||!checked(change.scanId)||
     !validInventoryObservation(change.observation,change.observation?.recordedAt)))return false;
   audit.push(action);
  }else if(action?.kind==='reconcile'){
   if(!sameShape(action,'at,innerBox,kept,kind,separated')||!time(action.at)||action.at>finishedAt||
      !boundedPositive(action.innerBox)||!Array.isArray(action.kept)||!Array.isArray(action.separated)||
      action.kept.length+action.separated.length>200000)return false;
   links+=action.kept.length+action.separated.length;
   if(links>2_000_000||action.kept.some(id=>!checked(id))||action.separated.some(id=>!checked(id)))return false;
   audit.push(action);
  }else return false;
 }
 // The validated original audit is authoritative, including undo and
 // exact recheck partitions and explicit scoped reference reclassification. The effective list cannot invent or change
 // observations, units, quantities, grouping, order, IDs or retained rows.
 if(!decodeManagedInventoryState({version,workId:value.workId,settings:{capacity:1,command:'NEXT BOX'},
    innerOpen:0,innerNext:next,audit},localEvents,{completed:true}))return false;
 const counted=new Map();
 let unknown=0,comparisonUnknown=0,hasDifference=false;
 for(const event of value.events){
  const {observation,quantity}=event;
  if(!observation.product){unknown+=quantity;if(!Number.isSafeInteger(unknown))return false;}
  else{
   const {sku,barcode}=observation.product,key=JSON.stringify([sku,barcode]),total=(counted.get(key)||0)+quantity;
   if(!Number.isSafeInteger(total))return false;
   counted.set(key,total);
  }
 }
 for(const item of value.items){
  if(!Array.isArray(item)||item.length!==6||
     item.slice(0,3).some((code,index)=>typeof code!=='string'||!code.isWellFormed()||code.length>(index===2?1000:200))||
     !amount(item[3])||!amount(item[4])||!['','conflict','unknown'].includes(item[5])||
     item[5]==='unknown'&&(item[0]||item[1]||item[2]||item[3]!==0))return false;
  if(item[5]==='unknown'){
   comparisonUnknown+=item[4];if(!Number.isSafeInteger(comparisonUnknown))return false;
  }else if(item[4]){
   const identity=JSON.stringify(item.slice(0,2)),count=counted.get(identity)??0;
   if(count<item[4])return false;
   if(count===item[4])counted.delete(identity);else counted.set(identity,count-item[4]);
  }
  if(item[3]!==item[4]||item[5])hasDifference=true;
 }
 return !counted.size&&unknown===comparisonUnknown&&hasDifference===(value.outcome==='difference')&&
  hasPaste===value.omissions.includes('pastePhysicalTime')&&hasUnknown===value.omissions.includes('unverifiedInput');
}

export function validatePortableInventory(value){
 return [1,2].includes(value?.portableVersion)?validateManagedPortableInventory(value):validateLegacyPortableInventory(value);
}

async function loadManagedPortableInventory({source,isCurrent},{signal}={}){
 const decoded=decodeManagedInventoryState(source.managedInventory,source.events,{completed:true});
 if(!decoded||!decoded.events.length||!Array.isArray(source.snapshot?.items))return {status:'unsupported'};
 if(!await isCurrent())return {status:'changed'};
 signal?.throwIfAborted();
 const {lineage}=source;
 const [,workflow,,runId,location,carton]=lineage.root;
 if(workflow!=='inventory')return {status:'invalid'};
 const digest=await crypto.subtle.digest('SHA-256',archiveCanonicalBytes(['beam-inventory-round-v1',...lineage.root]));
 signal?.throwIfAborted();
 const workId=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 const {audit,version}=decoded.managedInventory,omissions=[...managedOmissions];
 if(audit.some(action=>action.kind==='scan'&&action.event.observation.method==='paste'))omissions.push('pastePhysicalTime');
 if(audit.some(action=>action.kind==='scan'&&!action.event.observation.product))omissions.push('unverifiedInput');
 const redacted=new Set(version===2?audit.filter(action=>action.kind==='scan'&&!action.event.observation.product).map(action=>action.event.id):[]);
 const record={portableVersion:version,workflow:'inventory',workId,runId,revisionId:source.revision,
  parentRevisionIds:lineage.parent?[lineage.parent]:[],originalCompletedAt:lineage.originalCompletedAt,
  completedAt:source.completedAt,location,carton,method:carton===null?'location':'carton',outcome:source.outcome,omissions,
  items:source.snapshot.items.map(item=>item[5]==='unknown'?['','','',...item.slice(3)]:item.slice()),
  events:decoded.events.map((event,index)=>portableManagedEvent(event,index+1,redacted.has(event.id))),
  audit:audit.map(action=>action.kind==='scan'?{kind:'scan',event:portableManagedEvent(action.event,undefined,redacted.has(action.event.id))}:{...action}),
 };
 if(!validatePortableInventory(record))return {status:'invalid'};
 return await isCurrent()?{status:'ready',record,isCurrent}:{status:'changed'};
}

export async function loadPortableInventory({source,isCurrent},{signal}={}){

 signal?.throwIfAborted();
 if(source.snapshot?.version===4)return loadManagedPortableInventory({source,isCurrent},{signal});
 if(source.managedInventory!==undefined||source.snapshot?.version!==3||!source.events.length||
    source.events.some(event=>!validInventoryObservation(event.observation,event.at)))return {status:'unsupported'};
 if(!await isCurrent())return {status:'changed'};
 const {lineage}=source;
 const [,workflow,,runId,location,carton]=lineage.root;
 if(workflow!=='inventory')return {status:'invalid'};
 const digest=await crypto.subtle.digest('SHA-256',archiveCanonicalBytes(['beam-inventory-round-v1',...lineage.root]));
 signal?.throwIfAborted();
 const workId=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 const omissions=known.split(',');
 if(source.events.some(event=>event.observation.method==='paste'))omissions.push('pastePhysicalTime');
 if(source.events.some(event=>event.observation.product===null))omissions.push('unverifiedInput');
 const record={
   workflow:'inventory',workId,runId,revisionId:source.revision,parentRevisionIds:lineage.parent?[lineage.parent]:[],
   originalCompletedAt:lineage.originalCompletedAt,completedAt:source.completedAt,location,carton,
   method:carton===null?'location':'carton',outcome:source.outcome,omissions,
   items:source.snapshot.items.map(item=>item[5]==='unknown'?['','','',...item.slice(3)]:item.slice()),
   events:source.events.map((event,index)=>({id:event.id,sequence:index+1,input:event.observation.product?event.value:null,
      quantity:1,unit:'EA',observation:{...event.observation,product:event.observation.product?{...event.observation.product}:null}})),
 };
 if(!validatePortableInventory(record))return {status:'invalid'};
 return await isCurrent()?{status:'ready',record,isCurrent}:{status:'changed'};
}
