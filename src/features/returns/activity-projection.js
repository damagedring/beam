import { acknowledgeInspectionUndo } from '../../components/inspection-console/status-summary.js';
import { readScanIndex } from '../../domain/reconcile.js';
import { createAppendOnlyRecent } from '../../domain/scan-history.js';
import { desktopRecentSize } from '../../components/inspection-console/sequence.js';

export function createActivityProjection({ $, Engine, allocationOptions, candidateReceipts, entryOutcome, eventInCurrentMode,
 excessAllocationSource, focusBeamInput, getHistoryPage, setHistoryPage, inspectEntry,
 resetComparisonPage, getLanguage, setLastBarcode, lastKey, latestScanEvent, matchesReference,
 matchesStore, mergeProductBrands, receiptDisplay, recentScanEvents, reconcileView,
 getReadCache, undoScan, scanHistoryPage, selectedWorkStoreKey, storeUnregistered, setUI, getState, tr,
 getViewedSheetKey, setViewedSheetKey, correctionEvents=()=>null }) {
const scanTail=createAppendOnlyRecent(desktopRecentSize),empty=Object.freeze([]);
function sheetEvents(_all=false,scope='order'){
 const cache=getReadCache(),key='sheet-events:'+scope;
 if(cache?.has(key))return cache.get(key);
 const {scans,pending,currentBatch,receipt}=getState();
 if(scope==='order'&&receipt){
  const draft=!_all&&correctionEvents();if(draft)return draft;
  const index=readScanIndex(scans), holds=readScanIndex(pending||empty);
  const assigned=index.byBatch.get(currentBatch)?.get(receipt)||empty, other=holds.byBatch.get(currentBatch)?.get(receipt);
  const selected=other?.length?[...assigned,...other]:assigned;
  cache?.set(key,selected);return selected;
 }
 if((scope==='pending'||scope==='order'&&!receipt)&&!(pending?.length)&&!readScanIndex(scans).byBatch.get(currentBatch)?.get(undefined)?.length&&
    !readScanIndex(scans).byBatch.get(currentBatch)?.get('')?.length&&
    !readScanIndex(scans).byBatch.get(currentBatch)?.get(null)?.length){
  cache?.set(key,empty);return empty;
 }
 let events=cache?.get('sheet-events:batch');
 if(!events){
  events=[...scans,...(pending||[])].filter(event=>event.batch===currentBatch);
  cache?.set('sheet-events:batch',events);
 }
 let selected=events;
 if(scope!=='all'){
  if(scope==='pending'||!receipt){
   const store=selectedWorkStoreKey();
   selected=events.filter(event=>{
    if(event.receipt||!eventInCurrentMode(event))return false;
    const owner=event.holdForStore||event.workStoreKey||'';
    return !owner||owner===store;
   });
  }else selected=events.filter(event=>event.receipt===receipt);
 }
 cache?.set(key,selected);
 return selected;
}
function latestSheetEvent(scope='order'){
 const cacheKey='latest-sheet-event:'+scope;
 if(getReadCache()?.has(cacheKey))return getReadCache().get(cacheKey);
 const events=sheetEvents(false,scope);
 const event=scope==='order'&&getState().receipt?scanTail.get(events).latest:latestScanEvent(events);
 getReadCache()?.set(cacheKey,event);
 return event;
}
function syncSheetView(){
 const key=JSON.stringify([getState().receipt||'',selectedWorkStoreKey(),getState().currentBatch||'']);
 if(key!==getViewedSheetKey()){setViewedSheetKey(key);setHistoryPage(0);resetComparisonPage();$('historyScope').value='order';setUI('feedback','',false,true);}
 const last=latestSheetEvent();setLastBarcode(last?lastKey(last):'');
 const undoLabel=getState().receipt?(getLanguage()==='en'?'Undo latest input in this order':'이 오더 최근 입력 취소'):(getLanguage()==='en'?'Undo latest unassigned store input':'매장 미배정 최근 입력 취소');
 $('undo').disabled=!last;$('undo').setAttribute('aria-label',undoLabel);$('undo').title=undoLabel;
}
function undoSheetEvent(scope='order'){
 const latest=latestSheetEvent(scope);if(!undoScan(latest))return false;
 const english=getLanguage()==='en',quantity=Engine.units(latest);
 acknowledgeInspectionUndo($('beamTerminal'),english?'Scan undone · '+quantity+' EA':'입력 취소 · '+quantity+' EA');
 if(!$('activityDialog').open)focusBeamInput('barcode');return true;
}
function legacyScanOutcomes(events){
 const outcomes=new Map(),prefix=[];
 for(const {e} of events.map((e,i)=>({e,i})).sort((a,b)=>Date.parse(a.e.at)-Date.parse(b.e.at)||a.i-b.i)){
  if(!e.scanOutcome)outcomes.set(e,entryOutcome(getState().data,e.receipt,prefix,e));
  if(e.receipt)prefix.push(e);
 }
 return outcomes;
}
function scanActivityRows(rows,all=false,limit=5){
 const cacheKey=all?'activity-history':'activity-recent:'+limit;
 if(getReadCache()?.has(cacheKey))return getReadCache().get(cacheKey);
 const window=getReadCache()?.get('activity-recent:'+desktopRecentSize);
 if(!all&&limit===5&&window)return window.slice(-5);
 const events=sheetEvents(all,all?$('historyScope').value:'order');
 const page=all?scanHistoryPage(events,getHistoryPage()*200,(getHistoryPage()+1)*200):
  getState().receipt?scanTail.get(events).recent.slice(-limit):recentScanEvents(events,limit);
 const values=projectActivityRows(page,rows,events);
 getReadCache()?.set(cacheKey,values);return values;
}
function projectActivityRows(page,rows,events=sheetEvents()){
 let historical;
 return page.map(e=>{
  const pending=!e.receipt,master=Engine.masterInfo(getState().data,e);const eventRows=e.receipt&&e.receipt!==getState().receipt?reconcileView(getState().data,e.receipt,getState().scans):rows;
  const inAsn=pending?[...candidateReceipts(getState().data,e)].flatMap(id=>{const {row}=inspectEntry(getState().data,id,getState().scans,e);return row&&matchesStore(row)?[row]:[];}):eventRows.filter(r=>!r.unregistered&&matchesReference(r,e));
  const outsideKey=(e.kind==='sku'?'M:':'X:')+Engine.eventCode(e);
  const matched=pending?inAsn:inAsn.length===1?inAsn:eventRows.filter(r=>r.key===outsideKey);
  const external=!inAsn.length,conflict=matched.some(r=>r.status==='정보 충돌'||r.unresolved)||(external&&master.conflict);
  const names=[...new Set(matched.map(r=>r.name).filter(n=>n&&!['상품 정보 없음','ASN 상품명 없음'].includes(n)))];
  const name=conflict?tr('상품명 확인 필요'):external&&master.name?master.name:names.length===1?names[0]:tr(names.length>1?'상품명 확인 필요':'상품 정보 없음');
  const scopedBrand=mergeProductBrands(matched.filter(r=>!r.unregistered).map(r=>r.brand));
  const brand=conflict||names.length>1?'':(scopedBrand===''?master.brand:scopedBrand)||'';
  const status=conflict?'정보 충돌':pending?'입력 기록 유지':matched.length===1?matched[0].status:matched.length>1?'정보 충돌':'확인 필요';
  const scanOutcome=e.scanOutcome??(historical??=legacyScanOutcomes(events)).get(e);
  const held=pending&&!!e.holdForStore;
  const reallocatable=!correctionEvents()&&scanOutcome==='excess'&&!pending&&excessAllocationSource(e)&&allocationOptions(e).some(o=>o.fits);
  return {catalogIdentified:master.found&&!conflict,outsideStore:external&&!conflict&&storeUnregistered?.(e),sku:!conflict&&matched.length===1?(matched[0].sku||master.sku||''):(!conflict?master.sku||'':''),barcode:!conflict&&matched.length===1?(matched[0].barcode||''):(!conflict&&e.kind!=='sku'?e.barcode||'':''),expected:matched.length===1?matched[0].expected:null,actual:matched.length===1?matched[0].actual:null,id:e.id,name,brand,code:Engine.eventCode(e),qty:Engine.units(e),at:e.at,pending,status,scanOutcome,priorWork:e.batch!==getState().currentBatch,assignedReceipt:e.receipt||'',held,reallocatable,canAssign:!getState().receiptLocked&&(reallocatable||held&&allocationOptions(e).some(o=>o.fits))};
 });
}

return {latestSheetEvent, scanActivityRows, projectActivityRows, sheetEvents, syncSheetView, undoSheetEvent, legacyScanOutcomes};
}
