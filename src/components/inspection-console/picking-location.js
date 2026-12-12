const lastPaint=new WeakMap();

function appendRackRoute(node,pack,isEnglish){
 const document=node.ownerDocument;
 const route=document.createElement('div');route.className='picking-route';
 const label=document.createElement('span');label.className='picking-route-pack';
 label.textContent='['+pack+' / FULL]';
 label.setAttribute('aria-label',isEnglish()?pack+' units per full case':'한 박스당 '+pack+'개');
 const ns='http://www.w3.org/2000/svg',arrow=document.createElementNS(ns,'svg'),shape=document.createElementNS(ns,'path');
 arrow.setAttribute('viewBox','0 0 24 16');arrow.setAttribute('aria-hidden','true');arrow.setAttribute('focusable','false');
 shape.setAttribute('d','M0 5h14V0l10 8-10 8v-5H0z');arrow.append(shape);
 route.append(label,arrow);node.append(route);return route;
}
export function paintPickingLocation(card,node,{enabled,last,info,pack,isEnglish,tr}){
 card.hidden=!enabled||!last;
 const stamp=card.hidden?'':JSON.stringify([info,pack,isEnglish()]);
 if(lastPaint.get(node)===stamp)return;
 lastPaint.set(node,stamp);
 node.replaceChildren();
 if(card.hidden)return;
 const document=node.ownerDocument;
 if(info.reason){const note=document.createElement('p');note.className='picking-note';note.textContent=info.reason==='NEW LOCATION'?(isEnglish()?'New location':'신규 위치'):tr(info.reason);node.append(note);return;}
 const single=info.groups.length===1&&info.groups[0].locs.length===1&&!!info.groups[0].zone&&!info.missingType;
 const destination=single&&pack>1?appendRackRoute(node,pack,isEnglish):node;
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
