export function attachHomeRecent({$, document, navigation, l, listReturns, openReturns, listCartons, openCartons,
 listBlind, openBlind, canOpen, notify}) {
 const list=$('beamHomeRecentList'),empty=$('beamHomeRecentEmpty'),status=$('beamHomeRecentStatus');
 const nextFrame=callback=>document.defaultView.requestAnimationFrame(callback);
 const labels={returns:['반품 검수','Returns inspection'],blind:['ASN 없는 검수','Inspection without ASN'],
  outbound:['출고 검수','Outbound inspection'],inventory:['재고 실사','Inventory count']};
 let generation=0,blind=[],active=false,opening=false,home=false,launcher=false,loading=true,unavailable=false;
 function render(){
  if(!active)return;
  const returns=listReturns().filter(row=>row.history.at!==null && row.orders.length).map(row=>({
   kind:'returns',at:row.history.at,title:row.workName||row.history.party||row.orders[0].label,
   detail:row.history.quantity===null?'':row.history.quantity+' EA',open:()=>openReturns(row.batch),
  }));
  const entries=[...returns,...listCartons().map(row=>({...row,open:()=>openCartons(row)})),...blind.map(row=>({
   kind:'blind',at:Date.parse(row.updatedAt),title:row.store,detail:l('완료','Complete'),open:()=>openBlind(row),
  }))].filter(row=>Number.isFinite(row.at)).sort((a,b)=>b.at-a.at).slice(0,5);
  const locale=l('ko-KR','en'),format=new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  function el(tag,className,value){
   const node=document.createElement(tag);node.className=className;if(value)node.textContent=value;return node;
  }
  list.replaceChildren(...entries.map(row=>{
   const item=el('li',''),button=el('button','beam-home-recent-row');button.type='button';
   const copy=el('span','beam-home-recent-copy'),icon=el('span','beam-home-recent-icon','↗');
   icon.setAttribute('aria-hidden','true');
   copy.append(el('strong','',row.title),el('small','',l(...labels[row.kind])+(row.detail?' · '+row.detail:'')));
   const time=el('time','',format.format(row.at));time.dateTime=new Date(row.at).toISOString();
   button.append(icon,copy,time);
   button.onclick=async()=>{
    if(opening)return;
    if(!canOpen()){notify(l('진행 중인 입력이나 저장을 먼저 마쳐 주세요.','Finish the current input or save first.'));return;}
    opening=true;
    const handoff={restoreFocus:null};
    if(launcher)document.dispatchEvent(new document.defaultView.CustomEvent('beam-launcher-recent-open',{detail:handoff}));
    try{
     if(await row.open()===false){
      notify(l('이 작업을 바로 열 수 없어요. Workspace나 검색에서 다시 확인해 주세요.','Could not reopen this work. Check Workspace or search.'));
      handoff.restoreFocus?.();
     }
    }catch{
     notify(l('작업을 불러오지 못했어요.','Could not load this work.'));
     handoff.restoreFocus?.();
    }
    finally{opening=false;}
   };
   item.append(button);return item;
  }));
  reflectStatus();
 }
 function reflectStatus(){
  const hasRows=list.childElementCount>0;
  list.setAttribute('aria-busy',String(loading));
  empty.hidden=hasRows||loading||unavailable;
  status.hidden=hasRows||(!loading&&!unavailable);
  status.textContent=loading?l('최근 작업을 불러오는 중…','Loading recent work…'):unavailable
   ?l('최근 작업을 불러오지 못했어요.','Could not load recent work.'):'';
 }
 function activate(){
  const wasActive=active;
  active=home||launcher;
  if(wasActive===active)return;
  const id=++generation;
  if(!active)return;
  blind=[];loading=true;unavailable=false;
  list.replaceChildren();reflectStatus();
  // Open and paint the controls before synchronously projecting saved history.
  // Re-read on each entry; do not retain rows across a changed workspace.
  void new Promise(resolve=>nextFrame(()=>nextFrame(resolve))).then(async()=>{
   if(id!==generation)return;
   render();
   try{
    const rows=await listBlind();
    if(id!==generation)return;
    blind=rows;
   }catch{
    if(id!==generation)return;
    unavailable=true;
   }
   loading=false;render();
  });
 }
 navigation.watchView(view=>{home=view==='home';activate();});
 document.addEventListener('beam-launcher-home',event=>{launcher=event.detail;activate();});
 return {render};
}
