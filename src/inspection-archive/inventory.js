import { archiveCanonicalBytes } from './canonical-json.js';
import { validInventoryObservation } from '../platform/inventory-observation.js';

const known='contacts,providerState,referenceWorkbook,siblings,undoActions';
const validOmissions=new Set([...known.split(','),'pastePhysicalTime','unverifiedInput']);
const checked=(value,max=200)=>typeof value==='string'&&!!value.length&&value.length<=max&&value.isWellFormed();
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value));
const sameShape=(value,expected)=>value&&typeof value==='object'&&Object.keys(value).sort().join(',')===expected;

export function validatePortableInventory(value){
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

export async function loadPortableInventory({source,isCurrent},{signal}={}){
 signal?.throwIfAborted();
 if(source.snapshot?.version!==3||!source.events.length||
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
