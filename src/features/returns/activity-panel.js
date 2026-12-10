import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { activityCellState, activityMarkup } from './activity-view.js';
import { bindScanSequence, renderScanSequence, scanSequenceSize } from '../../components/inspection-console/sequence.js';

export function attachReturnsActivityPanel({element,getState,getLanguage,tr,esc,beamIcon,units,
 scanActivityRows,sheetEvents,latestSheetEvent,undoSheetEvent,receiptDisplay,comparison,openUtilityDialog,onSequencePreview}) {
 const pageSize=200;
 const resetRail=element('reset').parentElement;
 const workNav=element('beamWorkNav');
 const depth=element('beamBack').querySelector('span[lang=en]');
 const anchorReset=()=>{
  if(depth.getClientRects().length)resetRail.style.setProperty('--return-reset-anchor',depth.getBoundingClientRect().left+'px');
 };
 const resize=new workNav.ownerDocument.defaultView.ResizeObserver(anchorReset);
 resize.observe(workNav);
 resize.observe(depth);
 workNav.ownerDocument.defaultView.addEventListener('resize',anchorReset);

 const historyScope=element('historyScope');
 const historyDialog=element('activityDialog');
 const expand=element('activityExpand');
 const minimize=element('activityMinimize');
 const unassigned=element('unassignedActivity');
 const viewport=element('activityHistoryViewport');
 bindScanSequence(element('returnScanSequence'),element('scanActivity'));
 let historyPage=0,minimized=false;

 const label=(ko,en)=>getLanguage()==='en'?en:ko;
 const currentReceipt=()=>{const {receipt}=getState();return receipt&&(receiptDisplay(receipt)||receipt);};
 const unknownStore=entries=>entries.some(entry=>!entry.holdForStore&&!entry.workStoreKey);
 function markup(events,compact=false){
  return activityMarkup(events,compact,{language:getLanguage(),historyPage,state:getState(),tr,esc,beamIcon,productIdentityMarkup});
 }
 function syncVisibility(){
  element('scanActivityViewport').hidden=minimized;
  element('recentActivityBar').hidden=minimized;
  minimize.setAttribute('aria-expanded',String(!minimized));
  const text=minimized?label('최근 입력 복원','Restore recent entries'):label('최근 입력 최소화','Minimize recent entries');
  minimize.setAttribute('aria-label',text);minimize.setAttribute('title',text);
 }
 function drawRecent(rows){
  syncVisibility();
  const entries=scanActivityRows(rows,false,scanSequenceSize), language=getLanguage();
  const total=sheetEvents().length;
  const verdicts=entries.map(entry=>{
   const {kind}=activityCellState(entry,true,language,tr);
   return kind==='hold'||kind==='waiting'?'held':kind==='progress'||kind==='complete'?'accepted':kind;
  });
  const {receipt,currentBatch}=getState();
  renderScanSequence(element('returnScanSequence'),verdicts,total,language==='en',{
   records:entries,scope:JSON.stringify([currentBatch,receipt]),
   drawRows:recent=>{element('scanActivity').innerHTML=markup(recent,true);},onPreview:()=>onSequencePreview(rows)
  });
  element('scanActivityTitle').textContent=label('최근 입력 5건','Recent 5');
  const pending=sheetEvents(false,'pending'),count=pending.reduce((sum,event)=>sum+units(event),0);
  unassigned.hidden=!count;
  unassigned.textContent=label('매장 미배정 ','Store unassigned ')+count+' EA'+
   (unknownStore(pending)?label(' · 매장 미지정 포함',' · Store unknown included'):'');
  const action=tr('입력 기록 펼치기');
  expand.setAttribute('aria-label',action);expand.setAttribute('title',action);
  if(historyDialog.open)drawHistory(rows);
 }
 function drawHistory(rows){
  const scope=historyScope.value,events=sheetEvents(true,scope),total=events.length;
  const title=scope==='all'?label('이 작업 전체','This work sheet'):scope==='pending'?
   label('매장 미배정 입력','Store unassigned entries'):label('오더 입력 · ','Order entries · ')+(currentReceipt()||'—');
  element('activityDialogTitle').textContent=title+
   (scope==='pending'&&unknownStore(events)?label(' · 매장 미지정 포함',' · Unknown store included'):'');
  historyScope.options[0].textContent=label('선택 오더','Selected order');
  historyScope.options[1].textContent=label('매장 미배정','Store unassigned');
  historyScope.options[2].textContent=label('이 작업 전체','This work sheet');
  historyScope.previousElementSibling.textContent=label('기록 범위','History scope');
  const undo=element('historyPendingUndo');
  undo.hidden=scope!=='pending';undo.disabled=!latestSheetEvent('pending');
  undo.textContent=label('매장 미배정 최근 입력 취소','Undo latest unassigned store input');
  historyPage=Math.min(historyPage,Math.max(0,Math.ceil(total/pageSize)-1));
  element('historyPager').hidden=total<=pageSize;
  element('historyPrev').disabled=historyPage===0;
  element('historyNext').disabled=(historyPage+1)*pageSize>=total;
  const first=historyPage*pageSize+1,last=Math.min(total,(historyPage+1)*pageSize);
  element('historyPageLabel').textContent=(total?first+'–'+last:'0')+' / '+total;
  const top=viewport.scrollTop||0,follow=viewport.scrollHeight-viewport.clientHeight-top<48;
  element('activityHistory').innerHTML=markup(scanActivityRows(rows,true));
  viewport.scrollTop=follow?viewport.scrollHeight:top;
 }
 function openHistory(scope,launcher){
  historyScope.value=scope;historyPage=0;
  openUtilityDialog('activityDialog',launcher,'activityClose');
  if(!historyDialog.open)return;
  if(scope==='all')expand.setAttribute('aria-expanded','true');
  drawHistory(comparison());
 }
 function stepPage(amount){
  historyPage=Math.max(0,historyPage+amount);
  drawHistory(comparison());
  viewport.scrollTop=0;
 }
 historyScope.onchange=()=>{historyPage=0;drawHistory(comparison());};
 element('historyPendingUndo').onclick=()=>undoSheetEvent('pending');
 unassigned.onclick=()=>openHistory('pending','unassignedActivity');
 minimize.onclick=()=>{minimized=!minimized;syncVisibility();};
 expand.onclick=()=>openHistory('all','activityExpand');
 historyDialog.onclose=()=>{expand.setAttribute('aria-expanded','false');expand.focus();};
 element('historyPrev').onclick=()=>stepPage(-1);
 element('historyNext').onclick=()=>stepPage(1);
 return {drawRecent,markup,page:()=>historyPage,setPage:value=>{historyPage=value;}};
}
