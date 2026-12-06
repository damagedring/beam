import { catalogCasePacks } from '../../domain/carton-verification.js';

export function locationTypeKey(v){return String(v??'').normalize('NFKC').trim().toUpperCase();}

export function createPickingLocationView({ $, document, getState, getLocationRules, getIndex, masterInfo, isEnglish, tr, esc }) {
function pickingLocationData(item){
 const state=getState();
 if(!item||!item.sku||item.conflict||item.unresolved||item.status==='정보 충돌'||item.status==='식별자 없음')return {reason:'SKU 확인 필요',groups:[]};
 if(!state.data.loc.length)return {reason:'위치 자료를 불러오세요',groups:[]};
 const ix=getIndex(state.data);if(!ix.locationTypePresent)return {reason:'위치 유형 열을 연결한 자료를 다시 불러오세요',groups:[]};
 const barcode=item.barcode||'',related=[...new Set([...(ix.locBySku.get(item.sku)||[]),...(barcode?ix.locByBarcode.get(barcode)||[]:[])])];
 if(related.some(r=>barcode&&r.barcode===barcode&&r.sku&&r.sku!==item.sku))return {reason:'SKU·Barcode 위치 정보 충돌',groups:[]};
 if(related.some(r=>barcode&&r.barcode===barcode&&!r.sku))return {reason:'위치 자료의 SKU 확인 필요',groups:[]};
 const rules=getLocationRules(state.data.raw),eligible=new Set(rules.eligibleTypes);
 if(!eligible.size)return {reason:isEnglish()?'Set eligible types in Location display rules':'위치 표시 규칙에서 피킹 유형을 지정하세요',groups:[]};
 const typeOf=r=>locationTypeKey(r.locationType),missingType=related.some(r=>!typeOf(r)),picking=related.filter(r=>eligible.has(typeOf(r))&&r.sku===item.sku);
 if(picking.some(r=>!String(r.loc||'').trim()))return {reason:isEnglish()?'Picking location needs verification':'피킹 위치 정보 확인 필요',groups:[]};
 const typed=picking.filter(r=>String(r.loc||'').trim());
 if(!typed.length)return {reason:missingType?'위치 유형 열을 연결한 자료를 다시 불러오세요':'NEW LOCATION',groups:[]};
 if(new Set(typed.map(r=>r.warehouse||'')).size>1)return {reason:'복수 창고 위치 · 창고 확인 필요',groups:[]};
 const zoneByLoc=new Map();
 for(const row of typed){
  const loc=row.loc, zone=String(row.zone??'').trim();
  const previous=zoneByLoc.get(loc)||'';
  if(zone&&previous&&zone!==previous)return {reason:'같은 Loc의 Zone 정보 충돌',groups:[]};
  if(!zoneByLoc.has(loc)||zone)zoneByLoc.set(loc,zone);
 }
 const groups=new Map();for(const [loc,explicit] of zoneByLoc){
  const at=rules.zoneSeparator?loc.indexOf(rules.zoneSeparator):-1;
  const zone=explicit||(at>0?loc.slice(0,at).trim():'');
  if(!groups.has(zone))groups.set(zone,[]);groups.get(zone).push(loc);
 }
 return {reason:'',missingType,putaway:[...new Set(typed.map(r=>r.putawayZone).filter(Boolean))],groups:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([zone,locs])=>({zone,locs:locs.sort()}))};
}
function outboundLocation(item){
 const state=getState();
 if(!item||item.conflict)return [];
 const master=!item.sku&&item.value?masterInfo(state.data,{kind:'code',barcode:item.value}):null;
 if(master?.conflict)return [];
 const pick=pickingLocationData({...item,sku:item.sku||master?.sku||''});
 return pick.reason?[]:pick.groups.flatMap(group=>group.locs);
}
function pickingLocationText(item){const info=pickingLocationData(item);if(info.reason)return '';return (isEnglish()?'Picking location · ':'피킹 위치 · ')+info.groups.flatMap(g=>g.locs).join(', ')+(info.missingType?(isEnglish()?' · Some location types need verification':' · 일부 위치 유형 확인 필요'):'');}
function pickingLocationLine(item){if(getState().availabilityEnabled!==true)return '';const value=pickingLocationText(item);return value?'<div class="small">'+esc(value)+'</div>':'';}
function pickingLocationInfo(last){
 if(!last)return {reason:'마지막 입력 없음',groups:[]};
 if(!last.sku||last.status==='정보 충돌')return {reason:'SKU 확인 필요',groups:[]};
 const receipt=getState().receipt;
 const assigned=receipt&&last.assignedReceipt===receipt&&!last.pending;
 // Store-wide exceptions can still have a known SKU and an eligible location.
 if(!assigned&&!(receipt&&last.outsideStore))return {reason:'현재 오더에 배정된 상품의 위치를 확인하세요',groups:[]};
 return pickingLocationData(last);
}
function appendRackRoute(node,pack){
 const route=document.createElement('div');route.className='picking-route';
 const label=document.createElement('span');label.className='picking-route-pack';
 label.textContent='['+pack+' / FULL]';
 label.setAttribute('aria-label',isEnglish()?pack+' units per full case':'한 박스당 '+pack+'개');
 const ns='http://www.w3.org/2000/svg',arrow=document.createElementNS(ns,'svg'),shape=document.createElementNS(ns,'path');
 arrow.setAttribute('viewBox','0 0 24 16');arrow.setAttribute('aria-hidden','true');arrow.setAttribute('focusable','false');
 shape.setAttribute('d','M0 5h14V0l10 8-10 8v-5H0z');arrow.append(shape);
 route.append(label,arrow);node.append(route);return route;
}
function drawPickingLocation(last){
 drawLocationCard(last,$('overviewPutaway'),$('lastScannedPicking'),pickingLocationInfo);
}
function drawPhysicalPickingLocation(last){
 drawLocationCard(last,$('physicalPutaway'),$('physicalLastPicking'),pickingLocationData);
}
function drawLocationCard(last,card,node,describe){
 node.replaceChildren();card.hidden=getState().availabilityEnabled!==true||!last;if(card.hidden)return;
 const info=describe(last);
 if(info.reason){const note=document.createElement('p');note.className='picking-note';note.textContent=info.reason==='NEW LOCATION'?(isEnglish()?'New location':'신규 위치'):tr(info.reason);node.append(note);return;}
 const single=info.groups.length===1&&info.groups[0].locs.length===1&&!!info.groups[0].zone&&!info.missingType;
 const pack=single?catalogCasePacks(getIndex(getState().data).skuBySku.get(last.sku)).get(last.sku):null;
 const destination=pack>1?appendRackRoute(node,pack):node;
 for(const group of info.groups){const section=document.createElement('div');section.className=single?'picking-zone-group picking-zone-single':'picking-zone-group';const title=document.createElement('strong');title.textContent=group.zone||(isEnglish()?'Zone needs verification':'구역 확인 필요');title.setAttribute('aria-label',group.zone?'Zone · '+group.zone:(isEnglish()?'Zone needs verification':'구역 확인 필요'));section.append(title);for(const loc of group.locs){const row=document.createElement('span');row.className='picking-loc';row.textContent=loc;row.setAttribute('aria-label',(isEnglish()?'Location · ':'위치 · ')+loc);section.append(row);}destination.append(section);}
 if(info.missingType){const note=document.createElement('p');note.className='picking-note';note.textContent=tr('위치 유형 열을 연결한 자료를 다시 불러오세요');node.append(note);}
 if(info.putaway?.length&&!(info.groups.length===1&&info.putaway.length===1&&info.putaway[0]===info.groups[0].zone)){const note=document.createElement('p');note.className='picking-note';note.textContent=(isEnglish()?'Putaway zone · ':'적치 구역 · ')+info.putaway.join(' / ');node.append(note);}
 if(info.groups.some(g=>!g.zone)){const note=document.createElement('p');note.className='picking-note';note.textContent=isEnglish()?'Verify the zone for this location':'이 위치의 구역을 확인하세요.';node.append(note);}
 if(info.groups.length>1||info.groups[0]?.locs.length>1){
  const note=document.createElement('p');note.className='picking-note';
  note.textContent=info.groups.length>1
   ?(isEnglish()?'Multiple zones · destination not selected':'구역이 여러 곳입니다. 적치 위치를 확인하세요.')
   :(isEnglish()?'Multiple locations · destination not selected':'위치가 여러 곳입니다. 적치 위치를 확인하세요.');
  node.append(note);
 }
}


 return { pickingLocationData, outboundLocation, pickingLocationLine, drawPickingLocation, drawPhysicalPickingLocation };
}
