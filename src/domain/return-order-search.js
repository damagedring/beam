import { addReferenceMatch, addReferenceText, referenceKey, textReferenceMatches } from './reference-search.js';
import { trackingNumericCore } from './search-keys.js';

const indexes=new WeakMap();
export function returnOrderClues(core){
 const cached=indexes.get(core);if(cached)return cached;
 const codes=new Map(),originalCodes=new Map(),originalWaybills=new Map(),names=new Map();
 for(const [id,rows] of core.rawByReceipt){
  addReferenceMatch(codes,id,id);
  for(const row of rows){
   for(const value of [row.storeCode,row.sku,row.barcode])addReferenceMatch(codes,value,id);
   addReferenceMatch(codes,row.originalTracking,id);
   addReferenceMatch(originalCodes,row.originalTracking,id);
   addReferenceMatch(originalWaybills,trackingNumericCore(row.originalTracking),id);
   for(const value of [row.name,row.brand])addReferenceText(names,value,id);
  }
 }
 const projection={codes,originalCodes,originalWaybills,names};indexes.set(core,projection);return projection;
}

export function matchingReturnCodes(index,query){
 return new Set([...(index.codes.get(referenceKey(query))??[]),...(index.originalWaybills.get(trackingNumericCore(query))??[])]);
}
export function matchingOriginalWaybills(index,query){
 return new Set([...(index.originalCodes.get(referenceKey(query))??[]),...(index.originalWaybills.get(trackingNumericCore(query))??[])]);
}
export const matchingReturnDescriptions=(index,query)=>new Set(textReferenceMatches(index.names,query));
