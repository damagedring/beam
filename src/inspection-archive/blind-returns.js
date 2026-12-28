import {legacyReturnWorkbookRowLimit} from '../domain/legacy-return-limits.js';
import { archiveCanonicalBytes } from './canonical-json.js';

const omissions=['actionHistory','contacts','localTimeZone','productLabels','providerState','referenceWorkbook','siblings','unverifiedInput'];
const itemLimit=100000;
const token=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&value.isWellFormed()&&!/[\u0000-\u001f\u007f]/u.test(value);
const hash=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const condition=value=>value==='SELLABLE'||value==='NON_SELLABLE';
const quantity=value=>Number.isSafeInteger(value)&&value>0;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys;
function utc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return null;
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return null;
 const canonical=date.toISOString();
 return canonical===value||(value.length===20&&canonical.replace('.000Z','Z')===value)?canonical:null;
}
const canonicalDate=value=>!!value&&utc(value)===value;
const itemKey=(sku,grade)=>JSON.stringify([sku,grade]);

function validComparison(value){
 if(!exact(value,'basis,rows')||value.basis!=='legacy-checked-xlsx'||
    !Array.isArray(value.rows)||!value.rows.length||value.rows.length>legacyReturnWorkbookRowLimit)return false;
 const seen=new Set();
 let total=0,known=false;
 for(const row of value.rows){
  if(!exact(row,'checked,sku,source')||!token(row.sku,160)||row.sku!==row.sku.trim()||
     !token(row.source,80)||seen.has(row.sku))return false;
  seen.add(row.sku);
  if(row.checked===null)continue;
  if(!Number.isSafeInteger(row.checked)||row.checked<0||!Number.isSafeInteger(total+row.checked))return false;
  total+=row.checked;known=true;
 }
 return known;
}
export function validatePortableBlind(value){
 const hasComparison=value&&Object.hasOwn(value,'comparison'), untracked=value&&Object.hasOwn(value,'untracked');
 if(!exact(value,(hasComparison?'comparison,':'')+'completedAt,events,items,omissions,originalCompletedAt,parentRevisionIds,revisionId,store,'+(untracked?'untracked,':'')+'waybill,workId,workflow')||
    hasComparison&&!validComparison(value.comparison)||
    untracked&&(value.untracked!==true||!/^LOCAL[0-9a-f]{32}$/i.test(value.waybill))||
    value.workflow!=='blind-returns'||!hash(value.workId)||!hash(value.revisionId)||
    !canonicalDate(value.originalCompletedAt)||!canonicalDate(value.completedAt)||value.completedAt<value.originalCompletedAt||
    !token(value.store,512)||!token(value.waybill,80)||!Array.isArray(value.parentRevisionIds)||
    value.parentRevisionIds.length>1||
    value.parentRevisionIds.some(id=>!hash(id)||id===value.revisionId)||
    !value.parentRevisionIds.length&&value.originalCompletedAt!==value.completedAt||
    !Array.isArray(value.omissions)||value.omissions.length!==omissions.length||
    new Set(value.omissions).size!==omissions.length||!omissions.every(key=>value.omissions.includes(key))||
    !Array.isArray(value.items)||!value.items.length||value.items.length>itemLimit||
    !Array.isArray(value.events)||!value.events.length||value.events.length>itemLimit)return false;
 const ids=new Set(),tally=new Map(),grades=new Map();
 let total=0;
 for(let index=0;index<value.events.length;index++){
  const e=value.events[index];
  if(!e||!exact(e,Object.hasOwn(e,'sourceEventId')?'at,grade,id,quantity,sequence,sku,sourceEventId,unit':'at,grade,id,quantity,sequence,sku,unit')||
     !token(e.id,256)||ids.has(e.id)||e.sequence!==index+1||!canonicalDate(e.at)||
     !token(e.sku,160)||!token(e.grade,40)||!quantity(e.quantity)||e.unit!=='EA'||
     Object.hasOwn(e,'sourceEventId')&&(!token(e.sourceEventId,256)||e.sourceEventId===e.id))return false;
  ids.add(e.id);
  total+=e.quantity;
  if(!quantity(total))return false;
  const key=itemKey(e.sku,e.grade);
  tally.set(key,(tally.get(key)??0)+e.quantity);
 }
 if(value.items.length!==tally.size)return false;
 const order=tally.entries();
 for(const row of value.items){
  if(!exact(row,'condition,grade,quantity,sku')||!token(row.sku,160)||!token(row.grade,40)||
     !condition(row.condition)||!quantity(row.quantity))return false;
  const next=order.next().value;
  if(next[0]!==itemKey(row.sku,row.grade)||next[1]!==row.quantity||
     grades.has(row.grade)&&grades.get(row.grade)!==row.condition)return false;
  grades.set(row.grade,row.condition);
 }
 return true;
}

export function preparePortableBlind(record){
 if(!validatePortableBlind(record))return null;
 const copy=structuredClone(record);
 for(const list of [copy.events,copy.items,copy.omissions,copy.parentRevisionIds]){
  for(const entry of list)if(typeof entry==='object')Object.freeze(entry);
  Object.freeze(list);
 }
 if(copy.comparison){
  for(const row of copy.comparison.rows)Object.freeze(row);
  Object.freeze(copy.comparison.rows);
  Object.freeze(copy.comparison);
 }
 return Object.freeze(copy);
}

const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',archiveCanonicalBytes(value))),
 byte=>byte.toString(16).padStart(2,'0')).join('');
const revisionId=(work,source)=>digest(['beam-blind-revision-v1',work,source.key,source.revision,source.finishedAt]);

export async function projectPortableBlind({record,original,parent}){
 if(![1,2].includes(record.version)||record.partial===true||record.clipped===true||
    !utc(record.finishedAt)||!utc(original?.finishedAt)||
    (parent&&!utc(parent.finishedAt))||!Array.isArray(record.events)||!record.events.length||
    record.events.length>itemLimit||!Array.isArray(record.gradeSheets))return null;
 const meanings=new Map(record.gradeSheets.map(sheet=>[sheet.code,sheet.condition]));
 const totals=new Map(),events=[];
 for(const [index,item] of record.events.entries()){
  const meaning=meanings.get(item.grade),at=utc(item.at);
  if(!condition(meaning)||!at)return null;
  const entry={id:item.id,sequence:index+1,at,sku:item.sku,grade:item.grade,quantity:item.qty,unit:'EA'};
  if(item.source!==undefined)entry.sourceEventId=item.source;
  events.push(entry);
  const key=itemKey(item.sku,item.grade);
  const row=totals.get(key)??{sku:item.sku,grade:item.grade,condition:meaning,quantity:0};
  row.quantity+=item.qty;totals.set(key,row);
 }
 const workId=await digest(['beam-blind-work-v1',original.key]);
 return {workflow:'blind-returns',workId,revisionId:await revisionId(workId,record),
  parentRevisionIds:parent?[await revisionId(workId,parent)]:[],
  originalCompletedAt:utc(original.finishedAt),completedAt:utc(record.finishedAt),store:record.store,waybill:record.waybill,
  ...(record.untracked?{untracked:true}:{}),items:[...totals.values()],events,omissions:[...omissions],
  ...(record.fieldInspection&&record.legacyReference?{comparison:{basis:'legacy-checked-xlsx',
   rows:record.legacyReference.rows.map(({sku,checked,source})=>({sku,checked,source}))}}:{})};
}

export async function portableSelection(selected,{signal}={}){
 const {repository,key,waybill,revision,historical=false,isSelected=()=>true}=selected??{};
 signal?.throwIfAborted();
 if(typeof repository?.readPortableSelection!=='function'||typeof isSelected!=='function')return {status:'unsupported'};
 const identify=()=>repository.readPortableSelection({key,waybill,revision,historical});
 try{
  if(!await isSelected())return {status:'changed'};
  const source=await identify();
  signal?.throwIfAborted();
  if(source.status!=='ready')return {status:source.status};
  const projected=await projectPortableBlind(source),record=projected&&preparePortableBlind(projected);
  if(!record)return {status:'unsupported'};
  const fingerprint=await digest(record);
  const isCurrent=async()=>{
   signal?.throwIfAborted();
   if(!await isSelected())return false;
   try{
    const refreshed=await identify();
    if(refreshed.status!=='ready')return false;
    const next=await projectPortableBlind(refreshed);
    const same=next&&await digest(next)===fingerprint;
    signal?.throwIfAborted();
    return !!same&&!!await isSelected();
   }catch(error){signal?.throwIfAborted();return false;}
  };
  if(!await isCurrent())return {status:'changed'};
  return {status:'ready',record,isCurrent};
 }catch(error){signal?.throwIfAborted();return {status:'damaged'};}
}
