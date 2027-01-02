import {MAX_RETURN_WORK_SHEETS,returnWorkCapacityMessage,returnsSheetScope,savedReturnConfirmation} from './work-session.js';

export function createReturnsNavigation({ $, document, navigation, beam, beamL, beamResetSelection, beamView, getState, isImportBusy,
 rawRows, uiIndex, returnProgressMarkers, closeFileMenu, endQuestPeek, closeOrderInfo,
 closeDiscrepancyPreview, closeReceiptList, closeStoreList, workHasEntries, pauseReinspection=()=>false, openLauncher, switchWorkTab,
 switchOrderTab, requestedWork=()=>false, consumeRequest=()=>{}, selectedWorkStoreKey, setSearchMode, assignReceipt, notice, focusBeamInput }) {
function beamKnownJobs(){return [...(getState().workSheets||[]),getState()].sort((a,b)=>a.workNumber-b.workNumber);}
function beamKnownAsns(work){
 const {allowsOrder,allowsHeldView}=returnsSheetScope(work,id=>uiIndex().core.receiptStoreKey.get(id)||'');
 const receipts=[work.receipt,...(work.orderTabs||[]),
  ...(work.scans||[]).map(event=>event.receipt),
  ...(work.pending||[]).map(event=>event.holdOrigin),
  ...(work.confirmations||[]).map(event=>event.receipt)];
 return [...new Set(receipts.filter(id=>id&&(allowsOrder(id)||allowsHeldView(id))&&
  rawRows(id).length&&uiIndex().modeSets[work.searchMode==='b2c'?'b2c':'b2b'].has(id)))];
}
function beamNewSearch(reset=false){
 beamResetSelection();
 if(reset){beam.query='';beam.sku='';$('beamQuery').value='';$('beamSku').value='';}
 beamView(true,true);
}

function beamInspectionEscape(e){
 if(e.key!=='Escape'||!navigation.isInspection()||isImportBusy()||e.defaultPrevented||e.repeat||
    e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
    document.querySelector('dialog[open]')||e.target?.tagName==='SELECT'||e.target?.closest('.inspection-table-page')||
    e.target?.id==='barcode'&&document.querySelector('.inspection-table-page:not([hidden]):not([data-closing])'))return;
 e.preventDefault();e.stopPropagation();
 // Consume the nearest open layer before leaving the work screen.
 if(returnProgressMarkers.dismiss())return;
 if(!$('fileMenuPanel').hidden){closeFileMenu(true);return;}
 if(!$('questPeek').hidden){endQuestPeek();return;}
 if(!$('orderInfoPopover').hidden){closeOrderInfo(true);return;}
 if(!$('discrepancyPopover').classList.contains('hidden')){closeDiscrepancyPreview(true);return;}
 if(!$('receiptList').classList.contains('hidden')){closeReceiptList();return;}
 if(!$('storeList').classList.contains('hidden')){closeStoreList();return;}
 if(pauseReinspection())return;
 openLauncher();
}

function beamEnter(){
 if($('beamStart').disabled)return false;
 return openReturnScope(beam.candidate,beam.mode);
}

function openReturnScope(id,mode){
 const rows=rawRows(id), index=uiIndex();
 if(isImportBusy()||!rows.length||!index.modeSets[mode]?.has(id))return false;
 const current=getState();
 const asnStoreKey=receipt=>index.core.receiptStoreKey.get(receipt)||'';
 const inActiveStore=navigation.isInspection()&&mode==='b2b'&&current.searchMode!=='b2c'&&
  returnsSheetScope(current,asnStoreKey,'store',selectedWorkStoreKey).allowsOrder(id);
 const matching=beamKnownJobs().filter(w=>(w.searchMode||'b2b')===mode&&beamKnownAsns(w).includes(id));
 // Reopen recorded work before considering a view-only ASN in the active sheet.
 const containsWork=w=>savedReturnConfirmation(w,id)||w.scans?.some(event=>event.receipt===id)||
  w.pending?.some(event=>event.holdOrigin===id);
 const recordedWork=matching.filter(containsWork).at(-1);
 const blank=!workHasEntries()&&!current.receipt&&!current.receiptLocked&&!(current.orderTabs||[]).length;
 const job=blank&&requestedWork(current.currentBatch)?null:
  recordedWork||(inActiveStore?current:matching.find(w=>w===current))||matching.at(-1);
 if(!job&&!blank&&(getState().workSheets||[]).length+1>=MAX_RETURN_WORK_SHEETS){$('beamSearchStatus').textContent=beamL(returnWorkCapacityMessage(MAX_RETURN_WORK_SHEETS,false),returnWorkCapacityMessage(MAX_RETURN_WORK_SHEETS,true));
  notice($('beamSearchStatus').textContent,'warning');return false;
 }
 if(beamView(false,true)===false)return false;
 if(job){
  if(job!==getState()&&!switchWorkTab(job.currentBatch)){beamView(true);return false;}
  if(getState().receipt!==id&&!switchOrderTab(id)){notice(beamL('검수 대상 고정을 먼저 해제해 주세요.','Unlock the current order first.'),'warning');return false;}
 }else{
  if(!blank&&!switchWorkTab('',true)){beamView(true);return false;}
  if(!setSearchMode(mode)){beamView(true);return false;}
  if(mode==='b2b'){
   const r=rows[0],name=r.seller||r.company||'';
   getState().store=name;getState().storeSelection={name,company:r.company||'',address:r.address||''};
  }
  if(!assignReceipt(id)){beamView(true);return false;}
 }
 consumeRequest();
 focusBeamInput('barcode','overviewStatus');
 return true;
}

return {beamKnownJobs,beamKnownAsns,beamNewSearch,beamInspectionEscape,enterInspection:beamEnter,openReturnScope};
}
