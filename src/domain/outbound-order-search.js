import { addReferenceMatch, addReferenceText, referenceKey, textReferenceMatches } from './reference-search.js';

const projections=new WeakMap();
function searchProjection(index) {
 const existing=projections.get(index);if(existing)return existing;
 const orders=new Map(),cartons=new Map(),labels=new Map(),batches=new Map(),products=new Map(),text=new Map();
 for(const group of index.groups.values()){
  for(const value of [group.id,group.external]){
   addReferenceMatch(orders,value,group);addReferenceText(text,value,group);
  }
  addReferenceMatch(batches,group.das,group);addReferenceText(text,group.das,group);
  for(const value of [...group.stores,...(group.countries??[])])addReferenceText(text,value,group);
  for(const [label,rows] of group.boxes){
   if(label){
    const key=referenceKey(label);
    addReferenceMatch(cartons,label,group);addReferenceText(text,label,group);
    if(!labels.has(key))labels.set(key,label);
    else if(labels.get(key)!==label)labels.set(key,'');
   }
   for(const row of rows.values())addReferenceMatch(products,row.caseInput?.code??row.verification?.caseBarcode,group);
  }
  for(const row of group.totals?.values()??[]){
   addReferenceMatch(products,row.sku,group);addReferenceMatch(products,row.barcode,group);
   addReferenceText(text,row.name,group);addReferenceText(text,row.brand,group);
  }
 }
 const value={orders,cartons,labels,batches,products,text};projections.set(index,value);return value;
}

export function cartonSearch(index,query){
 if(!referenceKey(query))return [];
 const {text}=searchProjection(index), matches=new Set(textReferenceMatches(text,query)), selected=[];
 if(!matches.size)return selected;
 for(const group of index.groups.values()){
  if(matches.has(group))selected.push(group);
  if(selected.length===50)break;
 }
 return selected;
}

export function exactOutboundCarton(index,query){
 const key=referenceKey(query);
 if(!index||!key)return {kind:'missing'};
 const {cartons,labels}=searchProjection(index),hits=cartons.get(key);
 if(!hits?.size)return {kind:'missing'};
 const box=labels.get(key);
 return hits.size===1&&box?{kind:'match',group:[...hits][0],box}:{kind:'ambiguous'};
}

export function outboundCandidates(index,query){
 const key=referenceKey(query);
 if(!key)return {groups:[],exact:null,carton:'',openOrder:false};
 const {orders,cartons,labels,batches,products}=searchProjection(index);
 const order=orders.get(key),box=cartons.get(key),batch=batches.get(key),product=products.get(key);
 const hits=new Set([...(batch??[]),...(order??[]),...(box??[]),...(product??[])]);
 if(hits.size){
  const exact=hits.size===1&&!batch?[...hits][0]:null;
  const carton=box?labels.get(key):'';
  return {groups:batch&&!order&&!box&&!product?[...hits]:[...hits].slice(0,50),exact,carton:order||product||batch?'':carton,openOrder:!!(exact&&order&&!box),exactBatch:!!(batch&&!order&&!box&&!product)};
 }
 const groups=cartonSearch(index,key);
 return {groups,exact:groups.length===1?groups[0]:null,carton:'',openOrder:false};
}
