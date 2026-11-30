import { trackingExactKey, trackingKey, trackingNumericCore } from '../../domain/search-keys.js';

export function createReturnTracking({ $, document, getState, getIndex, workReceiptGate, isEnglish, isB2C, noticeStrips }) {
 let trackingIndexCache=null;
 const l=(ko,en)=>isEnglish()?en:ko;
/* Return-tracking lookup: local-only, header-mapped, no numeric coercion. */
function drawOverviewTracking(rows){
 const values=new Map();for(const row of rows){const value=String(row.returnTracking??'').trim();if(!value)continue;const key=trackingKey(value)||value;const known=values.get(key);if(!known||(!known.includes('-')&&value.includes('-')))values.set(key,value);}
 $('overviewTracking').hidden=!getState().receipt||!values.size;
 $('overviewTrackingLabel').textContent=isEnglish()?'Return tracking':'반송장번호';
 $('overviewTrackingValues').replaceChildren(...[...values.values()].map(value=>{const el=document.createElement('span');el.textContent=value;return el;}));
}
// A paired scanner sentinel is not part of a domestic numeric waybill.
 // Only use the fallback for a whole, plausibly sized number; retain zeros.

function trackingIndex(){
 const {data}=getState(),core=getIndex(data);
 if(trackingIndexCache?.core===core)return trackingIndexCache;
 const exact=new Map(),normalized=new Map(),wrapped=new Map();
 const add=(map,key,id)=>{if(!key)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(id);};
 for(const r of data.raw){
  if(!r.returnTracking)continue;
  const key=trackingKey(r.returnTracking),digits=trackingNumericCore(r.returnTracking);
  add(exact,trackingExactKey(r.returnTracking),r.receipt);add(normalized,key,r.receipt);
  if(digits&&digits!==key)add(wrapped,digits,r.receipt);
 }
 return trackingIndexCache={core,exact,normalized,wrapped};
}
function trackingMatches(query,allow,all=false){
 if(!String(query??'').trim())return [];
 const ix=trackingIndex(),key=trackingKey(query);
 const scoped=matches=>[...(matches||[])].filter(allow);
 const exact=scoped(ix.exact.get(trackingExactKey(query)));if(all){const digits=trackingNumericCore(query);return [...new Set([...exact,...scoped(ix.normalized.get(key)),...(digits?[...scoped(ix.normalized.get(digits)),...scoped(ix.wrapped.get(digits))]:[])])];}if(exact.length)return exact;
 const normalized=scoped(ix.normalized.get(key));if(normalized.length)return normalized;
 const digits=trackingNumericCore(query);
 return digits?[...new Set([...scoped(ix.normalized.get(digits)),...scoped(ix.wrapped.get(digits))])]:[];
}
function trackingOrders(query){return trackingMatches(query,workReceiptGate());}

function trackingNotFound(){
 noticeStrips.show(isB2C()
  ?l('반송장번호를 찾지 못했어요. 고객명으로 검색해 주세요.','Return tracking number not found. Search by customer name.')
  :l('반송장번호를 찾지 못했어요. 매장명으로 검색해 주세요.','Return tracking number not found. Search by store name.'),{tone:'warning',announce:true});
}
 return { drawOverviewTracking, trackingMatches, trackingOrders, trackingNotFound };
}
