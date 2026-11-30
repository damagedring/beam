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
 if(!getState().receipt||last.assignedReceipt!==getState().receipt||last.pending)return {reason:'현재 오더에 배정된 상품의 위치를 확인하세요',groups:[]};
 return pickingLocationData(last);
}
function drawPickingLocation(last){
 const node=$('lastScannedPicking'),card=$('overviewPutaway');node.replaceChildren();$('putawayLabel').textContent=isEnglish()?'Planned Location':'예정 Location';card.hidden=getState().availabilityEnabled!==true||!last;if(card.hidden)return;
 const info=pickingLocationInfo(last);
 if(info.reason){const note=document.createElement('p');note.className='picking-note';note.textContent=info.reason==='NEW LOCATION'?(isEnglish()?'New location':'신규 위치'):tr(info.reason);node.append(note);return;}
 for(const group of info.groups){const section=document.createElement('div');section.className='picking-zone-group';const title=document.createElement('strong');title.textContent=group.zone||(isEnglish()?'Zone needs verification':'구역 확인 필요');title.setAttribute('aria-label',group.zone?'Zone · '+group.zone:(isEnglish()?'Zone needs verification':'구역 확인 필요'));section.append(title);for(const loc of group.locs){const row=document.createElement('span');row.className='picking-loc';row.textContent=loc;row.setAttribute('aria-label',(isEnglish()?'Location · ':'위치 · ')+loc);section.append(row);}node.append(section);}
 if(info.missingType){const note=document.createElement('p');note.className='picking-note';note.textContent=tr('위치 유형 열을 연결한 자료를 다시 불러오세요');node.append(note);}
 if(info.putaway?.length&&!(info.groups.length===1&&info.putaway.length===1&&info.putaway[0]===info.groups[0].zone)){const note=document.createElement('p');note.className='picking-note';note.textContent=(isEnglish()?'Putaway zone · ':'적치 구역 · ')+info.putaway.join(' / ');node.append(note);}
 if(info.groups.some(g=>!g.zone)){const note=document.createElement('p');note.className='picking-note';note.textContent=isEnglish()?'Verify the zone for this location':'이 위치의 구역을 확인하세요.';node.append(note);}
 if(info.groups.length>1){const note=document.createElement('p');note.className='picking-note';note.textContent=isEnglish()?'Multiple zones · destination not selected':'구역이 여러 곳입니다. 적치 위치를 확인하세요.';node.append(note);}
}


 return { pickingLocationData, outboundLocation, pickingLocationLine, drawPickingLocation };
}
