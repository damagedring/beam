import {activeExceptionKeys,createExceptionIndex,createInspectionExceptionShelf} from '../../components/inspection-console/exception-shelf.js';
import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { activityCellState, activityMarkup } from './activity-view.js';
import { desktopRecentQuery, desktopRecentSize, bindScanSequence, renderScanSequence, scanSequenceSize } from '../../components/inspection-console/sequence.js';

export function attachReturnsActivityPanel({element,getState,getLanguage,tr,esc,beamIcon,units,
 scanActivityRows,projectActivityRows,sheetEvents,latestSheetEvent,undoSheetEvent,receiptDisplay,lastKey,legacyScanOutcomes,storeUnregistered,comparison,openUtilityDialog,onSequencePreview}) {
 const pageSize=200;
 const historyScope=element('historyScope');
 const historyDialog=element('activityDialog');
 const expand=element('activityExpand');
 const minimize=element('activityMinimize');
 const unassigned=element('unassignedActivity');
 const viewport=element('activityHistoryViewport'),recentViewport=element('scanActivityViewport'),ledger=element('scanActivitySection');
 const browser=recentViewport.ownerDocument.defaultView,wide=browser.matchMedia(desktopRecentQuery);
 const pins=createInspectionExceptionShelf(recentViewport,(ko,en)=>getLanguage()==='en'?en:ko,{
  onPage:()=>{if(showPinnedTail&&lastRows)drawRecent(lastRows,lastComparison);},
 });
 const indexExceptions=createExceptionIndex({chronological:true});
 const scanner=element('scanform'),readout=element('scanReadout'),card=element('lastScanned');
 const footer=element('returnLedgerFooter');
 const status=element('overviewStatus');
 const identity=[element('beamWorkName'),element('returnExceptionStack'),element('overviewTracking'),element('asnPosition'),element('orderWorkspaceHint'),status.querySelector('.receipt-title')];
 const paired=browser.matchMedia('(min-width:1061px)');
 const compactDesktop=browser.matchMedia('(761px <= width < 1061px)');
 const shortDesktop=browser.matchMedia('(max-height:700px)');
 const startOffset='--return-scan-start-offset';
 let lastRows,lastComparison,showPinnedTail=false,resizeFrame=0,wideRows=null,revealOnOpen=false;
 function sizeRecentViewport(){
  if(compactDesktop.matches){
   if(shortDesktop.matches){
    recentViewport.style.removeProperty('--return-compact-history-available');
    return;
   }
   if(recentViewport.hidden||!recentViewport.getClientRects().length||!footer.getClientRects().length)return;
   // Reserve the dock's right-hand footprint even when history spans the screen.
   const top=recentViewport.getBoundingClientRect().top+browser.scrollY;
   const available=Math.max(44,Math.floor(footer.getBoundingClientRect().top-top-8))+'px';
   if(recentViewport.style.getPropertyValue('--return-compact-history-available')!==available)
    recentViewport.style.setProperty('--return-compact-history-available',available);
   return;
  }
  const firstLedger=pins.root.hidden?recentViewport:pins.root;
  if(!wide.matches||firstLedger.hidden||!firstLedger.getClientRects().length)return;
  const scannerBox=scanner.getBoundingClientRect(),firstTop=firstLedger.getBoundingClientRect().top;
  if(!scannerBox.height)return;
  const viewportTop=recentViewport.getBoundingClientRect().top;
  const pinHeight=recentViewport.hidden?0:Math.max(0,viewportTop-firstTop);
  let sharedTop=viewportTop;
  if(paired.matches&&card.getClientRects().length){
   const cardBox=card.getBoundingClientRect();
   const readoutBase=cardBox.top-(parseFloat(readout.style.getPropertyValue(startOffset))||0);
   const ledgerBase=firstTop-(parseFloat(ledger.style.getPropertyValue(startOffset))||0);
   // Share a start line without reserving space for the old action row.
   // Header details and visible scanner aids always keep their own room.
   const scannerAid=status.querySelector('.beam-camera-window:not([hidden]),.beam-camera-state:not([hidden]),#scanSuggestions:not(.hidden)');
   const leftFloor=scannerAid?readoutBase:Math.max(ledgerBase,...identity.filter(node=>node.getClientRects().length).map(node=>{
    const rect=node.getBoundingClientRect();
    return rect.height&&rect.left<cardBox.right&&rect.right>cardBox.left?rect.bottom+12:ledgerBase;
   }));
   const rowAnchor=Math.max(ledgerBase,leftFloor);
   sharedTop=rowAnchor+pinHeight;
   for(const [node,base] of [[readout,readoutBase],[ledger,ledgerBase]]){
    const offset=Math.round(rowAnchor-base)+'px';
    if(node.style.getPropertyValue(startOffset)!==offset)node.style.setProperty(startOffset,offset);
   }
  }
  if(recentViewport.hidden)return;
  const space=Math.max(120,Math.floor(scannerBox.top-sharedTop-footer.getBoundingClientRect().height-browser.scrollY-10))+'px';
  if(recentViewport.style.getPropertyValue('--return-recent-available')!==space){
   const following=recentViewport.scrollHeight-recentViewport.clientHeight-recentViewport.scrollTop<2;
   recentViewport.style.setProperty('--return-recent-available',space);
   if(following)recentViewport.scrollTop=recentViewport.scrollHeight;
  }
  if(revealOnOpen){
   revealOnOpen=false;
   const selected=recentViewport.querySelector('[data-scan-selected]')?.getBoundingClientRect();
   if(!selected)return;
   const view=recentViewport.getBoundingClientRect();
   if(selected.top<view.top)recentViewport.scrollTop+=selected.top-view.top;
   else if(selected.bottom>view.bottom)recentViewport.scrollTop+=selected.bottom-view.bottom;
  }
 }
 function scheduleRecentSize(){
  if(resizeFrame||(!wide.matches&&!compactDesktop.matches))return;
  resizeFrame=browser.requestAnimationFrame(()=>{resizeFrame=0;sizeRecentViewport();});
 }
 const recentResize=new browser.ResizeObserver(scheduleRecentSize);
 for(const node of [element('beamNoticeSlot'),pins.root,footer,element('returnSheetRail'),element('recentActivityBar'),status,scanner,...identity])recentResize.observe(node);
 browser.addEventListener('resize',scheduleRecentSize);
 wide.addEventListener('change',()=>{if(lastRows){drawRecent(lastRows,lastComparison);onSequencePreview(lastRows);}});
 bindScanSequence(element('returnScanSequence'),element('scanActivity'));
 let historyPage=0,minimized=false,externalHistory=null;

 const label=(ko,en)=>getLanguage()==='en'?en:ko;
 const currentReceipt=()=>{const {receipt}=getState();return receipt&&(receiptDisplay(receipt)||receipt);};
 const unknownStore=entries=>entries.some(entry=>!entry.holdForStore&&!entry.workStoreKey);
 function markup(events,compact=false,recentSize=5,rowsOnly=false){
  return activityMarkup(events,compact,{language:getLanguage(),historyPage,state:getState(),tr,esc,beamIcon,productIdentityMarkup,
   recentLabel:label('최근 입력 '+recentSize+'건','Recent '+recentSize),rowsOnly});
 }
 function drawLiveRows(entries,recentSize){
  const ledger=element('scanActivity'),language=getLanguage();
  const ids=new Set(entries.map(entry=>entry.id));
  if(!wide.matches||!entries.length||ids.has(undefined)||ids.has('')||ids.size!==entries.length){
   wideRows=null;ledger.innerHTML=markup(entries,true,recentSize);return;
  }
  const snippets=markup(entries,true,recentSize,true);
  if(wideRows?.language!==language||!wideRows.body.isConnected){
   ledger.innerHTML=markup(entries,true,recentSize);
   const body=ledger.querySelector('tbody');
   wideRows={language,body,records:new Map(entries.map((entry,index)=>[entry.id,{text:snippets[index],node:body.rows[index]}]))};
   return;
  }
  const {body,records}=wideRows,desired=new Map();
  for(const [id,{node}] of records)if(!ids.has(id))node.remove();
  let before=body.firstElementChild;
  entries.forEach((entry,index)=>{
   const previous=records.get(entry.id),text=snippets[index];
   let node=previous?.node;
   if(previous?.text!==text){
    const template=ledger.ownerDocument.createElement('template');
    template.innerHTML='<table><tbody>'+text+'</tbody></table>';
    node=template.content.querySelector('tr');
    if(previous){
     if(before===previous.node)before=node;
     previous.node.replaceWith(node);
    }
   }
   if(node!==before)body.insertBefore(node,before);
   before=node.nextElementSibling;desired.set(entry.id,{text,node});
  });
  wideRows.records=desired;
 }
 function syncVisibility(){
  element('scanActivityViewport').hidden=minimized;
  element('recentActivityBar').hidden=minimized;
  minimize.setAttribute('aria-expanded',String(!minimized));
  const text=minimized?label('최근 입력 복원','Restore recent entries'):label('최근 입력 최소화','Minimize recent entries');
  minimize.setAttribute('aria-label',text);minimize.setAttribute('title',text);
 }
 function drawRecent(rows,projected=rows){
  lastRows=rows;lastComparison=projected;
  const {receipt,currentBatch}=getState();
  syncVisibility();scheduleRecentSize();
  const recentSize=wide.matches?desktopRecentSize:5;
  const entries=scanActivityRows(rows,false,wide.matches?desktopRecentSize:scanSequenceSize),language=getLanguage();
  const events=sheetEvents(),total=events.length,scope=JSON.stringify([currentBatch,receipt]);
  const {over,unknown}=activeExceptionKeys(projected);
  let legacy;
  const candidates=over.size||unknown.size?indexExceptions(events,event=>{
   const verdict=event.scanOutcome??(legacy??=legacyScanOutcomes(events)).get(event);
   return verdict==='excess'||verdict==='unknown'||verdict==='held'?verdict:null;
  }):[];
  const pinned=candidates.flatMap(entry=>{
   const {event,kind}=entry;
   if(kind==='excess')return over.has(lastKey(event))?[entry]:[];
   const key=event.kind==='sku'?'M:'+event.sku:'X:'+event.barcode;
   if(!unknown.has(key)||kind==='held'&&!storeUnregistered(event))return [];
   return kind==='unknown'?[entry]:[{...entry,kind:'unknown'}];
  });
  const pinnedIds=pins.update(scope,pinned,{
   project:source=>projectActivityRows(source,rows,events),
   draw:(surface,source,size)=>{surface.innerHTML=markup(source,true,size);},
   latest:total,total,onPreview:preview=>onSequencePreview(rows,preview),
  });
  // If exceptions fill the entire rolling window, keep the newest scans in
  // view. Still render any scan on the visible pinned page only once.
  showPinnedTail=!!pinnedIds&&entries.length>=recentSize&&entries.every(entry=>pinnedIds.has(entry.id));
  const omit=showPinnedTail?pins.visibleIds():pinnedIds;
  const verdicts=entries.map(entry=>{
   const {kind}=activityCellState(entry,true,language,tr);
   return kind==='hold'||kind==='waiting'?'held':kind==='progress'||kind==='complete'?'accepted':kind;
  });
  renderScanSequence(element('returnScanSequence'),verdicts,total,language==='en',{
   records:entries,scope,recentSize,omit,scrollViewport:wide.matches?recentViewport:null,batchMs:48,
   drawRows:recent=>drawLiveRows(recent,recentSize),onPreview:()=>onSequencePreview(rows)
  });
  element('scanActivityTitle').textContent=label('최근 입력 '+recentSize+'건','Recent '+recentSize);
  const pending=sheetEvents(false,'pending'),count=pending.reduce((sum,event)=>sum+units(event),0);
  unassigned.hidden=!count;
  unassigned.textContent=label('매장 미배정 ','Store unassigned ')+count+' EA'+
   (unknownStore(pending)?label(' · 매장 미지정 포함',' · Store unknown included'):'');
  const action=tr('입력 기록 펼치기');
  expand.setAttribute('aria-label',action);expand.setAttribute('title',action);
  if(historyDialog.open&&!externalHistory)drawHistory(rows);
 }
 function paintHistoryPage(total,entries){
  historyPage=Math.max(0,Math.min(historyPage,Math.max(0,Math.ceil(total/pageSize)-1)));
  element('historyPager').hidden=total<=pageSize;
  element('historyPrev').disabled=historyPage===0;element('historyNext').disabled=(historyPage+1)*pageSize>=total;
  const first=historyPage*pageSize+1,last=Math.min(total,(historyPage+1)*pageSize);
  element('historyPageLabel').textContent=(total?first+'–'+last:'0')+' / '+total;
  element('activityHistory').innerHTML=markup(entries(first-1,last));
 }
 function drawHistory(rows){
  if(externalHistory){
   element('activityDialogTitle').textContent=label('입력 기록 · ','Scan history · ')+externalHistory.scope;
   paintHistoryPage(externalHistory.total,externalHistory.entries);
   return;
  }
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
  const top=viewport.scrollTop||0,follow=viewport.scrollHeight-viewport.clientHeight-top<48;
  paintHistoryPage(total,()=>scanActivityRows(rows,true));
  viewport.scrollTop=follow?viewport.scrollHeight:top;
 }
 function openHistory(scope,launcher){
  historyScope.value=scope;historyPage=0;
  openUtilityDialog('activityDialog',launcher,'activityClose');
  if(!historyDialog.open)return;
  if(scope==='all')expand.setAttribute('aria-expanded','true');
  drawHistory(comparison());
 }
 function openExternalHistory(launcher,data){
  if(historyDialog.open)return;
  const controls=historyScope.closest('.sheet-history-controls');
  externalHistory={...data,launcher};historyPage=0;controls.hidden=true;
  openUtilityDialog('activityDialog',launcher.id,'activityClose');
  if(!historyDialog.open){externalHistory=null;controls.hidden=false;return;}
  launcher.setAttribute('aria-expanded','true');drawHistory();viewport.scrollTop=0;
 }
 function stepPage(amount){
  historyPage=Math.max(0,historyPage+amount);
  drawHistory(externalHistory?undefined:comparison());
  viewport.scrollTop=0;
 }
 historyScope.onchange=()=>{historyPage=0;drawHistory(comparison());};
 element('historyPendingUndo').onclick=()=>undoSheetEvent('pending');
 unassigned.onclick=()=>openHistory('pending','unassignedActivity');
 minimize.onclick=()=>{
  minimized=!minimized;syncVisibility();
  if(!minimized&&wide.matches){revealOnOpen=true;scheduleRecentSize();}
 };
 expand.onclick=()=>openHistory('all','activityExpand');
 historyDialog.addEventListener('close',()=>{
  expand.setAttribute('aria-expanded','false');
  externalHistory?.launcher.setAttribute('aria-expanded','false');
  externalHistory=null;historyScope.closest('.sheet-history-controls').hidden=false;
 });
 element('historyPrev').onclick=()=>stepPage(-1);
 element('historyNext').onclick=()=>stepPage(1);
 return {drawRecent,markup,openExternalHistory,page:()=>historyPage,setPage:value=>{historyPage=value;}};
}
