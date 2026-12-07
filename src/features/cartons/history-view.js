import { createInspectionHistory } from '../../platform/inspection-history.js';

const perPage=60;
export function createInspectionHistoryView({view,l,workspaceId,run,page,isOpen,matchFolderText}) {
 const {body,input,row,el,button}=view;
 const history=createInspectionHistory(workspaceId);
 const title=()=>l('출고 · 재고 완료 기록','Saved Outbound · Inventory');
 const caption=entry=>[entry.kind==='outbound'?l('출고','Outbound'):l('재고','Inventory'),
  entry.group,entry.box??l('Location 전체','Whole location')].join(' · ');
 const date=value=>new Date(value).toLocaleString();
 function paged(target,draw,count){
  const actions=el('div','','work-folder-nav');
  let index=0;
  const prev=button(l('이전','Previous'),()=>{index--;paint();},'work-folder-tertiary');
  const next=button(l('다음','Next'),()=>{index++;paint();},'work-folder-tertiary');
  const position=el('span');
  const pages=Math.max(1,Math.ceil(count/perPage));
  function paint(){
   draw(index*perPage,(index+1)*perPage);
   position.textContent=(index+1)+' / '+pages;
   prev.disabled=index===0;next.disabled=index===pages-1;
  }
  actions.append(prev,position,next);target.append(actions);actions.hidden=pages===1;paint();
 }
 async function directory(back,query=''){
  const entries=await history.list();if(!isOpen())return;
  page(title(),back);
  const search=input(l('오더 · 박스 · 위치 검색','Search order, carton, or location'));
  const region=el('section');search.value=query;
  const paint=()=>{
   const choices=entries.filter(entry=>matchFolderText([caption(entry),entry.external].join(' '),search.value));
   const list=el('div','','work-folder-list');region.replaceChildren(list);
   if(!choices.length){
    list.append(el('p',l('확인할 완료 기록이 없어요.','No saved completions to show.')));return;
   }
   paged(region,(start,end)=>list.replaceChildren(...choices.slice(start,end).map(entry=>
    row(caption(entry),date(entry.completedAt),()=>void run(()=>detail(entry,()=>void run(()=>directory(back,search.value))))))),choices.length);
  };
  search.oninput=paint;body.append(search,region);paint();
 }
 async function detail(entry,back){
  const record=await history.read(entry);if(!isOpen())return;
  page(caption(entry),back);
  if(!record){body.append(el('p',l('이 기록은 더 이상 이 브라우저에 없어요.','This record is no longer available in this browser.')));return;}
  body.append(el('p',date(record.completedAt)+' · '+(record.outcome==='matched'?l('일치','Matched'):l('차이 있음','Difference recorded'))));
  body.append(el('p',l('읽기 전용 기록','Read-only record')));
  if(entry.external&&entry.external!==entry.group)body.append(el('p',entry.external));
  const list=el('div','','work-folder-list');
  if(record.snapshot){
   body.append(list);
   const {items}=record.snapshot;
   paged(body,(start,end)=>list.replaceChildren(...items.slice(start,end).map(([sku,code,name,expected,actual,status])=>{
    const item=el('article','','work-folder-row-copy work-folder-archive-entry');
    item.append(el('strong',name||sku||code||l('미확인 상품','Unverified item')));
    const ids=[sku,code].filter(Boolean).join(' · ');
    if(ids)item.append(el('small',ids));
    const state=status==='conflict'?l('정보 충돌','Identity conflict'):status==='unknown'?l('예정 외','Not planned'):'';
    item.append(el('span',[l('예정 ','Expected ')+expected+' · '+l('실물 ','Counted ')+actual,state].filter(Boolean).join(' · ')));
    return item;
   })),items.length);
  }else{
   body.append(el('p',l('당시 대조표는 저장되지 않아 스캔 기록만 보여요.','Only the captured scans are available; the original comparison was not stored.')));
   body.append(list);
   const {events}=record;
   paged(body,(start,end)=>list.replaceChildren(...events.slice(start,end).map(event=>{
    const item=el('article','','work-folder-row-copy work-folder-archive-entry');
    item.append(el('strong',event.value));
    const unit=event.unit==='case'?'FULL'+(event.caseUnitsOverride?' · '+event.caseUnitsOverride+' EA':''):'1 EA';
    item.append(el('small',[event.product?.name,unit,date(event.at)].filter(Boolean).join(' · ')));
    return item;
   })),events.length);
  }
 }
 return {title,directory};
}
