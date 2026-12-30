import {historyRowText} from '../../components/inspection-console/history-row.js';
import { createInspectionHistory } from '../../platform/inspection-history.js';
import { actionsPerPage, isInspectionEvidence } from '../../platform/inspection-action-history.js';

const perPage=60;
export function createInspectionHistoryView({view,l,workspaceId,run,page,isOpen,matchFolderText,archives}) {
 const {body,input,row,el,button}=view;
 const history=createInspectionHistory(workspaceId);
 const title=()=>l('출고 · 재고 완료 기록','Saved Outbound · Inventory');
 const workflow=entry=>entry.kind==='outbound'?l('출고검수','Outbound inspection'):l('재고검수','Inventory inspection');
 const caption=entry=>[entry.kind==='outbound'?l('출고','Outbound'):l('재고','Inventory'),
  entry.group,entry.box??l('Location 전체','Whole location')].join(' · ');
 const dates=new Map();
 const date=(value,zone,includeZone=false)=>{
  const key=zone||'';
  if(!dates.has(key)){
   const format={year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'};
   if(dates.size>=32)dates.clear();
   try{dates.set(key,{format:new Intl.DateTimeFormat(undefined,{...format,timeZone:zone}),zone});}
   catch{dates.set(key,{format:new Intl.DateTimeFormat(undefined,format)});}
  }
  const clock=dates.get(key);
  return clock.format.format(new Date(value))+(includeZone&&clock.zone?' · '+clock.zone:'');
 };
 function paged(target,draw,count,size=perPage){
  const actions=el('div','','work-folder-nav');
  let index=0;
  const prev=button(l('이전','Previous'),()=>paint(index-1),'work-folder-tertiary');
  const next=button(l('다음','Next'),()=>paint(index+1),'work-folder-tertiary');
  const position=el('span');
  position.setAttribute('aria-live','polite');
  const pages=Math.max(1,Math.ceil(count/size));
  function paint(nextIndex){
   index=Math.max(0,Math.min(pages-1,nextIndex));
   draw(index*size,(index+1)*size,index);
   position.textContent=(index+1)+' / '+pages;
   prev.disabled=index===0;next.disabled=index===pages-1;
  }
  actions.append(prev,position,next);target.append(actions);actions.hidden=pages===1;paint(0);
 }
 async function directory(back,query=''){
  const entries=await history.list();if(!isOpen())return;
  page(title(),back);
  const search=input(l('오더 · 박스 · 위치 검색','Search order, carton, or location'));
  const region=el('section');search.value=query;
  const scope=entry=>[...new Set([entry.external,entry.group,entry.box??l('Location 전체','Whole location')].filter(Boolean))].join(' · ');
  const rowText=(entry,summary)=>historyRowText({
   at:entry.completedAt,workflow:workflow(entry),quantity:summary?.actual??null,
   quantityLabel:l('실물 수량','Counted'),difference:summary?discrepancy(summary):l('차이 정보 없음','Discrepancies unavailable'),
   scope:scope(entry),
  },l);
  const discrepancy=summary=>{
   const values=[
    [summary.short,l('부족','Short')], [summary.excess,l('초과','Excess')], [summary.unverified,l('미확인','Unverified')],
   ].filter(([qty])=>qty>0).map(([qty,label])=>label+' '+qty+' EA');
   return values.join(' · ')||(summary.difference||summary.identityConflict
    ?l('차이 있음 · 세부 수량 정보 없음','Difference recorded · quantities unavailable')
    :l('수량 일치','Quantities matched'));
  };
  const snapshots=new Map();
  const snapshotFor=entry=>{
   if(snapshots.has(entry.key))return snapshots.get(entry.key);
   const snapshot=history.readResult(entry).then(result=>{
    const items=result.record?.snapshot?.items;
    if(!items)return null;
    const totals={actual:0,short:0,excess:0,unverified:0,difference:result.record.outcome==='difference',identityConflict:false};
    for(const [,,,expected,actual,status] of items){
     totals.actual+=actual;
     if(status)totals.unverified+=actual;
     if(status==='conflict')totals.identityConflict=true;
     if(!status)totals.excess+=Math.max(0,actual-expected);
     if(status!=='conflict')totals.short+=Math.max(0,expected-actual);
    }
    return totals;
   });
   snapshots.set(entry.key,snapshot);return snapshot;
  };
  const paint=()=>{
   const choices=entries.filter(entry=>matchFolderText([caption(entry),scope(entry),workflow(entry),rowText(entry).title].join(' '),search.value));
   const list=el('div','','work-folder-list');region.replaceChildren(list);
   if(!choices.length){
    list.append(el('p',l('확인할 완료 기록이 없어요.','No saved completions to show.')));return;
   }
   paged(region,(start,end)=>{
    const page=choices.slice(start,end).map(entry=>{
     const {title:titleText,detail:meta}=rowText(entry);
     return {entry,node:row(titleText,meta,()=>void run(()=>detail(entry,()=>void run(()=>directory(back,search.value)))))};
    });
    list.replaceChildren(...page.map(item=>item.node));
    let index=0;
    async function readPage(){
     while(index<page.length){
      const {entry,node}=page[index++];
      if(!node.isConnected)return;
      const summary=await snapshotFor(entry);
      if(!node.isConnected)return;
      node.querySelector('small').textContent=rowText(entry,summary).detail;
     }
    }
    for(let worker=0;worker<3;worker++)void readPage();
   },choices.length);
  };
  search.oninput=paint;body.append(search,region);paint();
 }
 const message = status => ({
  missing:l('이 기록이 이 브라우저에 없어요.','This record is missing from this browser.'),
  changed:l('기록이 변경됐어요. 목록에서 다시 열어 주세요.','The record changed. Reopen it from the list.'),
  expired:l('이 기록의 보관 기간이 지났어요.','This record’s retention period ended.'),
  unsupported:l('이 기록 형식은 이 버전에서 읽을 수 없어요.','This version cannot read this record format.'),
  unavailable:l('저장소에서 기록을 읽지 못했어요. 다시 시도해 주세요.','Could not read the record. Try again.'),
  'missing-page':l('이 페이지의 일부 또는 전체 스캔 기록이 없어요.','Some or all events on this page are missing.'),
 })[status] || l('이 기록을 확인할 수 없어요.','This record could not be verified.');
 const card = title => {
  const item=el('article','','work-folder-row-copy work-folder-archive-entry');
  item.append(el('strong',title));
  return item;
 };
 function summary(region,entry,record) {
  const list=el('div','','work-folder-list');
  if(!record.snapshot){
   const issue=record.snapshotStatus;
   region.append(el('p',issue==='clipped'
    ? l('식별자가 저장 한도를 넘어 당시 대조표가 없어요.','An identifier exceeded the storage limit, so the original comparison is unavailable.')
    : l('당시 대조표는 저장되지 않았어요.','The original comparison is unavailable.')));
   const {covered,excess,unverified}=entry.progress;
   region.append(el('p',l('저장된 실물 ','Saved quantity ')+(covered+excess+unverified)+' EA'));
   return;
  }
  if(record.snapshotStatus==='legacy-limits')region.append(el('p',
   l('이전 기록의 일부 문자가 잘렸을 수 있어요.','Some text in this older record may have been clipped.')));
  region.append(list);
  const {items,rules}=record.snapshot;
  paged(region,(start,end)=>list.replaceChildren(...items.slice(start,end).map(([sku,code,name,expected,actual,status],index)=>{
   const item=card(name||sku||code||l('미확인 상품','Unverified item'));
   const ids=[sku,code].filter(Boolean).join(' · ');
   if(ids)item.append(el('small',ids));
   const state=status==='conflict'?l('정보 충돌','Identity conflict'):status==='unknown'?l('예정 외','Not planned'):'';
   item.append(el('span',[l('예정 ','Expected ')+expected+' · '+l('실물 ','Counted ')+actual,state].filter(Boolean).join(' · ')));
   const rule=rules?.[start+index];
   if(rule?.slice(1).some(value=>value!==null)||rule?.[0]){
    const [caseCode,hint,verified,catalog]=rule;
    const values=[caseCode,verified?l('검증 기준 ','Verified pack ')+verified+' EA':'',
     hint?l('포장 단위 ','Case hint ')+hint+' EA':'',catalog?l('상품 기준 ','Catalog pack ')+catalog+' EA':''];
    item.append(el('small',['FULL',...values.filter(Boolean)].join(' · ')));
   }
   return item;
  })),items.length);
 }
 function effectiveScans(region,events) {
  const list=el('div','','work-folder-list');region.append(list);
  paged(region,(start,end)=>list.replaceChildren(...events.slice(start,end).map((event,index)=>{
   const item=card('#'+(start+index+1)+' · '+(event.product?.name||event.value));
   const quantity=event.caseUnitsOverride??event.recordedCaseQuantity;
   const unit=event.unit==='case'?'FULL · '+(quantity?quantity+' EA':l('수량 기록 없음','Quantity not recorded')):'1 EA';
   item.append(el('small',[event.product?.name?event.value:'',unit,date(event.at)].filter(Boolean).join(' · ')));
   return item;
  })),events.length);
 }
 function actionRow(action) {
  const labels={scan:l('스캔','Scan'),adjust:l('수량 수정','Quantity correction'),undo:l('되돌림','Undo'),reclassify:l('기준 재대조','Reference reclassification'),
   'box-open':l('작은 박스 열기','Inner box opened'),'box-close':l('작은 박스 닫기','Inner box closed')};
  const item=card('#'+action.sequence+' · '+labels[action.kind]+(action.product?.name?' · '+action.product.name:''));
  const quantities=action.kind==='scan'?(action.unit==='case'?'FULL · ':'')+action.quantity+' EA':
   action.kind==='adjust'?action.before+' → '+action.quantity+' EA':action.kind==='undo'?action.before+' → 0 EA':'';
  const state=action.kind==='reclassify'?l('미확인 → 정상','Unverified → Accepted'):action.outcome==='excess'?l('초과','Excess'):action.outcome==='unexpected'?l('예정 외','Not planned'):'';
  const ids=action.kind==='scan'?[...new Set([action.input,action.product.sku].filter(Boolean))]:
   action.scanSequence?[l('스캔 #','Scan #')+action.scanSequence,...(action.kind==='reclassify'?[action.product.sku,action.product.barcode]:[])]:[];
  item.append(el('span',[...ids,quantities,state,action.innerBox?l('작은 박스 ','Inner box ')+action.innerBox:''].filter(Boolean).join(' · ')),
   el('small',date(action.at,action.timezone,true)));
  return item;
 }
 function managedActionList(region,record){
  const {audit}=record.managedInventory;
  const originals=new Map(),disposition=new Map();
  for(const action of audit){
   if(action.kind==='scan'){originals.set(action.event.id,action.event);disposition.set(action.event.id,l('잔존','Retained'));}
   else if(action.kind==='undo')disposition.set(action.scanId,l('되돌림','Undone'));
   else if(action.kind==='reconcile')for(const id of action.separated)disposition.set(id,l('분리','Separated'));
  }
  const list=el('div','','work-folder-list');region.append(list);
  const labels={scan:l('스캔','Scan'),undo:l('되돌림','Undo'),reconcile:l('박스 재검수','Box recheck'),reclassify:l('기준 재대조','Reference reclassification'),
   'box-open':l('작은 박스 열기','Inner box opened'),'box-close':l('작은 박스 닫기','Inner box closed')};
  paged(region,(start,end)=>list.replaceChildren(...audit.slice(start,end).map((action,index)=>{
   const source=action.kind==='scan'?action.event:action.kind==='undo'?originals.get(action.scanId):null;
   const product=source?.observation.product;
   const item=card('#'+(start+index+1)+' · '+labels[action.kind]+(source?' · '+(product?.name||source.value):''));
   if(source){
    const quantity=source.unit==='case'?'FULL · '+source.caseUnitsOverride+' EA':'1 EA';
    const state=source.observation.result==='unexpected'?l('예정 외','Not planned'):source.observation.result==='excess'?l('초과','Excess'):'';
    item.append(el('span',[...new Set([source.value,product?.sku,product?.barcode].filter(Boolean)),quantity,state,action.kind==='scan'?disposition.get(source.id):'',source.innerBox?l('작은 박스 ','Inner box ')+source.innerBox:''].filter(Boolean).join(' · ')));
    const {method,recordedAt,timeZone,importId,importRow}=source.observation;
    const sourceText=method==='paste'?l('붙여넣기','Paste')+' · '+importId+' · '+l('행 ','Row ')+importRow:method==='camera'?l('카메라','Camera'):l('입력란','Scan field');
    item.append(el('small',[sourceText,date(recordedAt,timeZone,true)].join(' · ')));
   }
   if(action.innerBox)item.append(el('small',l('작은 박스 ','Inner box ')+action.innerBox));
   if(action.kind==='reclassify'){
    item.append(el('small',l('분류 변경 ','Reclassified ')+action.changes.length));
    for(const {observation} of action.changes.slice(0,20)){
     item.append(el('span',[observation.product.name,observation.product.sku,observation.product.barcode,
      observation.result==='excess'?l('초과','Excess'):l('정상','Accepted')].filter(Boolean).join(' · ')));
    }
    if(action.changes.length>20)item.append(el('small',l('외 ','Additional ')+(action.changes.length-20)));
   }
   if(action.kind==='reconcile'){
    item.append(el('small',l('유지 ','Retained ')+action.kept.length+' · '+l('분리 ','Separated ')+action.separated.length));
    // Original scans remain available at their exact audit positions; show
    // the actual separated item identity in addition to the aggregate.
    for(const scanId of action.separated.slice(0,20)){
     const event=originals.get(scanId),name=event?.observation.product?.name;
     item.append(el('span',[l('분리','Separated'),name,event?.observation.product?.sku,event?.value].filter(Boolean).join(' · ')));
    }
    if(action.separated.length>20)item.append(el('small',l('나머지 분리 항목은 원본 스캔 이력에서 확인하세요.','See original scan history for remaining separated items.')));
   }
   if(action.kind!=='scan')item.append(el('small',date(action.at)));
   return item;
  })),audit.length);
 }
 function actionList(region,entry,record){
  if(record.managedInventory){managedActionList(region,record);return;}
  const evidence=record.evidence;
  if(!isInspectionEvidence(evidence)||!evidence.count){
   region.append(el('p',evidence&&!isInspectionEvidence(evidence)?message('unsupported'):
    evidence?.partial?l('확인할 수 없는 작업 이력이 있어요. 저장된 실물 스캔만 보여요.',
     'Action history is incomplete. Showing only the saved physical scans.'):
    l('이 기록의 작업 이력은 남아 있지 않아요. 확인 가능한 스캔만 보여요.','This record has no action history. Showing available scans only.')));
   effectiveScans(region,record.events);return;
  }
  if(evidence.partial)region.append(el('p',l('일부 작업 이력만 저장됐어요. 완료 수량은 당시 대조에서 확인할 수 있어요.',
   'Only part of the action history was captured. See the original comparison for completed quantities.')));
  const list=el('div','','work-folder-list');list.setAttribute('aria-live','polite');region.append(list);
  let selected=0;
  async function load(index){
   const request=++selected;
   list.replaceChildren(el('p',l('작업 이력을 읽는 중…','Reading action history…')));
   const result=await history.readActions(entry,evidence,index);
   if(request!==selected||!list.isConnected||!isOpen())return;
   list.replaceChildren(...(result.status==='ready'?result.actions.map(actionRow):[
    el('p',message(result.status)),button(l('다시 읽기','Try again'),()=>void load(index),'work-folder-tertiary'),
   ]));
  }
  paged(region,(_start,_end,index)=>void load(index),evidence.count,actionsPerPage);
 }
 async function detail(entry,back){
  const result=await history.readResult(entry);if(!isOpen())return;
  page(caption(entry),back);
  if(result.status!=='ready'){
   body.append(el('p',message(result.status)),button(l('다시 읽기','Try again'),()=>void run(()=>detail(entry,back)),'work-folder-tertiary'));
   return;
  }
  const {record}=result;
  body.append(el('p',date(record.completedAt)+' · '+(record.outcome==='matched'?l('일치','Matched'):l('차이 있음','Difference recorded'))));
  body.append(el('p',l('읽기 전용 기록','Read-only record')));
  if(entry.external&&entry.external!==entry.group)body.append(el('p',entry.external));
  const region=el('section');
  const exportControl=()=>{
   if(!archives?.enabled())return null;
   return button(l('이 검수만 내보내기','Export this inspection'),event=>{
    const opener=event.currentTarget;
    archives.exportSelected(opener,options=>history.portableSelection(entry,options),()=>isOpen()&&opener.isConnected);
   },'work-folder-tertiary');
  };
  if(entry.kind==='outbound'||record.managedInventory){
   const actions=el('div','','work-folder-nav');
   const compare=button(l('당시 대조','Original comparison'),()=>draw(false),'work-folder-tertiary');
   const chronology=button(l('작업 이력','Action history'),()=>draw(true),'work-folder-tertiary');
   actions.append(compare,chronology);
   const portable=exportControl();if(portable)actions.append(portable);
   body.append(actions,region);
   function draw(showActions){
    compare.setAttribute('aria-pressed',String(!showActions));
    chronology.setAttribute('aria-pressed',String(showActions));
    region.replaceChildren();
    if(showActions)actionList(region,entry,record);else summary(region,entry,record);
   }
   draw(false);
  }else{
   const portable=exportControl();if(portable&&record.snapshot?.version===3)body.append(portable);
   body.append(region);summary(region,entry,record);
   if(!record.snapshot)effectiveScans(region,record.events);
  }
 }
 return {title,directory};
}
