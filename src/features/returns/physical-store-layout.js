// Desktop presentation only. The gate remains the owner of store/RAW admission.
export function bindPhysicalStoreLayout({$, window, l, focus, refresh, repaintStores}){
 const dialog=$('physicalReturns'),manual=$('physicalSetupManual'),profile=$('physicalSetupProfile');
 const wide=window.matchMedia('(min-width:761px) and (any-pointer:fine)');
 const search=$('physicalStore'),history=$('physicalHistory'),overview=$('physicalSetupPlanned');
 let field=false,review=false,waiting=false,sourceOpen=false,attached=false,storePage=0,storeQuery='',planPage=0,planKey='';
 let fields=[];
 const storeSize=4,planSize=3;
 const active=()=>field&&wide.matches;
 const phase=()=>!active()?'':history.open?'history':waiting?'operator':manual.open?'reference':sourceOpen?'source':review?'review':'store';
 function paintPhase(){
  const view=phase();
  if(view)dialog.dataset.setupPhase=view;else delete dialog.dataset.setupPhase;
  dialog.toggleAttribute('data-setup-reference-attached',active()&&attached);
  if(!field)return;
  const titles={
   operator:['작업자 이름 입력','Enter operator name'],
   history:['저장된 반송장','Saved waybills'],
   reference:['엑셀 열 연결','Connect Excel columns'],
   source:['기준 엑셀','Reference workbook'],
   review:['검수 시작 전 확인','Review before inspection'],
  };
  $('physicalReturnsTitle').textContent=l(...(titles[view]??['어느 매장을 검수할까요?','Which store are you inspecting?']));
 }
 function pager(name,page,total,size){
  const pages=Math.ceil(total/size);
  $(name).hidden=!active()||pages<2;
  $(name+'Prev').disabled=page===0;
  $(name+'Next').disabled=page+1>=pages;
  $(name+'Index').textContent=l((page+1)+' / '+pages+' 페이지','Page '+(page+1)+' of '+pages);
 }
 function windowStores(choices,query){
  if(storeQuery!==query){storeQuery=query;storePage=0;}
  storePage=Math.max(0,Math.min(storePage,Math.ceil(choices.length/storeSize)-1));
  pager('physicalSetupStoresPager',storePage,choices.length,storeSize);
  return active()?choices.slice(storePage*storeSize,(storePage+1)*storeSize):choices;
 }
 function paintPlan(name){
  fields=[...overview.querySelectorAll('dl > div')];
  const key=JSON.stringify([name,$('physicalSetupOrder').value]);
  if(planKey!==key){planPage=0;planKey=key;}
  planPage=Math.max(0,Math.min(planPage,Math.ceil(fields.length/planSize)-1));
  for(const [index,row] of fields.entries())row.hidden=active()&&Math.floor(index/planSize)!==planPage;
  pager('physicalSetupPlanPager',planPage,overview.hidden?0:fields.length,planSize);
 }
 function render({isField,hasSelection,needWorker,hasReference,store}){
  field=isField;review=hasSelection;waiting=needWorker;attached=hasReference;
  paintPhase();paintPlan(store);
 }
 function moveStore(step){
  storePage+=step;repaintStores();
  const id=step<0?'physicalSetupStoresPagerPrev':'physicalSetupStoresPagerNext';
  if($(id).disabled)focus($('physicalStoreOptions').firstElementChild??search);
 }
 function movePlan(step){
  planPage+=step;paintPlan(search.value);
  const id=step<0?'physicalSetupPlanPagerPrev':'physicalSetupPlanPagerNext';
  if($(id).disabled)focus($(step<0?'physicalSetupPlanPagerNext':'physicalSetupPlanPagerPrev'));
 }
 for(const [id,handler] of [
  ['physicalSetupStoresPagerPrev',()=>moveStore(-1)],['physicalSetupStoresPagerNext',()=>moveStore(1)],
  ['physicalSetupPlanPagerPrev',()=>movePlan(-1)],['physicalSetupPlanPagerNext',()=>movePlan(1)],
 ])$(id).onclick=handler;
 $('physicalSetupStoreStep').onclick=()=>{sourceOpen=false;manual.open=false;paintPhase();focus(search);};
 $('physicalSetupSourceStep').onclick=()=>{sourceOpen=true;paintPhase();focus($('physicalSetupReference'));};
 $('physicalSetupHistoryDone').onclick=()=>{history.open=false;paintPhase();focus(history.querySelector('summary'));};
 function focusOnToggle(event){
  const was=dialog.dataset.setupPhase;
  paintPhase();
  if(!dialog.open||!active()||was===dialog.dataset.setupPhase)return;
  if(event.target===manual&&manual.open&&dialog.dataset.setupPhase==='reference')focus($('physicalSetupStoreStep'));
  if(event.target===history&&history.open)focus($('physicalSetupHistoryDone'));
 }
 manual.addEventListener('toggle',focusOnToggle);
 history.addEventListener('toggle',focusOnToggle);
 profile.addEventListener('toggle',()=>{if(active()&&profile.open&&dialog.open)focus(profile.querySelector('summary'));});
 wide.addEventListener('change',()=>{if(dialog.open){refresh();repaintStores();}});
 function reset(isField){
  field=isField;review=false;waiting=false;sourceOpen=false;attached=false;storeQuery='';storePage=0;planKey='';planPage=0;
  if(isField)history.open=false;
  paintPhase();
 }
 return {reset,render,windowStores};
}
