export function createActivityProjection({ $, Engine, allocationOptions, candidateReceipts, entryOutcome, eventInCurrentMode,
 excessAllocationSource, focusBeamInput, getHistoryPage, setHistoryPage, inspectEntry,
 resetComparisonPage, getLanguage, setLastBarcode, lastKey, latestScanEvent, matchesReference,
 matchesStore, mergeProductBrands, receiptDisplay, recentScanEvents, reconcileView,
 getReadCache, undoScan, scanHistoryPage, selectedWorkStoreKey, setUI, getState, tr,
 getViewedSheetKey, setViewedSheetKey }) {
function pendingInSelectedStore(e){if(!eventInCurrentMode(e))return false;const key=selectedWorkStoreKey(),eventKey=e.holdForStore||e.workStoreKey||'';return !eventKey||!!key&&eventKey===key;}
function sheetEvents(all=false,scope='order'){
 const events=[...getState().scans,...(getState().pending||[])].filter(e=>e.batch===getState().currentBatch);
 if(scope==='all')return events;
 if(scope==='pending'||!getState().receipt)return events.filter(e=>!e.receipt&&pendingInSelectedStore(e));
 return events.filter(e=>e.receipt===getState().receipt);
}
function latestSheetEvent(scope='order'){
 const cacheKey='latest-sheet-event:'+scope;
 if(getReadCache()?.has(cacheKey))return getReadCache().get(cacheKey);
 const event=latestScanEvent(sheetEvents(false,scope));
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
 setUI('feedback',Engine.eventCode(latest)+(getLanguage()==='en'?' · ':' 입력 ')+Engine.units(latest)+(getLanguage()==='en'?' cancelled · ':'개를 취소했습니다. · ')+(latest.receipt?(receiptDisplay(latest.receipt)||latest.receipt):(getLanguage()==='en'?'Store unassigned':'매장 미배정')),false,true);if(!$('activityDialog').open)focusBeamInput('barcode');return true;
}
function legacyScanOutcomes(events){
 const outcomes=new Map(),prefix=[];
 for(const {e} of events.map((e,i)=>({e,i})).sort((a,b)=>Date.parse(a.e.at)-Date.parse(b.e.at)||a.i-b.i)){
  if(!e.scanOutcome)outcomes.set(e,entryOutcome(getState().data,e.receipt,prefix,e));
  if(e.receipt)prefix.push(e);
 }
 return outcomes;
}
function scanActivityRows(rows,all=false){
 const cacheKey=all?'activity-history':'activity-recent';
 if(getReadCache()?.has(cacheKey))return getReadCache().get(cacheKey);
 const events=sheetEvents(all,all?$('historyScope').value:'order');
 let historical;
 const page=all?scanHistoryPage(events,getHistoryPage()*200,(getHistoryPage()+1)*200):recentScanEvents(events);
 const values=page.map(e=>{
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
  const reallocatable=scanOutcome==='excess'&&!pending&&excessAllocationSource(e)&&allocationOptions(e).some(o=>o.fits);
  return {sku:!conflict&&matched.length===1?(matched[0].sku||master.sku||''):(!conflict?master.sku||'':''),barcode:!conflict&&matched.length===1?(matched[0].barcode||''):(!conflict&&e.kind!=='sku'?e.barcode||'':''),expected:matched.length===1?matched[0].expected:null,actual:matched.length===1?matched[0].actual:null,id:e.id,name,brand,code:Engine.eventCode(e),qty:Engine.units(e),at:e.at,pending,status,scanOutcome,priorWork:e.batch!==getState().currentBatch,assignedReceipt:e.receipt||'',held,reallocatable,canAssign:!getState().receiptLocked&&(reallocatable||held&&allocationOptions(e).some(o=>o.fits))};
 });
 getReadCache()?.set(cacheKey,values);return values;
}


return {latestSheetEvent, scanActivityRows, sheetEvents, syncSheetView, undoSheetEvent, legacyScanOutcomes};
}
