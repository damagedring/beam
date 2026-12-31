import { referenceKey } from '../domain/reference-search.js';

// A link names one exact worksheet and its headers. The key role also
// identifies the namespace: receipt for Returns, id for original orders.
export const lookupFields=[
 ['id','원주문 연결 키','Original order key'],
 ['receipt','반품 접수 키','Return receipt key'],
 ['orderId','원주문 번호','Original order number'],
 ['originalTracking','원송장번호','Original waybill'],
 ['phone','고객 전화번호','Customer phone'],
 ['customerName','고객명','Customer name'],
 ['sku','상품 코드','SKU'],
 ['barcode','상품 바코드','Barcode'],
].map(([id,label,labelEn])=>({id,label,labelEn}));
const contact=['phone','customerName'];
const invalid=()=>Error('Check linked worksheet keys and headers.');

export function validateOrderLinks(entries){
 if(!Array.isArray(entries)||entries.length>6)throw invalid();
 const names=new Set();
 return entries.map(entry=>{
  const {sheetName,headerNames}=entry??{};
  if(typeof sheetName!=='string'||!sheetName.trim()||sheetName.length>1024||names.has(sheetName)||
     !headerNames||typeof headerNames!=='object'||Array.isArray(headerNames))throw invalid();
  names.add(sheetName);
  const order=Object.hasOwn(headerNames,'id'),receipt=Object.hasOwn(headerNames,'receipt');
  if(order===receipt)throw invalid();
  const seen=new Set();
  for(const [field,name] of Object.entries(headerNames)){
   if(!lookupFields.some(f=>f.id===field)||receipt&&field!=='receipt'&&!contact.includes(field)||
      typeof name!=='string'||!name.trim()||name.length>1024||seen.has(name))throw invalid();
   seen.add(name);
  }
  return {sheetName,headerNames:{...headerNames}};
 });
}

export function linkedHeader(entry,rows){
 const matches=[];
 for(const [headerRow,row] of rows.slice(0,100).entries()){
  const columns={};
  for(const [field,name] of Object.entries(entry.headerNames)){
   const index=row.indexOf(name);
   if(index<0||row.lastIndexOf(name)!==index)break;
   columns[field]=index;
  }
  if(Object.keys(columns).length===Object.keys(entry.headerNames).length)matches.push({headerRow,columns});
 }
 if(matches.length!==1)throw invalid();
 return matches[0];
}

// Consume only typed columns. Never cross-product orders with contacts or
// infer a relationship between unrelated physical row positions.
export function linkedRecords(rows,columns,core){
 return rows.map(row=>{
  const values=Object.fromEntries(Object.entries(columns).map(([field,col])=>[field,String(row[col]??'').trim()]));
  const {id,receipt,orderId,sku,barcode}=values,key=id??receipt;
  if(!key||Object.values(values).some(value=>value.length>4096))throw invalid();
  const record=core.contactRecord(key,values);
  // Do not retain the display sidecar from a supplemental contact.
  return {id:key,...record,orderId,sku,barcode};
 });
}

export function joinOrderLinks(result,parts){
 const groups=new Map(),receipts=new Set(result.raw.map(row=>row.receipt));
 const base=result.phoneOrders??[],orders=[],contacts=[];
 const linkedOrders=parts.some(({entry})=>entry.headerNames.id);
 const hasAlias=parts.some(({entry})=>entry.headerNames.orderId);
 let incomplete=false;
 function add(row){
  let group=groups.get(row.id);
  if(!group){
   group={aliases:new Set(),phones:new Set(),names:new Set(),shipments:new Set(),rows:[],product:false};
   groups.set(row.id,group);
  }
  if(row.orderId)group.aliases.add(row.orderId);
  if(row.phoneKey)group.phones.add(row.phoneKey);
  if(row.customerNameKey)group.names.add(row.customerNameKey);
  if(row.originalTracking)group.shipments.add(row.originalTracking);
  if(row.sku||row.barcode)group.product=true;
  group.rows.push(row);
 }

 for(const {entry,rows} of parts){
  if(!rows.length)incomplete=true;
  for(const row of rows){
   if(entry.headerNames.id)add(row);
   else if(receipts.has(row.id)&&(row.phoneKey||row.customerNameKey))contacts.push(row);
   else incomplete=true;
  }
 }
 // A complete legacy sheet uses visible order IDs, never internal join keys.
 // With no alias column its IDs can also supply the explicit join.
 const legacy=new Map();
 for(const row of base){
  // An exact merge is one identity, including when validation rejects it.
  if(!hasAlias&&groups.has(row.id)){
   add(row);
   continue;
  }
  if(!legacy.has(row.id))legacy.set(row.id,[]);
  legacy.get(row.id).push(row);
 }
 // A rejected key still claims every identifier and shipment it declared.
 const owners=new Map(),unresolvedShipments=new Set();
 for(const [key,group] of groups){
  for(const id of hasAlias?group.aliases:[key]){
   const name=referenceKey(id);
   if(!owners.has(name))owners.set(name,key);
   else if(owners.get(name)!==key)owners.set(name,null);
  }
 }
 // Complete legacy orders keep their independent contact and shipment paths.
 // Only identical stable keys without an alias belong to the same namespace.
 const disputedIds=new Set();
 for(const id of legacy.keys()){
  const name=referenceKey(id);
  if(owners.has(name)&&(hasAlias||owners.get(name)!==id))disputedIds.add(name);
 }
 if(disputedIds.size)incomplete=true;
 for(const [key,group] of groups){
  const id=hasAlias?group.aliases.values().next().value:key;
  const ambiguous=owners.get(referenceKey(id))!==key||hasAlias&&(group.aliases.size!==1||legacy.has(id));
  if(ambiguous||group.phones.size>1||group.names.size>1||group.shipments.size>1||
     !group.product||!group.phones.size&&!group.names.size){
   for(const originalTracking of group.shipments)unresolvedShipments.add(originalTracking);
   incomplete=true;continue;
  }
  for(const row of group.rows)orders.push({...row,id});
 }
 if(linkedOrders)for(const rows of legacy.values())for(const row of rows)orders.push(row);
 const combined=[...(result.reverseContacts??result.raw.phoneRecords??[]),...contacts];
 if(orders.length>200000||combined.length>200000)throw invalid();
 if(linkedOrders)result.linkedOrders=orders;
 if(unresolvedShipments.size||disputedIds.size)result.orderConflicts={unresolvedShipments,disputedIds};
 if(contacts.length)result.reverseContacts=combined;
 return incomplete;
}
