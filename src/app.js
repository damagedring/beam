import { attachMobileCamera } from './platform/camera-scan.js';
import { checkedWorkJSONSize as checkWorkJSONSize } from './features/returns/work-size.js';
import { createActivityProjection } from './features/returns/activity-projection.js';
import { createReturnsNavigation } from './features/returns/navigation-controller.js';
import { createReturnsPeeks } from './features/returns/peeks.js';
import { attachReturnsSelection } from './features/returns/selection.js';
import { attachExampleWorkbook } from './app/example-workbook.js';
import { attachWorkSidebar } from './app/work-sidebar.js';
import { attachReferencePanel, createReferenceDataApplier, dataDefinitions } from './app/reference-panel.js';
import { createInspectionView } from './features/returns/inspection-view.js';
import { attachReturnsRecovery } from './app/browser-recovery.js';
import { attachPrinting } from './app/printing.js';
import { attachSettingsMenu } from './app/chrome.js';
import { attachReturnsAllocation } from './features/returns/allocation.js';
import { activityCellState as classifyActivity, activityMarkup as renderActivityMarkup } from './features/returns/activity-view.js';
import { parseDelimited, identifierValue, quantityValue, excelDateValue, orderDateText } from './import/cell-values.js';
import { createReferenceRowAdapter, headerKey, headerIndex } from './import/return-reference-rows.js';
import { suggestExpectedProducts } from './features/returns/reference-suggestions.js';
import { validateReturnsWorkSession } from './features/returns/work-session-codec.js';
import { createReturnsCompletion } from './features/returns/completion.js';
import { attachReferenceImport } from './app/reference-import.js';
import { createWorkSession, workFields } from './features/returns/work-session.js';
import { createPickingLocationView, locationTypeKey } from './features/returns/picking-location.js';
import { lastScannedCountLabel, drawLastScanned as renderLastScanned } from './features/returns/last-scan.js';
import { createReturnTracking } from './features/returns/tracking.js';
import { attachReturnsSearch } from './features/returns/search.js';
import { createReturnsView } from './features/returns/view-navigation.js';
import { attachHome } from './app/home.js';
import { createMappingUI } from './import/mapping/ui.js';
import { createWorkDelta } from './features/returns/work-delta.js';
import { createOriginalOrderUI } from './features/returns/original-order-ui.js';
import { attachDriveExport } from './app/drive-export.js'; import { cartonDriveLog, returnDriveLog } from './app/drive-completion-log.js';
import { attachOneDriveExport } from './app/onedrive-export.js';
import { attachOrganization } from './app/organization.js';
import { returnReportFields, validateReturnReportProfile, formatReturnReport } from "./domain/return-report.js";
import { folderShellMarkup, placeFolderOnRibbon } from './components/folder-reel/view.js';
import { createOriginalOrderLookup } from './domain/original-order-lookup.js';
import { createNoticeStrips } from './ui/notice-strip.js';
import { MappingCore, returnChannelExact, returnChannelKey, returnChannelValues } from './import/mapping/profiles.js';
import { createPrintSession } from './platform/print.js';
import { createNavigation } from './app/navigation.js';
import { attachMobileQuantities } from './features/returns/quantities.js';
import { attachReturnIntake } from './features/returns/intake.js';
import { createIntakeStore } from './features/returns/intake-store.js';
import { attachProgressMarkers, coverageReadout } from './components/inspection-progress/view.js';
import { createReturnsScanCommands } from './features/returns/scan-commands.js';
import { mergeProductBrands } from "./domain/product-identity.js";
import { productIdentityMarkup } from "./components/product-identity/view.js";
import { attachCartonWorkspace } from "./features/cartons/workspace.js";
import { createOutboundDraftRepository } from "./features/cartons/drafts.js";
import { validateCartonMappings, prepareCartonReferences, createCartonReferenceIdentity, createCartonProfileNamespaces } from "./features/cartons/reference.js";
import { validateLabelPapers } from "./domain/product-labels.js";
import { latestScanEvent, recentScanEvents, scanHistoryPage } from "./domain/scan-history.js";
import { createIndexedRecoveryStore } from "./platform/indexed-recovery.js";
import { createReferenceFingerprint } from "./platform/reference-fingerprint.js";
import { createInspectionInput, flashScanFormat } from "./platform/inspection-input.js";
import { createScanAudio } from "./platform/scan-audio.js";
import { summarizeExpectedInventoryStatus } from "./domain/expected-inventory-status.js";
import { key, units, eventCode, matches, getIndex, invalidate, masterInfo, reconcile, asnProgress, storeMatches, inspectEntry, entryOutcome, candidateReceipts, readScanIndex, excessEntrySet, inspectionOverages } from "./domain/reconcile.js";
import { readWorkbook as readSpreadsheet } from "./import/workbook.js";
import { encodeReceiptCode128 } from "./domain/code128.js";
import { dispatchFields, validateDispatchProfile } from './domain/carton-verification.js';
import { looksLikeTracking, beamInitialKey } from "./domain/search-keys.js";
import { createLocalization } from "./ui/localization.js";
import { createInspectionCompletionStore } from './platform/inspection-completions.js';
import { defaultInspectionWorkspace } from './platform/inspection-completion-record.js';
const ReferenceFingerprint = createReferenceFingerprint({
 currentData: () => state.data,
 getIndex,
 // Refresh confirmation state without replacing drafts or moving focus.
 refresh: () => { invalidateConfirmations(); updateConfirmButton(); },
});

// Exact legacy JSON token comparison uses bounded tokens, not JSON.parse of the
// old full-data signature and not a second whole reference JSON allocation.
function* confirmationJSONTokens(value){
 const active=new Set();
 function* walk(v,inArray=false){
  if(v===null){yield 'null';return;}const type=typeof v;
  if(type==='string'||type==='boolean'||type==='number'){yield JSON.stringify(v);return;}
  if(type==='undefined'||type==='function'||type==='symbol'){if(inArray){yield 'null';return;}throw Error('Unsupported legacy JSON value');}
  if(type!=='object'||active.has(v)||typeof v.toJSON==='function')throw Error('Unsupported legacy JSON structure');
  active.add(v);
  if(Array.isArray(v)){yield '[';for(let i=0;i<v.length;i++){if(i)yield ',';yield* walk(v[i],true);}yield ']';}
  else{yield '{';let first=true;for(const key of Object.keys(v)){const item=v[key],t=typeof item;if(t==='undefined'||t==='function'||t==='symbol')continue;if(!first)yield ',';first=false;yield JSON.stringify(key);yield ':';yield* walk(item);}yield '}';}
  active.delete(v);
 }
 yield* walk(value);
}
function exactLegacyConfirmation(signature,receipt,context){
 if(typeof signature!=='string'||!signature.startsWith('['))return false;
 let offset=0;try{for(const token of confirmationJSONTokens([context.batch,state.data,context.byReceipt.get(receipt)||[],context.currentPending])){if(!signature.startsWith(token,offset))return false;offset+=token.length;}return offset===signature.length;}catch{return false;}
}

let uiIndexCache=null,renderReadCache=null,dataJsonCache=null;
let historyPage=0;
function customerLookupKey(value){return String(value??'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();}

function returnChannelFormValues(b2b,b2c){
 const split=v=>String(v??'').split(/[,，、]/u).map(x=>x.trim()).filter(Boolean);
 return returnChannelValues({b2b:split(b2b),b2c:split(b2c)});
}
function returnChannelFormText(value,fallback){return value===undefined?fallback:[].concat(value).join(', ');}
const returnChannelInputLimit=8192;
// Lookup files stay separate from the inspection work envelope.
const PhoneOrderCore=createOriginalOrderLookup(identifierValue);
const Engine={
 getIndex,invalidate,parseDelimited,identifierValue,quantityValue,excelDateValue,orderDateText,headerKey,headerIndex,
 table:createReferenceRowAdapter(PhoneOrderCore),masterInfo,reconcile,validateSession:validateReturnsWorkSession,
 key,units,eventCode,matches,storeMatches,suggest:suggestExpectedProducts,asnProgress,
};

function readWorkbook(file,wantedKind,onProgress,hooks,workbookSource){
 return readSpreadsheet(file,wantedKind,onProgress,hooks,{Engine,MappingCore,PhoneOrderCore,returnChannelExact,language,workbookSource});
}

const PhoneOrderUI=createOriginalOrderUI(PhoneOrderCore);

let language='ko';try{language=localStorage.getItem('returns-app-language')==='en'?'en':'ko';}catch{}
const beamL=(ko,en)=>language==='en'?en:ko;
/* Local mapping preferences are intentionally separate from work state/JSON. */
// The component owns meaning and accessibility; the sprite owns artwork.
function beamIcon(role){return '<svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#beam-glyph-'+role+'"/></svg>';}
const cartonProfiles=createCartonProfileNamespaces();
const MappingUI=createMappingUI({
 document, storage:()=>localStorage, performance, isEnglish:()=>language==='en', isImportBusy:()=>dataImportBusy, readRawSource:()=>state.sources?.raw,
 MappingCore, returnChannelExact, returnChannelKey, returnChannelValues,
 returnChannelFormText, returnChannelFormValues, returnChannelInputLimit,
 defaultInspectionWorkspace, cartonProfiles, validateCartonMappings,
 returnReportFields, validateReturnReportProfile, dispatchFields,
 validateDispatchProfile, validateLabelPapers, locationTypeKey,
 Engine, readWorkbook, applyLiveChannelProfile, runCombinedWorkbook,
 uiConfirm, download, draw,
});


const { tr, uiData, setUI, refreshUI, localizeStatic, invalidateProtectedText }=createLocalization({
 document,getLanguage:()=>language,getState:()=>state,getIndex,
});
function uiConfirm(message){return globalThis.confirm(uiData(message));}
const ui=tr;
const productCollator=new Intl.Collator('ko-KR',{numeric:true,sensitivity:'base'});
function sortProductRows(rows){const namesByKey=new Map();for(const r of rawRows(state.receipt)){const k=Engine.key(r);if(!namesByKey.has(k))namesByKey.set(k,new Set());if(String(r.name||'').trim())namesByKey.get(k).add(r.name);}const masterNames=uiIndex().masterNames;const actualName=r=>{const names=namesByKey.get(r.key);if(!r.unregistered&&names&&!names.size)return '';if(['ASN 상품명 없음','상품 정보 없음'].includes(r.name)&&!names?.has(r.name)&&!masterNames.has(r.name))return '';return String(r.name||'').trim();};const group=s=>!s?3:/^[0-9]/.test(s)?0:/^[A-Za-z]/.test(s)?1:2;return rows.map((r,i)=>({r,i,name:actualName(r)})).sort((a,b)=>group(a.name)-group(b.name)||productCollator.compare(a.name,b.name)||productCollator.compare(String(a.r.sku||''),String(b.r.sku||''))||productCollator.compare(String(a.r.barcode||''),String(b.r.barcode||''))||String(a.r.key||'').localeCompare(String(b.r.key||''),'en')||a.i-b.i).map(x=>x.r);}

// The resolved ASN's store is presentation only: never narrow candidates with it.
function resolvedStoreName(){
 if(!state.receipt)return '';
 const names=[...new Set(rawRows(state.receipt).map(r=>String(r.seller||r.company||'').trim()).filter(Boolean))];
 return names.length===1?names[0]:'';
}
function syncStoreDisplay(){
 const input=$('store');
 if(document.activeElement===input)return;
 input.value=state.store||resolvedStoreName();
}
function matchesStore(r){const selected=state.storeSelection;if(selected&&state.store===selected.name)return (r.seller||r.company||'')===selected.name&&(r.company||'')===selected.company&&(r.address||'')===selected.address;return Engine.storeMatches(r,state.store);}
function drawAsnProgress(){
 const p=Engine.asnProgress(state.data,state.receipt,state.scans,state.pending||[],state.currentBatch||''),english=language==='en';
 $('asnProgress').dataset.phase=p.phase;
 $('orderCoverage').dataset.phase=p.phase;
 setUI('asnProgressStatus',p.phase==='waiting'?(state.receipt?'ASN 기준 데이터 없음':'ASN 선택 필요'):isInspectionConfirmed()?'✓ ASN 검수 완료':p.complete?'ASN 수량 일치 · 완료 대기':p.phase==='excess'?'! ASN 수량 초과':p.phase==='warning'?'! ASN 확인 필요':'… ASN 검수 진행',false,false);
 $('asnProgressCount').textContent=state.receipt?tr('실물')+' '+p.actual.toLocaleString()+' / '+tr('예정')+' '+p.expected.toLocaleString()+' EA':'— / —';
 setUI('asnProgressScope',(state.receipt?'ASN '+state.receipt+' · ':'')+'현재 ASN 전체 · 실물 / Expected quantity',false,true);
 const coverage=$('asnCoverage'),bar=$('asnProgressBar'),details=$('asnCoverageDetails'),qty=$('asnCoverageQuantity');
 const readout=coverageReadout({...p,remaining:Math.max(0,p.expected-p.covered)},english,{
  unverified:Math.max(0,p.actual-p.covered-p.excess),locked:isInspectionConfirmed(),
 });
 qty.textContent=readout.quantity;coverage.textContent=readout.percent;
 details.textContent=p.percent===null?(english?'Waiting for order data':'오더 기준 대기'):readout.details;
 bar.value=readout.fill;
 bar.setAttribute('aria-valuetext',[qty.textContent,coverage.textContent,details.textContent].filter(Boolean).join(' · '));
 $('asnBatchCount').textContent=tr('현재 묶음')+' '+p.batch.toLocaleString()+' · '+tr('미배정 입력')+' '+p.unassigned.toLocaleString();
 $('mobileBatchCount').textContent=$('asnBatchCount').textContent;
}

const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const returnProgressMarkers=attachProgressMarkers(document,() => language==='en',() => beamIcon('warning'),{track:'returnProgressTrack',markers:'returnProgressMarkers',note:'returnProgressNote'});
// Keep phone keyboards tied to deliberate input taps, not navigation.
function beamPhoneUI(){return globalThis.matchMedia?.('(max-width: 760px) and (any-pointer: coarse)').matches===true;}
function focusBeamInput(id,fallback){
 const field=$(id);
 if(!beamPhoneUI()||document.activeElement===field){field.focus({preventScroll:true});return;}
 if(fallback)$(fallback)?.focus({preventScroll:true});
}
const makeId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let lastBarcode='',receiptIds=[];
let viewedSheetKey=null;
let state={version:1,data:{raw:[],sku:[],loc:[]},scans:[],receipt:'',sources:{},pending:[],store:'',audit:[]},dirty=false;
function audit(action,events=[],receipt='',note=''){state.audit??=[];state.audit.push({id:makeId(),at:new Date().toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,offsetMinutes:-new Date().getTimezoneOffset(),action,receipt,events:events.map(s=>({id:s.id||'',barcode:s.barcode||'',sku:s.sku||'',kind:s.kind||'barcode',qty:Engine.units(s),inputSource:s.inputSource||'scanner',at:s.at})),note});}
const noticeStrips=createNoticeStrips(document,$('beamNoticeStrip'));
const actionable=/확인|필요|선택|오류|없|불가|경고|다시|verify|warning|cannot|not found|select|required|unavailable|try again/i;
for(const [id,options] of Object.entries({
 feedback:{transient:true,scope:'inspection',tone:inspectionNoticeTone,accept:text=>!text.includes('개 등록')||/ASN 변경|배정 확인/.test(text)},
 cartonFeedback:{transient:true,scope:'inspection',tone:inspectionNoticeTone},
 beamDriveExportStatus:{container:'beamDriveNotice'},beamOneDriveExportStatus:{container:'beamOneDriveNotice'},
 cartonSearchNote:{container:'cartonFind',tone:'warning'},cartonSource:{accept:text=>actionable.test(text)},
 beamSearchStatus:{accept:text=>!/^검색 결과|^\d+[\s,]+(orders?|results?|matches)/i.test(text)&&actionable.test(text)},
 cartonImportError:{transient:true,tone:'error'},allocationError:{scope:'inspection',tone:'error'},
 demoStatus:{},reportNotice:{},productLabelStatus:{},
 beamEmptyText:{container:'beamEmpty',accept:text=>actionable.test(text)},
}))noticeStrips.bind(id,options);

function inspectionNoticeTone(node){
 return /초과|excess|over expected|오류|error/i.test(node.textContent)?'error':'warning';
}
function showImportNotice(message,tone='info',announce=true){
 noticeStrips.show(tr(message),{tone,scope:'ui',key:'reference-import',announce});
}
function notice(msg,severity='info',reason=''){
 const message=$('message'),dialog=$('dialogNotice');
 const important=severity!=='info';
 message.dataset.reason=reason;
 for(const k of ['warning','error'])message.classList.toggle('notice-'+k,severity===k);
 message.classList.toggle('beam-notice-source',!important);
 dialog.classList.toggle('beam-notice-source',!important);
 setUI('message',msg,false,true);setUI('dialogNotice',msg,false,true);
 message.style.display=msg?'block':'none';
 if(msg){
  const activeDialog=[...document.querySelectorAll('dialog[open]')].at(-1);
  noticeStrips.show(message.textContent,{tone:severity,scope:!activeDialog&&document.body.dataset.beamView==='inspection'?'inspection':'ui',announce:activeDialog?activeDialog.id!=='dataDialog':!!message.closest('[hidden],[inert]')});
 }
}
const {allocationEvent, allocationOptions, allocationReviewEntries, asnStoreKey, currentOrderComparison,
 drawAsnNavigation, drawOrderWorkspace, drawReturnMixHint, drawWorkUnverified, eventInCurrentMode,
 excessAllocationSource, openAllocation, positionReturnMixHint, routeUniqueOrder, selectedWorkStoreKey,
 stageOutsideScans, switchOrderTab, wmsUnverifiedEntries}=attachReturnsAllocation({
 $, document, Engine, audit, beamL:(ko,en)=>beamL(ko,en), candidateReceipts, changed,
 completionMark:id=>completionMark(id), draw, entryOutcome, esc, excessEntrySet, focusBeamInput,
 inspectEntry, inspectionCompletion:id=>inspectionCompletion(id), inspectionReportState:()=>inspectionReportState(),
 isB2C, getLanguage:()=>language, setLastBarcode:value=>{lastBarcode=value;}, lastKey, makeId, modeAllowsReceipt,
 notice, openUtilityDialog, readScanIndex, receiptDisplay:id=>receiptDisplay(id), reconcileView,
 referenceFingerprintState:()=>referenceFingerprintState(), refreshReportDialog,
 getReadCache:()=>renderReadCache, startNewWork:(...args)=>startNewWork(...args),
 getState:()=>state, setState:value=>{state=value;}, storeReceiptCandidates,
 tr, uiIndex, workAllowsReceipt:id=>workAllowsReceipt(id), workReceiptGate:()=>workReceiptGate(),
});
const {closeReceiptList, closeStoreList, receiptDisplay, receiptIdentityLabel, renderReceiptList, resetReceiptIndex}=attachReturnsSelection({
 $, document, window, Engine, assignReceipt, audit, changed, customerLookupKey, draw, esc, focusBeamInput,
 isB2C, getLanguage:()=>language, setLastBarcode:value=>{lastBarcode=value;}, looksLikeTracking,
 matchesStore, modeReceiptIds, notice, getOrderSearchCache:()=>orderSearchCache,
 setOrderSearchCache:value=>{orderSearchCache=value;}, rawRows, getReceiptIds:()=>receiptIds,
 releaseBatch, resolvedStoreName, selectCustomerOrder, setSearchMode, getState:()=>state,
 storeReceiptCandidates, syncStoreDisplay, tr, trackingNotFound:()=>trackingNotFound(),
 trackingOrders:value=>trackingOrders(value), uiIndex, workContextWarning:()=>workContextWarning(),
 workHasEntries:()=>workHasEntries(), workReceiptGate:()=>workReceiptGate(),
});
const {workHasEntries, workReceiptGate, workAllowsReceipt, workContextWarning, workSnapshot,
 workLabel, normalizedActiveWork, drawWorkTabs, switchWorkTab, startNewWork, activeWorkAudit}=createWorkSession({
 $, document, requestAnimationFrame, getState:()=>state, setState:value=>{state=value;},
 getLanguage:()=>language, isImportBusy:()=>dataImportBusy, isB2C, selectedWorkStoreKey, modeAllowsReceipt,
 asnStoreKey, notice, receiptDisplay, rawRows, makeId, closeStoreList, closeReceiptList, resolvedStoreName,
 resetWorkView:()=>{lastBarcode='';orderSearchCache=null;historyPage=0;inspectionView.resetPage();}, changed, draw,
});

const {inspectionReportState, referenceFingerprintState, awaitReferenceFingerprint, confirmationContext,
 confirmationSignature, invalidateConfirmations, inspectionCompletion, isInspectionConfirmed, completionLabel,
 completionMark, completionState, completeLocalInspection, confirmMatchedInspection}=createReturnsCompletion({
 getState:()=>state, setState:value=>{state=value;}, getLanguage:()=>language, getReadCache:()=>renderReadCache,
 selectedWorkStoreKey, readScanIndex, rawRows, reconcileView, tr, Engine, receiptDisplay, formatReturnReport,
 MappingUI, ReferenceFingerprint, exactLegacyConfirmation, asnStoreKey, esc, beamIcon,
 confirmationFingerprintGuard, audit, changed, draw, focusBeamInput, onCompleted:(record,events)=>{if(organization.complete(()=>({workflow:'return',at:record.at,outcome:record.outcome,scanCount:events().length})))return;const makeLog=()=>returnDriveLog(record,events(),Engine);driveExport.queueCompletion(makeLog);oneDriveExport.queueCompletion(makeLog);},
});

const inspectionView=createInspectionView({
 $, getState:()=>state, getLanguage:()=>language, setReceiptIds:value=>{receiptIds=value;},
 enforceActiveMode, syncSearchMode, referenceFingerprintState, closeOrderInfo, syncAvailabilitySetting,
 endQuestPeek, closeDiscrepancyPreview, modeReceiptIds, isB2C, storeReceiptCandidates, workReceiptGate,
 receiptDisplay, closeReceiptList, syncStoreDisplay, drawWorkTabs, setMarkup, tr, setUI,
 receiptIdentityLabel, receiptBarcodeValue, drawOverviewTracking:rows=>drawOverviewTracking(rows), rawRows,
 drawWorkUnverified, currentOrderComparison, sortProductRows, esc, productIdentityMarkup, uiData,
 pickingLocationLine:row=>pickingLocationLine(row),
});
const {drawWorkspaceContext,drawInspectionTotals,drawComparison}=inspectionView;
const {latestSheetEvent,scanActivityRows,sheetEvents,syncSheetView,undoSheetEvent,legacyScanOutcomes}=createActivityProjection({
 $, Engine, allocationOptions, candidateReceipts, entryOutcome, eventInCurrentMode, excessAllocationSource,
 focusBeamInput, getHistoryPage:()=>historyPage, setHistoryPage:value=>{historyPage=value;}, inspectEntry,
 resetComparisonPage:()=>inspectionView.resetPage(), getLanguage:()=>language, setLastBarcode:value=>{lastBarcode=value;},
 lastKey, latestScanEvent, matchesReference, matchesStore, mergeProductBrands, receiptDisplay, recentScanEvents,
 reconcileView, getReadCache:()=>renderReadCache, undoScan:event=>returnsScan.undo(event), scanHistoryPage,
 selectedWorkStoreKey, setUI, getState:()=>state, tr, getViewedSheetKey:()=>viewedSheetKey,
 setViewedSheetKey:value=>{viewedSheetKey=value;},
});


var browserRecovery;
let workbenchReady=false;
function changed(){dirty=true;setUI('saved','저장 필요',false,false);browserRecovery?.schedule();}

function reconcileView(data,receipt,scans){if(!renderReadCache)return Engine.reconcile(data,receipt,scans);let byScan=renderReadCache.get(data);if(!byScan){byScan=new WeakMap();renderReadCache.set(data,byScan);}let byReceipt=byScan.get(scans);if(!byReceipt){byReceipt=new Map();byScan.set(scans,byReceipt);}if(!byReceipt.has(receipt))byReceipt.set(receipt,Engine.reconcile(data,receipt,scans));return byReceipt.get(receipt);}
function rawRows(receipt){return Engine.getIndex(state.data).rawByReceipt.get(receipt)||[];}
let orderSearchCache=null,storeCandidateCache=null;
function uiIndex(){
 const core=Engine.getIndex(state.data),customerNames=state.customerNames;
 if(uiIndexCache?.core===core&&uiIndexCache.customerNames===customerNames)return uiIndexCache;invalidateProtectedText();orderSearchCache=null;storeCandidateCache=null;
 const stores=new Map(),modeIds={b2b:[],b2c:[]},modeSets={b2b:new Set(),b2c:new Set()},external=new Map(),masterNames=new Set(state.data.sku.map(r=>r.name).filter(Boolean)),orderSearch=new Map(),orderExact=new Map();
 const addExact=(text,id)=>{if(!text)return;if(!orderExact.has(text))orderExact.set(text,new Set());orderExact.get(text).add(id);};
 for(const [id,rows]of core.rawByReceipt){
  const values=[...new Set(rows.map(r=>r.external).filter(Boolean))];external.set(id,values);for(const value of [id,...values])addExact(value,id);
  const names=customerNames&&Object.hasOwn(customerNames,id)?customerNames[id]:[];const mode=core.hasReturnChannel?core.returnChannels.get(id):names.length?'b2c':'b2b';if(mode){modeIds[mode].push(id);modeSets[mode].add(id);}orderSearch.set(id,{numberKeys:[id,...values].map(v=>v.toLowerCase()),nameKeys:[...new Set(names.map(customerLookupKey))],names,expected:rows.reduce((sum,r)=>sum+r.qty,0)});
  if(mode==='b2b')for(const r of rows){const key=JSON.stringify([r.seller||r.company||'',r.company||'',r.address||'']);if(!stores.has(key))stores.set(key,{row:r,name:r.seller||r.company||'',company:r.company||'',address:r.address||'',receipts:new Set()});stores.get(key).receipts.add(id);}
 }
 uiIndexCache={core,stores,modeIds,modeSets,external,masterNames,ids:[...core.rawByReceipt.keys()],orderSearch,orderExact,customerNames};return uiIndexCache;
}
function isB2C(){return state.searchMode==='b2c';}
function modeReceiptIds(){return uiIndex().modeIds[isB2C()?'b2c':'b2b'];}
function modeAllowsReceipt(id){return uiIndex().modeSets[isB2C()?'b2c':'b2b'].has(id);}
function clearModeSelection(){state.receipt='';state.assignment='';state.receiptLocked=false;state.autoPaused=true;lastBarcode='';}
function enforceActiveMode(){if(state.receipt&&rawRows(state.receipt).length&&!modeAllowsReceipt(state.receipt))clearModeSelection();}
function syncSearchMode(){
 const b=isB2C(),en=language==='en',bound=workHasEntries();for(const [id,active] of [['searchB2B',!b],['searchB2C',b]])$(id).setAttribute('aria-disabled',String(bound&&!active));$('store').readOnly=bound;$('customerQuery').readOnly=bound;$('workScopeBar').hidden=bound;$('searchB2B').setAttribute('aria-pressed',String(!b));$('searchB2C').setAttribute('aria-pressed',String(b));$('searchB2B').textContent=en?'B2B · Store':'B2B · 매장';$('searchB2C').textContent=en?'B2C · Customer':'B2C · 고객';
 $('storeSearchField').hidden=b;$('customerSearchField').hidden=!b;$('customerQuery').disabled=!!state.receiptLocked;$('customerQuery').placeholder=en?'Customer name or return tracking number':'고객명 또는 반송장번호';$('customerQuery').previousElementSibling.textContent=en?'Customer name':'고객명';
 $('store').placeholder=en?'Store name or return tracking number':'매장명 또는 반송장번호';
 $('receipt').placeholder=b?(en?'Customer name or return tracking':'고객명 또는 반송장번호'):(en?'Order number':'오더번호');$('receipt').setAttribute('aria-label',$('receipt').placeholder);
 $('rawImportModeLabel').textContent=en?'Expected order import':'예정 자료 적용';$('rawImportMode').options[0].textContent=en?'Replace':'교체';$('rawImportMode').options[1].textContent=en?'Add orders · reject duplicate keys':'오더 추가 · 중복 키 거절';
}
function setSearchMode(mode){if(!['b2b','b2c'].includes(mode))return false;if(mode===(isB2C()?'b2c':'b2b'))return true;if(workHasEntries())return workContextWarning();if(state.receiptLocked){notice(tr('검수 대상 고정을 먼저 해제해 주세요.'),'warning');return false;}closeReceiptList();closeStoreList();closeDiscrepancyPreview();clearModeSelection();state.store='';delete state.storeSelection;$('store').value='';$('barcode').value='';state.searchMode=mode;orderSearchCache=null;$('customerQuery').value='';changed();draw();if(!beamPhoneUI())(isB2C()?(state.receiptLocked?$('searchB2C'):$('customerQuery')):$('store')).focus();return true;}
function selectCustomerOrder(id){if(!isB2C()||!workAllowsReceipt(id)||state.receiptLocked&&id!==state.receipt)return false;state.receipt=id;state.assignment='선택됨';state.autoPaused=true;state.orderTabs=[...new Set([...(state.orderTabs||[]),id])];changed();draw();$('customerQuery').value='';focusBeamInput('barcode');return true;}
function storeReceiptCandidates(){
 if(isB2C())return [];const ix=uiIndex(),key=JSON.stringify([state.store||'',state.storeSelection||null]);
 if(storeCandidateCache?.ix===ix&&storeCandidateCache.key===key)return storeCandidateCache.ids;
 const selected=new Set();for(const st of ix.stores.values())if(matchesStore(st.row))for(const id of st.receipts)selected.add(id);
 const ids=ix.modeIds.b2b.filter(id=>selected.has(id));storeCandidateCache={ix,key,ids};return ids;
}
function matchesReference(r,event){return Engine.matches(r,event,state.data);}
function getCandidates(){let list=storeReceiptCandidates();for(const scan of (state.pending||[]).filter(e=>!e.holdForStore))list=list.filter(id=>rawRows(id).some(r=>matchesReference(r,scan)));return list;}
function drawSuggestions(){const selected=state.storeSelection;const eligible=!isB2C()&&!state.receipt&&!state.autoPaused&&!!selected?.name&&selected.name===state.store;const ids=eligible?getCandidates():[],show=ids.length>1;$('scanSuggestions').classList.toggle('hidden',!show);if(!show){$('suggestedProducts').innerHTML='';return;}const items=Engine.suggest(state.data.raw,ids,state.pending||[],2);$('suggestionHeading').textContent=tr(items.length?'이 상품이 있으면 먼저 스캔해 보세요':'ASN을 직접 선택해 주세요');$('suggestionNote').textContent=tr(items.length?'아직 검수하지 않은 실물이 있을 때만 스캔하세요.':'먼저 스캔할 상품을 찾지 못했습니다. 입력 기록은 유지됩니다.');$('suggestedProducts').innerHTML=items.map(item=>`<li><span class="suggest-name">${esc(item.name||tr('상품명 없음'))}</span><span class="suggest-code">${esc(item.code)}</span>${item.sku&&item.sku!==item.code?`<span class="suggest-sku">SKU ${esc(item.sku)}</span>`:''}</li>`).join('');}
function setMarkup(id,html){const el=$(id);if(el.innerHTML!==html)el.innerHTML=html;}
function draw(scanOnly=false){
 scanOnly=scanOnly===true;
 renderReadCache=new Map();
 try{
  invalidateConfirmations();
  if(!scanOnly)drawWorkspaceContext();
  const rows=reconcileView(state.data,state.receipt,state.scans);
  drawInspectionTotals(rows);
  if(!scanOnly)drawOrderWorkspace();
  drawComparison(rows);syncSheetView();drawLast(rows);drawScanActivity(rows);drawSkuQuest(rows);drawLastScanned(rows);
  drawAsnProgress();returnProgressMarkers.update(state.receipt,inspectionOverages(state.data,state.receipt,state.scans));updateConfirmButton();drawReturnMixHint(rows);drawAsnNavigation();
  if(!scanOnly){drawSuggestions();drawTargetLock();updateDataRows();PhoneOrderUI.sync();}
 }finally{renderReadCache=null;}
 if(workbenchReady){
  beamSaveState();
  if(!navigation.isInspection())beamRender();
  if(!scanOnly&&!$('beamSidebar').hidden)beamDrawJobs();
 }
}
function locationMarkup(r){if(state.availabilityEnabled!==true||!r)return '';const info=pickingLocationData(r);if(info.reason)return esc(tr(info.reason));return info.groups.map(({zone,locs})=>`<div class="loc-entry">${zone?`<span class="loc-zone"><span class="loc-zone-label">${esc(tr('구역'))}</span> ${esc(zone)}</span>`:''}${locs.map(full=>`<span class="loc-full">${esc(language==='en'?'Picking location':'피킹 위치')} ${esc(full)}</span>`).join('')}</div>`).join('')+(info.missingType?'<small>'+esc(language==='en'?'Some location types need verification':'일부 위치 유형 확인 필요')+'</small>':'');}
function phase(name){for(const key of ['progress','complete','warning','excess'])$('scanresult').classList.toggle('state-'+key,key===name);}
function showDifference(value,label){$('remaining').textContent=value;$('remaining').setAttribute('aria-label',label);}
function drawLast(rows){$('scanresult').setAttribute('data-quantity-state','');if(!state.receipt&&sheetEvents().length){phase(getCandidates().length?'progress':'warning');const last=latestSheetEvent(),rawMatches=state.data.raw.filter(x=>modeAllowsReceipt(x.receipt)&&matchesStore(x)&&matchesReference(x,last)),master=Engine.masterInfo(state.data,last),matches=rawMatches.length?rawMatches:[],skuNames=matches.length?[...new Set(matches.map(x=>x.sku).filter(Boolean))]:[master.sku].filter(Boolean),names=matches.length?[...new Set(matches.map(x=>x.name).filter(Boolean))]:[master.name].filter(Boolean);setUI('lastsku',(skuNames.length>1||(!rawMatches.length&&master.conflict))?'SKU 정보 충돌':skuNames[0]||(last.kind==='sku'?last.sku:'SKU 확인 필요'),false,true);setUI('lastname',(names.length>1||(!rawMatches.length&&master.conflict))?'상품명 확인 필요':names[0]||'상품 정보 없음',false,true);setUI('lastbarcode',Engine.eventCode(last)+(last.kind==='sku'?' · 수동 SKU':''),false,true);setUI('laststatus',state.autoPaused?'ASN을 선택해 주세요':getCandidates().length?'상품을 더 스캔해 주세요':'상품과 매장을 확인해 주세요',false,false);setUI('location','',false,true);setUI('itemdelta','',false,false);showDifference('—',tr('입력 기록 유지'));setUI('remaininglabel','입력 기록 유지',false,false);setUI('lastcount',`입력 ${(state.pending||[]).reduce((n,s)=>n+Engine.units(s),0)}개`,false,false);return;}const r=rows.find(x=>x.key===lastBarcode||x.barcode===lastBarcode);setUI('lastsku',r?(r.sku||'SKU 정보 없음'):'—',false,true);setUI('lastname',r?r.name:'',false,true);setUI('lastbarcode',r?r.barcode:'',false,true);setUI('laststatus',r?(r.unregistered&&!r.matchedInAsn?'현재 ASN에 없음':'ASN 포함')+' · '+(r.status==='일치'?'✓ 수량 일치':r.status==='정보 충돌'?'! 정보 충돌':r.status==='식별자 없음'?'! 식별자 없음':r.unregistered?'! 현재 ASN에 없음':r.actual>r.expected?'↑ 과입고':'… 검수 진행 · 부족') :'상품을 스캔해 주세요',false,false);const unsure=r&&(r.status==='정보 충돌'||r.status==='식별자 없음');$('scanresult').setAttribute('data-quantity-state',!r||unsure?'':r.unregistered?'unexpected':r.actual<r.expected?'shortage':r.actual>r.expected?'excess':'matched');phase(!r?'':unsure||r.unregistered?'warning':r.actual>r.expected?'excess':r.actual===r.expected?'complete':'progress');const delta=r?r.actual-r.expected:0;const matched=!!r&&!unsure&&!r.unregistered&&delta===0;const difference=r?(unsure?tr('확인'):delta>0?'+'+delta:delta):'—';showDifference(matched?'✓':difference,matched?tr('전산 · 실물 일치'):tr('실물 − 예정')+' '+difference);setUI('remaininglabel',!r?'실물 − 예정':unsure?'기준 정보 확인 필요':r?.unregistered?'ASN 미포함 수량':delta<0?'부족 수량':delta>0?'초과 수량':'전산 · 실물 일치',false,false);setUI('lastcount',r?`실물 ${r.actual} / 전산 수량 ${r.expected}`:'',false,false);$('location').innerHTML=locationMarkup(r);setUI('itemdelta',r?'차이 '+(r.actual-r.expected>0?'+':'')+(r.actual-r.expected):'',false,false);}
var dataImportBusy=false;
const {updateDataRows,updateDataApply,finishDataImport,dataImportError}=attachReferencePanel({
 $,getState:()=>state,isBusy:()=>dataImportBusy,mappingBusy:MappingUI.isBusy,
 isEnglish:()=>language==='en',tr,showImportNotice,countOriginalOrders:()=>PhoneOrderUI.count('orders'),
});
const replaceData=createReferenceDataApplier({
 $,getState:()=>state,getIndex,isEnglish:()=>language==='en',uiIndex,notice,showImportNotice,
 validateSession:Engine.validateSession,reconcileView,rawRows,audit,rememberLatest:key=>{lastBarcode=key;},lastKey,changed,draw,
});
function lastKey(ev){const rows=reconcileView(state.data,state.receipt,state.scans),matched=rows.filter(r=>!r.unregistered&&matchesReference(r,ev));return matched.length===1?matched[0].key:(ev.kind==='sku'?'M:':'X:')+Engine.eventCode(ev);}
function assignReceipt(id,automatic=false,keepStoreFocus=false){if(isB2C())return selectCustomerOrder(id);if(state.receiptLocked&&id!==state.receipt){notice('검수 대상 고정을 먼저 해제해 주세요.','warning');return false;}if(!workAllowsReceipt(id))return workContextWarning();let pending=(state.pending||[]).filter(e=>!e.holdForStore);const held=(state.pending||[]).filter(e=>e.holdForStore);const moving=[];if(moving.length){/* Explicit target selection re-evaluates this batch without changing its scanned content. */const prior=state.receipt;audit('ASN 연결 수정',moving,prior,'변경 ASN: '+id);state.scans=state.scans.filter(e=>!moving.includes(e));pending=[...pending,...moving.map(({receipt,...e})=>e)];}/* An explicit ASN choice accepts pending scans for reconciliation, including outside-ASN items. */state.currentBatch??=makeId();audit(automatic?'ASN 자동 연결':'ASN 수동 연결',pending,id);state.receipt=id;state.assignment=automatic?'자동 연결':'수동 연결';state.autoPaused=false;for(const scan of pending)state.scans.push({...scan,receipt:id,scanOutcome:entryOutcome(state.data,id,state.scans,scan),batch:scan.batch||state.currentBatch});lastBarcode=pending.at(-1)?lastKey(pending.at(-1)):'';state.pending=held;stageOutsideScans();changed();draw();if($('message').dataset.reason==='asn-selection')notice('');setUI('feedback','ASN '+id+' · '+state.assignment,false,true);if(!keepStoreFocus)focusBeamInput('barcode');return true;}
function autoAssign(keepStoreFocus=false){if(state.receiptLocked||state.receipt||state.autoPaused)return false;const ids=getCandidates();return ids.length===1?assignReceipt(ids[0],true,keepStoreFocus):false;}
function releaseBatch(){if(state.receiptLocked){notice('검수 대상 고정을 먼저 해제해 주세요.','warning');return;}const events=state.scans.filter(e=>e.receipt===state.receipt&&e.batch&&e.batch===state.currentBatch&&!e.allocationConfirmed);if(!state.receipt)return;if(!uiConfirm('현재 묶음 '+events.reduce((n,e)=>n+Engine.units(e),0)+'개를 보류로 돌리고 ASN을 수정할까요? 이전 묶음은 유지됩니다.'))return;const old=state.receipt;audit('ASN 연결 수정',events,old,'현재 묶음을 보류로 이동');state.scans=state.scans.filter(e=>!events.includes(e));state.pending??=[];state.pending.push(...events.map(({receipt,...e})=>e));state.receipt='';state.assignment='수정 중';state.autoPaused=true;lastBarcode='';changed();draw();$('receipt').focus();};
function drawTargetLock(){
 const locked=!!state.receiptLocked&&!!state.receipt,button=$('newreceipt');
 button.hidden=!locked&&!(state.receipt&&state.assignment==='자동 연결'&&!state.store?.trim()&&!state.storeSelection);button.disabled=!state.receipt;button.setAttribute('aria-pressed',String(locked));
 button.textContent=tr(locked?'고정 해제':'검수 대상 고정');
 button.setAttribute('title',tr(locked?'고정을 해제해도 기존 ASN과 입력 기록은 유지됩니다.':'선택한 ASN을 고정합니다. 다른 상품도 이 ASN의 검수로 기록됩니다.'));
 $('receiptToggle').disabled=locked;$('receipt').disabled=locked;$('store').disabled=locked;
 if(locked){closeReceiptList();closeStoreList();}
}
$('newreceipt').onclick=()=>{
 if(!state.receiptLocked&&$('receipt').value.trim()!==receiptDisplay(state.receipt)){const draft=resolveReceiptDraft($('receipt').value.trim());if(!draft){notice('목록에서 ASN을 선택해 주세요.','warning');$('receipt').focus();return;}if(!assignReceipt(draft))return;}
 if(!state.receipt)return;
 state.receiptLocked=!state.receiptLocked;
 audit(state.receiptLocked?'검수 대상 고정':'검수 대상 고정 해제',[],state.receipt);
 changed();draw();
 setUI('feedback',state.receiptLocked?'다른 ASN 상품은 현재 검수에 포함되지 않은 것으로 표시됩니다.':'고정 해제 · ASN을 다시 선택할 수 있습니다. 기존 기록은 유지됩니다.',false,false);
 (state.receiptLocked?$('barcode'):$('receipt')).focus();
};
// Clearing unassigned entries is intentionally not exposed; use undo, allocation or New work.

$('barcode').onkeydown=e=>{if(e.key==='Enter'&&(e.repeat||e.isComposing))e.preventDefault();};
const scanAudio = createScanAudio(window, () => localStorage);
function canRegisterScan(){
 if(!state.receipt&&(isB2C()||!selectedWorkStoreKey())){
  notice(isB2C()?(language==='en'?'Select an order before scanning.':'오더를 선택한 뒤 스캔해 주세요.')
   :(language==='en'?'Select the store before scanning.':'매장을 선택한 뒤 스캔해 주세요.'),'warning');
  return false;
 }
 if(!modeReceiptIds().length||(state.receipt&&!modeAllowsReceipt(state.receipt)))return false;
 if(!state.receiptLocked&&$('receipt').getAttribute('aria-invalid')==='true'){
  notice('목록에서 ASN을 선택해 주세요.','warning');return false;
 }
 return true;
}
const returnsScan = createReturnsScanCommands({
 current:()=>state,
 identity:{id:makeId,now:()=>new Date().toISOString()},
 routing:{
  canRegister:canRegisterScan,storeKey:selectedWorkStoreKey,autoAssign,event:allocationEvent,
  stageOutside:stageOutsideScans,moveUnique:routeUniqueOrder,
 },
 effects:{
  notice,audit,changed,draw,audio:scanAudio.play,scanFormat:active=>flashScanFormat($('barcode'),active),
  lastEvent:event=>{lastBarcode=lastKey(event);},
  pendingFeedback:()=>setUI('feedback',state.autoPaused?'ASN을 선택해 주세요 · 입력 기록 유지':
   getCandidates().length?'상품을 더 스캔해 주세요 · 입력 기록 유지':'상품과 매장을 확인해 주세요 · 입력 기록 유지',false,true),
  assignedFeedback:({value,quantity,moved,outcome})=>{
   const row=reconcileView(state.data,state.receipt,state.scans).find(item=>item.key===lastBarcode);
   const status=outcome==='held'?'ASN 배정 확인':row?.status||'확인 필요';
   setUI('feedback',value+' · '+quantity+'개 등록 · '+status+
    (moved?' · 검수 ASN 변경 '+(receiptDisplay(state.receipt)||state.receipt):''),false,true);
   if(outcome==='excess'&&row?.excess>0){
    const sku=row.sku||value;
    noticeStrips.show(beamL('초과 · SKU '+sku+' 실물 전량 '+row.actual+'개를 찾기 쉬운 박스에 따로 모아 주세요. 필요하면 사진을 남겨 주세요.',
     'Overage · Set all '+row.actual+' units of SKU '+sku+' aside together in an easy-to-find carton. Take a photo if needed.'),
     {tone:'error',scope:'inspection',key:'return-overage',announce:true});
   }
  },
 },
});
$('scanform').onsubmit=e=>{e.preventDefault();const barcode=$('barcode').value.trim();if(!barcode)return;if(returnsScan.register({barcode,kind:'code',qty:1,inputSource:'unified'})){$('barcode').value='';focusBeamInput('barcode');}};
$('undo').onclick=()=>undoSheetEvent();
$('reset').onclick=()=>{if(uiConfirm(`ASN ${state.receipt}의 스캔 기록만 초기화할까요? 저장된 작업파일은 바뀌지 않습니다.`)){returnsScan.reset();setUI('feedback','이 ASN의 스캔 기록을 초기화했습니다.',false,true);focusBeamInput('barcode');}};
$('filter').onchange=draw;$('results').ontoggle=draw;
function download(name,content,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
const date=()=>new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
function checkedWorkJSONSize(value,limit){return checkWorkJSONSize(value,limit,language==='en');}

/* v1.10 work-only backup. Reference and customer commitments bind local content;
   they are not signatures, access controls, anonymization or proof of authorship. */
const WorkDelta=createWorkDelta({getState:()=>state, isEnglish:()=>language==='en', workFields, Engine, MappingCore, ReferenceFingerprint, awaitReferenceFingerprint, checkedWorkJSONSize});

$('save').onclick=async()=>{
 try{
  const work={...state,savedAt:new Date().toISOString()};WorkDelta.validateWorkSheets(work);checkedWorkJSONSize(work);download('반품검수-작업-'+date()+'.json',JSON.stringify(work,null,2),'application/json');setUI('saved','다운로드 요청됨',false,false);notice('작업파일 다운로드를 확인하세요.');
 }catch(error){
  if(error?.code!=='WORK_SIZE_LIMIT'){notice(error.message,'error');return;}
  const prompt=language==='en'?'The complete backup exceeds 50 MB. Save inspection records only? Reference data, customer names and source labels will not be included. To restore, load the same original reference files and mappings first. Legacy confirmation text becomes unverified hash commitments. Scans at the end of saving are included.':'전체 작업파일이 50MB를 넘습니다. 검수 기록만 저장할까요? 기준자료·고객명·출처는 제외합니다. 복원하려면 동일한 원본 기준자료와 열 연결을 먼저 불러와야 합니다. 이전 확정 원문은 확정 권한 없는 참고 해시로 보관하며, 저장 완료 시점의 스캔까지 포함합니다.';
  if(!uiConfirm(prompt))return;
  try{const prepared=await WorkDelta.prepareSave();prepared.assertCurrent();download('반품검수-기록전용-원본필요-'+date()+'.json',prepared.text,'application/json');setUI('saved',language==='en'?'Records download requested':'기록 다운로드 요청됨',false,false);notice(language==='en'?'Verify the work-only backup download. Keep the matching original reference files separately.':'기록 전용 파일 다운로드를 확인하세요. 일치하는 원본 기준자료를 별도로 보관해야 합니다.');}catch(e){notice(e.message,'error');}
 }
};
$('restore').onclick=()=>$('backup').click();
$('backup').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 const before=state;
 try{
  if(f.size>50e6)throw Error('작업파일은 50MB 이하만 열 수 있습니다.');const parsed=JSON.parse(await f.text());let next;
  if(parsed?.format==='logistics-work-delta'){
   const prepared=await WorkDelta.prepareRestore(parsed);
   if(!uiConfirm(language==='en'?'Reference data and customer lookup data match. Restore these inspection records and replace the current work? Current source data stays in place. Hash commitments do not grant inspection confirmation.':'기준자료와 고객명 조회 자료가 일치합니다. 현재 검수 기록을 이 파일로 바꿔 복원할까요? 현재 기준자료는 유지되며 참고 해시는 검수 확정 권한이 없습니다.'))return;
   next=WorkDelta.finalizeRestore(prepared);
  }else{
   next=Engine.validateSession(parsed);if(next.workSheets!==undefined)WorkDelta.validateWorkSheets(next);if(dirty&&!uiConfirm('현재 작업을 불러온 작업파일로 바꿀까요? 저장하지 않은 변경은 사라집니다.'))return;
  }
  PhoneOrderUI.clear();state=normalizedActiveWork({...next,pending:next.pending||[],store:next.store||'',sources:next.sources||{},audit:next.audit||[]});lastBarcode='';dirty=false;draw();if(state.data.raw.length)$('dataPanel').open=false;setUI('saved','작업파일 불러옴',false,false);notice('작업파일을 불러왔습니다.');
 }catch(err){notice(err.message,'error');}finally{e.target.value='';}
 if(state!==before){
  browserRecovery?.schedule();
  openRestoredWork();
 }
};


function showImportProgress(){showImportNotice(language==='en'?'Reading reference data…':'기준 자료 읽는 중…');}
function applyCombinedWorkbook(parsed,source){
 const next={},kept=[];for(const kind of ['raw','sku','loc']){if(parsed[kind]?.length)next[kind]=parsed[kind];else kept.push(dataDefinitions[kind].title+(parsed[kind]?' · 빈 시트':' · 시트 없음'));}
 if(!Object.keys(next).length){notice('실제 데이터 행이 없습니다. 기존 기준 데이터와 검수 기록은 유지했습니다. '+kept.join(' / ')+(parsed.workbookSummary?.ignored.length?' · 제외 시트 '+parsed.workbookSummary.ignored.length+'개':''),'warning');return false;}
 const ok=replaceData(next,source);if(ok===false)return false;
 notice('통합 파일 적용 · '+Object.entries(next).map(([k,v])=>dataDefinitions[k].title+' '+v.length.toLocaleString()+'행').join(' / ')+(kept.length?' · 기존 데이터 유지: '+kept.join(' / '):'')+(parsed.workbookSummary?.ignored.length?' · 제외 시트 '+parsed.workbookSummary.ignored.length+'개':'')+' · 검수 기록 유지');return true;
}
const printing=attachPrinting({
 $,document,window,esc,getState:()=>state,rawRows,isB2C,isEnglish:()=>language==='en',
 checkedCustomerNames:MappingCore.checkedCustomerNames,sortProductRows,currentOrderComparison,inspectionCompletion,
 latestSheetEvent,sheetEvents,activeWorkAudit,legacyScanOutcomes,cartonWorkspace:()=>cartonWorkspace,notice,date,reconcileView,
 getPapers:MappingUI.labelPapers,receiptDisplay,
});
const inspectionInput = createInspectionInput(document, window);
const { drawOverviewTracking, trackingMatches, trackingOrders, trackingNotFound } = createReturnTracking({
 $,document,getState:()=>state,getIndex:Engine.getIndex,workReceiptGate,isEnglish:()=>language==='en',isB2C,noticeStrips,
});
let exampleWorkbook;
const { pickingLocationData, outboundLocation, pickingLocationLine, drawPickingLocation } = createPickingLocationView({
 $,document,getState:()=>state,getLocationRules:raw=>exampleWorkbook?.getLocationRules(raw)??MappingUI.locationRules(),
 getIndex:Engine.getIndex,masterInfo:Engine.masterInfo,isEnglish:()=>language==='en',tr,esc,
});
const cartonWorkspace=attachCartonWorkspace({draftRepository:createOutboundDraftRepository(),completions:createInspectionCompletionStore(),referenceIdentity:createCartonReferenceIdentity(),workspaceId:defaultInspectionWorkspace,clearScanner:inspectionInput.clearCartons,readWorkbook:readSpreadsheet,engine:Engine,isEnglish:()=>language==='en',openLabels:printing.openLabels,
 openReport:printing.openReport,openDispatch:printing.openDispatch,onCompleted:(scope,record)=>{if(organization.complete(()=>({workflow:scope.workflow,at:record.completedAt,outcome:record.outcome,scanCount:record.events.length}),record.revision))return;const makeLog=()=>cartonDriveLog(scope,record);driveExport.queueCompletion(makeLog);oneDriveExport.queueCompletion(makeLog);},
 dispatchProfile:MappingUI.dispatchProfile,cartonProfile:MappingUI.cartonProfile,saveCartonMapping:MappingUI.saveCartonMapping,
 showHome:()=>beamShowHome(),notice:showImportNotice,
 renderActivity:entries=>activityMarkup(entries,true),quantityLabel:lastScannedCountLabel,audio:scanAudio.play,unlockAudio:scanAudio.unlock,
 locationFor:outboundLocation,getProductCatalog:()=>state.data.sku, syncLocation:syncAvailabilitySetting,progressIcon:()=>beamIcon('warning')});
inspectionInput.bindCartons(cartonWorkspace.input);
const navigation = createNavigation(document, cartonWorkspace);
attachMobileCamera({field:$('barcode'),l:beamL,unlockAudio:scanAudio.unlock,scope:()=>navigation.isInspection()&&!dataImportBusy&&$('fileMenuPanel').hidden&&state.receipt?JSON.stringify([state.currentBatch,state.receipt]):null,submit:barcode=>returnsScan.register({barcode,kind:'code',qty:1,inputSource:'unified'})});

exampleWorkbook=attachExampleWorkbook({
 $,getState:()=>state,isDirty:()=>dirty,isImportBusy:()=>dataImportBusy,isEnglish:()=>language==='en',
 uiConfirm,beamL,download,MappingUI,MappingCore,Engine,readWorkbook,readSpreadsheet,prepareReferencePhones,
 normalizedActiveWork,prepareCartonReferences,cartonWorkspace,
 commit(next,phones){
  PhoneOrderUI.clear();state=next;lastBarcode='';PhoneOrderUI.commitPrepared(phones);
  changed();draw();$('dataPanel').open=false;notice('');beam.mode='b2b';beamNewSearch(true);
 },
});

const peeks=createReturnsPeeks({
 $,document,window,esc,tr,isEnglish:()=>language==='en',getState:()=>state,rawRows,
 asnStoreKey:id=>asnStoreKey(id),selectedWorkStoreKey:()=>selectedWorkStoreKey(),reconcileView,
 receiptDisplay:id=>receiptDisplay(id),activityCellState:(...args)=>activityCellState(...args),beamIcon,
 updateMobileQuantities:()=>updateMobileQuantities(),
});
function closeOrderInfo(restore){peeks.closeOrderInfo(restore);}
function endQuestPeek(){peeks.endQuestPeek();}
function drawSkuQuest(rows){peeks.drawSkuQuest(rows);}
const updateMobileQuantities = attachMobileQuantities({
 element: $,
 hasReceipt: () => Boolean(state.receipt),
 getRows: peeks.rows,
 closeOverlays: () => { closeOrderInfo(); endQuestPeek(); },
 virtualList: peeks.virtualList,
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});draw();

let theme='light';try{const pref=localStorage.getItem('returns-app-theme');theme=pref==='dark'||pref==='light'?pref:(window.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light');}catch{}
function applyTheme(value){theme=value;document.documentElement?.setAttribute('data-theme',theme);$('theme').ariaPressed=String(theme==='dark');$('theme').setAttribute?.('aria-label',tr(theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환'));$('theme').setAttribute?.('title',tr(theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환'));try{localStorage.setItem('returns-app-theme',theme);}catch{}}
$('theme').onclick=()=>applyTheme(theme==='dark'?'light':'dark');applyTheme(theme);

function switchLanguage(nextLanguage){const asnDraft=$('receipt').value;closeStoreList();language=nextLanguage==='en'?'en':'ko';try{localStorage.setItem('returns-app-language',language);}catch{}localizeStatic();refreshUI();draw();if(asnDraft!==receiptDisplay(state.receipt)){$('receipt').value=asnDraft;renderReceiptList();}applyTheme(theme);updateLanguageToggle();labelReceiptToggle();MappingUI.refresh();browserRecovery?.refresh();cartonWorkspace.refresh();}$('language').onclick=()=>switchLanguage(language==='ko'?'en':'ko');$('language').onchange=()=>switchLanguage($('language').value);function updateLanguageToggle(){$('beamLanguageLabel').textContent=language==='ko'?'언어 · 한국어 / English':'Language · English / 한국어';const label=language==='ko'?'현재 한국어 · 영어로 변경':'Currently English · Switch to Korean';$('language').setAttribute('aria-label',label);$('language').setAttribute('title',label);$('language').value=language;}localizeStatic();draw();updateLanguageToggle();

function openDifferenceConfirm(){
 const content=$('confirmDifferenceDialog'),result=inspectionReportState();
 if(result.blocked||result.mode!=='report')return false;
 content.dataset.scope=JSON.stringify([state.currentBatch,state.receipt,confirmationSignature(state.receipt)]);
 $('confirmDifferenceTitle').textContent=language==='en'?'The quantities or SKUs differ from the order. Finish the inspection after reviewing the differences?':'수량 또는 SKU 차이를 확인하고 검수를 완료할까요?';
 $('confirmDifferenceAccept').textContent=language==='en'?'Finish inspection':'검수 완료';
 openUtilityDialog('confirmDifferenceDialog','confirmInspection','confirmDifferenceClose');return true;
}
$('confirmDifferenceAccept').onclick=()=>{
 const dialog=$('confirmDifferenceDialog');
 if(!confirmationFingerprintGuard())return;
 if(dialog.dataset.scope!==JSON.stringify([state.currentBatch,state.receipt,confirmationSignature(state.receipt)])){dialog.close();notice(language==='en'?'The inspection changed. Review it before finishing.':'검수 내용이 바뀌었어요. 다시 확인해 주세요.','warning');return;}
 dialog.close();completeLocalInspection('difference');
};
function fingerprintReadinessMessage(status){return language==='en'?(status==='error'?'Reference verification is unavailable. Inspection completion remains unavailable; inspection records are retained.':'Preparing reference verification. Inspection records are retained.'):(status==='error'?'기준 데이터 확인을 준비하지 못했습니다. 검수 기록은 유지됩니다. 지금은 검수를 완료할 수 없습니다.':'기준 데이터 확인을 준비하고 있습니다. 검수 기록은 유지합니다.');}
function confirmationFingerprintGuard(){const reference=referenceFingerprintState();if(reference.status==='ready')return true;notice(fingerprintReadinessMessage(reference.status),'warning');return false;}

function refreshReportDialog(){
 $('confirmationPanel').classList.remove('hidden');
 const result=inspectionReportState();
 $('confirmationText').value=result.message;
 $('confirmationText').setAttribute('aria-invalid',String(result.blocked));
 $('copyConfirmation').disabled=result.blocked;
 $('reportNotice').textContent=result.blocked?result.message:tr('내용을 확인한 뒤 복사해 주세요.');
 return result;
}
$('confirmInspection').onclick=()=>{
 const result=completionState();if(result.blocked){notice(result.message,'warning');return;}if(!confirmationFingerprintGuard())return;
 if(result.mode==='matched')confirmMatchedInspection();else openDifferenceConfirm();
};
$('orderMixReview').onclick=()=>{const first=allocationReviewEntries().find(e=>(e.receipt||e.holdOrigin)===state.receipt);if(first&&!state.receiptLocked)openAllocation(first.id,$('orderMixReview'));};
$('copyConfirmation').onclick=async()=>{const result=refreshReportDialog();if(result.blocked){$('copyConfirmation').disabled=true;return;}try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(result.message);notice('안내문을 복사했습니다.');}catch{$('confirmationText').focus();$('confirmationText').select?.();notice('안내문을 선택했습니다. Ctrl+C 또는 복사 메뉴를 사용하세요.');}};

let skipWorkbookDataDialogFocusRestore=false;
function openUtilityDialog(id,launcher,focusId){const d=$(id);d.returnFocus=launcher;if(typeof d.showModal==='function')d.showModal();else{notice('이 브라우저는 대화상자를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어 주세요.','error');return;}if(id==='dataDialog')MappingUI.refresh();$(focusId).focus();}
for(const [id,launcher,close,focusId]of [['dataDialog','dataLauncher','dataClose','openWorkbook'],['helpDialog','helpLauncher','helpClose','helpClose'],['activityDialog','activityExpand','activityClose','activityClose'],['reportDialog',null,'reportClose','confirmationText'],['confirmDifferenceDialog',null,'confirmDifferenceClose','confirmDifferenceClose'],['allocationDialog',null,'allocationClose','allocationClose'],['newWorkDialog',null,'newWorkClose','newWorkClose'],['clearCompletionsDialog','clearCompletionsLauncher','clearCompletionsCancel','clearCompletionsCancel']]){const d=$(id);if(launcher)$(launcher).onclick=()=>openUtilityDialog(id,launcher,focusId);$(close).onclick=()=>d.close();d.onclose=()=>{
 if(id==='dataDialog'&&skipWorkbookDataDialogFocusRestore){skipWorkbookDataDialogFocusRestore=false;return;}
 if(id==='dataDialog'&&dataImportBusy)return;
 const target=$(d.returnFocus||launcher);if(target&&!target.hidden&&!target.disabled)target.focus();else if(id==='confirmDifferenceDialog')focusBeamInput('barcode','receiptBarcode');};d.oncancel=e=>{e.preventDefault();d.close();};d.onkeydown=e=>{if(e.key!=='Tab')return;const nodes=Array.from(d.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,a[href],[tabindex="0"]')).filter(n=>n.getClientRects().length);if(!nodes.length){e.preventDefault();return;}const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};}

function updateConfirmButton(){
 const result=completionState(),button=$('confirmInspection'),report=$('directReport'),mix=$('orderMixReview'),record=inspectionCompletion();
 $('currentAsnActions').hidden=!state.receipt;
 $('activeAsnMark').innerHTML=record?completionMark(state.receipt):'';
 const isReport=inspectionReportState(true).mode==='report',reference=referenceFingerprintState();
 report.hidden=!isReport;
 report.textContent=language==='en'?'Report message':'보고용 메시지';
 button.hidden=!!record;button.disabled=result.blocked||reference.status!=='ready';
 button.textContent=language==='en'?'Finish inspection':'검수 완료';button.setAttribute('data-mode',result.mode);
 const hint=result.blocked?result.message:reference.status!=='ready'?fingerprintReadinessMessage(reference.status):result.mode==='report'?(language==='en'?'Complete inspection with discrepancies retained':'차이 기록을 남기고 검수 완료'):(language==='en'?'Finish matched inspection':'수량 일치 검수 완료');
 $('confirmHint').textContent=hint;button.title=hint;
 if(result.mode==='report'){button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','confirmDifferenceDialog');}else{button.removeAttribute('aria-haspopup');button.removeAttribute('aria-controls');}
 mix.hidden=!allocationReviewEntries().some(e=>(e.receipt||e.holdOrigin)===state.receipt);
 mix.disabled=!!state.receiptLocked;mix.textContent=language==='en'?'Assign':'배정 검토';
 if($('reportDialog').open)refreshReportDialog();
}

var discrepancyMode='',discrepancyPinned=false,discrepancyTimer=null,suppressPreviewFocus=false;
function closeDiscrepancyPreview(returnFocus=false){const target=discrepancyMode+'Details';if(discrepancyTimer)clearTimeout(discrepancyTimer);discrepancyMode='';discrepancyPinned=false;$('discrepancyPopover').classList.toggle('hidden',true);for(const id of ['missingDetails','excessDetails','outsideDetails'])$(id).setAttribute('aria-expanded','false');if(returnFocus){suppressPreviewFocus=true;$(target).focus();suppressPreviewFocus=false;}}
function showDiscrepancyPreview(mode,pin=false){$('discrepancyPopover').setAttribute('data-mode',mode);if(discrepancyTimer)clearTimeout(discrepancyTimer);discrepancyMode=mode;discrepancyPinned=pin;const button=$(mode+'Details'),rows=mode==='outside'?wmsUnverifiedEntries().map(x=>({name:x.name,brand:x.brand,sku:x.sku,barcode:x.barcode,actual:x.qty,expected:0,status:x.held?'보류':(language==='en'?'Unverified barcode':'미확인 바코드')})):reconcileView(state.data,state.receipt,state.scans).filter(r=>mode==='missing'?r.missing>0:mode==='outside'?r.unregistered&&r.actual>0:!r.unregistered&&r.excess>0);$('discrepancyTitle').textContent=mode==='outside'?(language==='en'?'Unverified barcode':'미확인 바코드'):tr(mode==='missing'?'부족 상품':'초과 상품');$('discrepancyProducts').innerHTML=rows.length?rows.map(r=>'<div class="discrepancy-product"><span>'+productIdentityMarkup(uiData(r.name),r.conflict?null:r.brand)+'</span><b>'+(r.actual-r.expected>0?'+':'')+(r.actual-r.expected)+'</b><small>'+esc([r.sku?'SKU '+r.sku:'',r.barcode?'Barcode '+r.barcode:'',(r.status==='예정 외'?(language==='en'?'Not on this ASN':'현재 ASN에 없음'):tr(r.status))].filter(Boolean).join(' · '))+'</small></div>').join(''):'<div class="discrepancy-empty">'+esc(tr('해당 상품이 없습니다.'))+'</div>';for(const id of ['missingDetails','excessDetails','outsideDetails'])$(id).setAttribute('aria-expanded',String(id===button.id));const panel=$('discrepancyPopover');panel.classList.toggle('hidden',false);const rect=button.getBoundingClientRect?.()||{left:12,bottom:80,top:40},vw=window.innerWidth||800,vh=window.innerHeight||600,width=Math.min(400,vw-24),height=Math.min(panel.offsetHeight||220,340,vh-24);panel.style.left=Math.max(12,Math.min(rect.left,vw-width-12))+'px';panel.style.top=Math.max(12,rect.bottom+8+height<=vh?rect.bottom+8:rect.top-height-8)+'px';}
function scheduleDiscrepancyClose(){if(discrepancyPinned)return;if(discrepancyTimer)clearTimeout(discrepancyTimer);discrepancyTimer=setTimeout(()=>closeDiscrepancyPreview(),180);}
for(const mode of ['missing','excess','outside']){const b=$(mode+'Details');b.onmouseenter=()=>{if(!discrepancyPinned)showDiscrepancyPreview(mode);};b.onmouseleave=scheduleDiscrepancyClose;b.onfocus=()=>{if(!suppressPreviewFocus)showDiscrepancyPreview(mode);};b.onclick=()=>{if(discrepancyMode===mode&&discrepancyPinned)closeDiscrepancyPreview();else showDiscrepancyPreview(mode,true);};b.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeDiscrepancyPreview();}};b.onblur=e=>{if(!e.relatedTarget?.closest?.('#discrepancyPopover'))scheduleDiscrepancyClose();};}
$('discrepancyPopover').onmouseenter=()=>{if(discrepancyTimer)clearTimeout(discrepancyTimer);};$('discrepancyPopover').onmouseleave=scheduleDiscrepancyClose;$('discrepancyPopover').onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeDiscrepancyPreview(true);}};$('discrepancyClose').onclick=()=>closeDiscrepancyPreview(true);window.addEventListener('resize',()=>closeDiscrepancyPreview());

var activityMinimized=false;
// A sheet is a projection over shared persisted events, never a copy of them.

function activityCellState(e,ledger=false){return classifyActivity(e,ledger,language,tr);}

function syncAvailabilitySetting(){const on=cartonWorkspace.locationMode()??(state.availabilityEnabled===true);$('availabilityToggle').setAttribute('aria-checked',String(on));$('availabilityState').textContent=on?'ON':'OFF';}
// Display-only picking projection; reference rows and all original Loc values remain intact.
function drawLastScanned(rows){
 return renderLastScanned(rows,{element:$,getState:()=>state,getLanguage:()=>language,scanActivityRows,
  selectedWorkStoreKey,asnStoreKey,masterInfo:Engine.masterInfo,candidateReceipts,modeAllowsReceipt,
  drawPickingLocation,activityCellState});
}


peeks.bindQuest();

function activityMarkup(events,compact=false){
 return renderActivityMarkup(events,compact,{language,historyPage,state,tr,esc,beamIcon,productIdentityMarkup});
}

function syncActivityVisibility(){
 const collapsed=!!activityMinimized,button=$('activityMinimize');
 $('scanActivityViewport').hidden=collapsed;$('recentActivityBar').hidden=collapsed;
 button.innerHTML=beamIcon(collapsed?'add':'minus');
 button.setAttribute('aria-expanded',String(!collapsed));
 const label=language==='en'?(collapsed?'Restore recent entries':'Minimize recent entries'):(collapsed?'최근 입력 복원':'최근 입력 최소화');
 button.setAttribute('aria-label',label);button.setAttribute('title',label);
}
function drawScanActivity(rows){
 syncActivityVisibility();
 $('scanActivity').innerHTML=activityMarkup(scanActivityRows(rows),true);
 $('scanActivityTitle').textContent=language==='en'?'Recent 5':'최근 입력 5건';$('recentActivityRef').textContent=state.receipt?'· '+(receiptDisplay(state.receipt)||state.receipt):'';const pending=sheetEvents(false,'pending'),units=pending.reduce((n,e)=>n+Engine.units(e),0);$('unassignedActivity').hidden=!units;$('unassignedActivity').textContent=(language==='en'?'Store unassigned ':'매장 미배정 ')+units+' EA';const unknownStore=pending.some(e=>!e.holdForStore&&!e.workStoreKey);if(unknownStore)$('unassignedActivity').textContent+=(language==='en'?' · Store unknown included':' · 매장 미지정 포함');
 const action=tr('입력 기록 펼치기');$('activityExpand').setAttribute('aria-label',action);$('activityExpand').setAttribute('title',action);
 if($('activityDialog').open)drawActivityHistory(rows);
}
function drawActivityHistory(rows){const scope=$('historyScope').value,total=sheetEvents(true,scope).length;const en=language==='en';$('activityDialogTitle').textContent=scope==='all'?(en?'This work sheet':'이 작업 전체'):scope==='pending'?(en?'Store unassigned entries':'매장 미배정 입력'):(en?'Order entries · ':'오더 입력 · ')+(receiptDisplay(state.receipt)||state.receipt||'—');if(scope==='pending'&&sheetEvents(true,'pending').some(e=>!e.holdForStore&&!e.workStoreKey))$('activityDialogTitle').textContent+=(en?' · Unknown store included':' · 매장 미지정 포함');$('historyScope').options[0].textContent=en?'Selected order':'선택 오더';$('historyScope').options[1].textContent=en?'Store unassigned':'매장 미배정';$('historyScope').options[2].textContent=en?'This work sheet':'이 작업 전체';$('historyScope').previousElementSibling.textContent=en?'History scope':'기록 범위';$('historyPendingUndo').hidden=scope!=='pending';$('historyPendingUndo').disabled=!latestSheetEvent('pending');$('historyPendingUndo').textContent=en?'Undo latest unassigned store input':'매장 미배정 최근 입력 취소';historyPage=Math.min(historyPage,Math.max(0,Math.ceil(total/200)-1));$('historyPager').hidden=total<=200;$('historyPrev').disabled=historyPage===0;$('historyNext').disabled=(historyPage+1)*200>=total;$('historyPageLabel').textContent=(total?(historyPage*200+1)+'–'+Math.min(total,(historyPage+1)*200):'0')+' / '+total;const viewport=$('activityHistoryViewport'),top=viewport.scrollTop||0,follow=(viewport.scrollHeight||0)-(viewport.clientHeight||0)-top<48;$('activityHistory').innerHTML=activityMarkup(scanActivityRows(rows,true));viewport.scrollTop=follow?(viewport.scrollHeight||0):top;}
$('historyScope').onchange=()=>{historyPage=0;drawActivityHistory(reconcileView(state.data,state.receipt,state.scans));};
$('historyPendingUndo').onclick=()=>undoSheetEvent('pending');
$('unassignedActivity').onclick=()=>{$('historyScope').value='pending';historyPage=0;openUtilityDialog('activityDialog','unassignedActivity','activityClose');drawActivityHistory(reconcileView(state.data,state.receipt,state.scans));};
$('activityMinimize').onclick=()=>{activityMinimized=!activityMinimized;syncActivityVisibility();};
$('activityExpand').onclick=()=>{$('historyScope').value='all';historyPage=0;openUtilityDialog('activityDialog','activityExpand','activityClose');if(!$('activityDialog').open)return;$('activityExpand').setAttribute('aria-expanded','true');drawActivityHistory(reconcileView(state.data,state.receipt,state.scans));};
$('activityDialog').onclose=()=>{$('activityExpand').setAttribute('aria-expanded','false');$('activityExpand').focus();};


const settingsMenu=attachSettingsMenu({$,document,window});
function closeFileMenu(returnFocus){settingsMenu.close(returnFocus);}

document.querySelector('.order-workspace-top').addEventListener('scroll',()=>closeReceiptList());window.addEventListener('resize',()=>closeReceiptList());
$('receiptToggle').onpointerdown=e=>e.preventDefault();
function labelReceiptToggle(){const b=$('receiptToggle');const label=beamL('ASN 목록','ASN list');b.title=label;b.setAttribute('aria-label',label);}
function openReceiptPicker(){
 if(state.receiptLocked)return;
 const field=$('receipt');field.hidden=false;
 field.value=receiptDisplay(state.receipt);field.setAttribute('aria-invalid','false');
 field.focus({preventScroll:true});field.select();
 if(field.getAttribute('aria-expanded')!=='true'){resetReceiptIndex();renderReceiptList();}
}
$('receiptToggle').onclick=()=>{
 if($('receipt').getAttribute('aria-expanded')==='true'){$('receiptToggle').focus({preventScroll:true});closeReceiptList();}
 else openReceiptPicker();
};
$('receiptToggle').onkeydown=e=>{
 if(e.key==='ArrowDown'){e.preventDefault();if(state.receiptLocked)return;openReceiptPicker();$('receipt').onkeydown(e);}
 else if(e.key==='Escape'){e.preventDefault();closeReceiptList();}
};

$('overviewDetailsToggle').onclick=()=>{const expanded=$('overviewExtra').classList.toggle('is-expanded');$('overviewDetailsToggle').setAttribute('aria-expanded',String(expanded));if(expanded)positionReturnMixHint();};
if(typeof ResizeObserver==='function'){
 const repositionMixHint=new ResizeObserver(positionReturnMixHint);
 repositionMixHint.observe($('returnExceptionStack'));repositionMixHint.observe($('excessDetails'));
}
$('availabilityToggle').onclick=()=>{if(cartonWorkspace.toggleLocation())return;state.availabilityEnabled=state.availabilityEnabled!==true;changed();draw();};

function receiptBarcodeValue(id=state.receipt){return typeof id==='string'&&/^[\x20-\x7e]{1,80}$/.test(id)&&rawRows(id).length>0?id:'';}

function showReceiptBarcode(){
 const id=state.receipt;if(!receiptBarcodeValue(id))return;
 $('receiptBarcodeTicket').innerHTML=beamTicketFace(id,isB2C()?'b2c':'b2b');
 PhoneOrderUI.launchAt('returnOriginalBarcode',id);
 $('receiptBarcodeDialog').showModal();
}
$('receiptBarcode').onclick=showReceiptBarcode;$('receiptBarcodeClose').onclick=()=>$('receiptBarcodeDialog').close();
$('receiptBarcodeDialog').addEventListener('close',()=>{
 if(!$('receiptBarcodeDialog').open)$('receiptBarcodeTicket').replaceChildren();
 if(navigation.isInspection()&&!$('receiptBarcode').disabled)$('receiptBarcode').focus({preventScroll:true});
});



peeks.bindOrder();

$('results').append($('resultPager'));
$('resultPrev').onclick=()=>{inspectionView.previousPage();draw();$('results').querySelector('.tablewrap').scrollTop=0;};
$('resultNext').onclick=()=>{inspectionView.nextPage();draw();$('results').querySelector('.tablewrap').scrollTop=0;};
$('historyPrev').onclick=()=>{historyPage=Math.max(0,historyPage-1);drawActivityHistory(reconcileView(state.data,state.receipt,state.scans));$('activityHistoryViewport').scrollTop=0;};
$('historyNext').onclick=()=>{historyPage++;drawActivityHistory(reconcileView(state.data,state.receipt,state.scans));$('activityHistoryViewport').scrollTop=0;};

$('orderTabs').onclick=e=>{const tab=e.target.closest?.('[data-order-tab]');if(tab&&!tab.disabled&&tab.dataset.orderTab!==state.receipt)switchOrderTab(tab.dataset.orderTab);};
$('orderTabs').onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const list=[...$('orderTabs').querySelectorAll('[data-order-tab]:not(:disabled)')],at=list.indexOf(e.target);if(at<0)return;e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?list.length-1:(at+(e.key==='ArrowRight'?1:-1)+list.length)%list.length;list[n].focus();};
const referenceImport=attachReferenceImport({
 $,document,isEnglish:()=>language==='en',getState:()=>state,isBusy:()=>dataImportBusy,setBusy:value=>{dataImportBusy=value;},
 closeSettings(){
  const settings=$('dataDialog');
  if(settings.open){skipWorkbookDataDialogFocusRestore=true;settings.close();}
 },
 Engine,MappingUI,MappingCore,PhoneOrderCore,PhoneOrderUI,readWorkbook,readSpreadsheet,prepareCartonReferences,cartonWorkspace,
 noticeStrips,notice,showImportNotice,tr,closeReceiptList,closeStoreList,changed,draw,replaceData,updateDataRows,updateDataApply,
 finishDataImport,dataImportError,beamResetSelection:()=>beamResetSelection(),beamView:(...args)=>beamView(...args),beamRender:()=>beamRender(),openUtilityDialog,navigation,focusBeamInput,dataDefinitions,showImportProgress,
});
function applyLiveChannelProfile(...args){return referenceImport.applyLiveChannelProfile(...args);}
function prepareReferencePhones(parsed){return referenceImport.prepareReferencePhones(parsed);}
function runCombinedWorkbook(...args){return referenceImport.runCombinedWorkbook(...args);}
MappingUI.init((message,tone,announce=false)=>showImportNotice(message,tone,announce));
PhoneOrderUI.init({getContext:()=>({data:state.data.raw,raw:state.data.raw,catalog:state.data.sku,batch:state.currentBatch,b2c:isB2C(),receipt:state.receipt,store:JSON.stringify([state.store||'',state.storeSelection||null])}),getRows:rawRows,isEnglish:()=>language==='en',parseDelimited:Engine.parseDelimited,readWorkbook});
{const button=$('phoneLookupLauncher'),dialog=$('phoneLookupSettings'),open=button.onclick;button.onclick=()=>{closeFileMenu(true);open();};dialog.addEventListener('close',()=>$('fileMenuButton').focus());}


$('newWorkTab').onclick=()=>{if(switchWorkTab('',true))notice(language==='en'?'New work sheet opened.':'새 작업 시트를 열었어요.');};
$('workTabs').onclick=e=>{const b=e.target.closest?.('[data-work-tab]');if(b)switchWorkTab(b.dataset.workTab);};
syncSearchMode();

/* Separate search state: nothing viewed or typed here is an inspection event. */
const beam={mode:isB2C()?'b2c':'b2b',query:'',sku:'',picked:'',candidate:'',phase:'search',party:'',nodes:new Map(),motion:null,index:null,lookup:null,composing:false,skuComposing:false};
const returnIntake=attachReturnIntake({store:createIntakeStore({workspaceId:defaultInspectionWorkspace}),document,isEnglish:()=>language==='en',scope:()=>({raw:state.data.raw,catalog:state.data.sku,profile:MappingUI.cartonProfile().id}),findWaybills:value=>trackingMatches(value,()=>true,true),lookupRows:rawRows,focus:focusBeamInput,refreshLookup:()=>beamRender(),allowed:id=>uiIndex().modeSets.b2c.has(id),isVisible:()=>!$('beamSearch').hidden});
const {beamRender, beamResetSelection, beamAdvance, beamTicketFace}=attachReturnsSearch({
 $, document, window, performance, beam, beamL, getState:()=>state, getLanguage:()=>language, isImportBusy:()=>dataImportBusy,
 asnStoreKey, beamEnter, beamInitialKey, beamPhoneUI, customerLookupKey,
 encodeReceiptCode128, Engine, esc, focusBeamInput, folderShellMarkup,
 looksLikeTracking, mergeProductBrands, navigation, openUtilityDialog,
 PhoneOrderUI, placeFolderOnRibbon, productIdentityMarkup, rawRows,
 receiptBarcodeValue, receiptDisplay, returnIntake, summarizeExpectedInventoryStatus,
 trackingMatches, uiIndex,
});
function beamView(search,animate=false){return returnsView(search,animate);}
const returnsView=createReturnsView({$, navigation, returnIntake, beamRender, beamDrawJobs, window, matchMedia, focusBeamInput});

const {beamKnownJobs,beamKnownAsns,beamNewSearch,beamInspectionEscape,enterInspection}=createReturnsNavigation({
 $, document, navigation, beam, beamL, beamResetSelection, beamView, getState:()=>state,
 isImportBusy:()=>dataImportBusy, rawRows, uiIndex, returnProgressMarkers, closeFileMenu, endQuestPeek,
 closeOrderInfo, closeDiscrepancyPreview, closeReceiptList, closeStoreList, workHasEntries,
 switchWorkTab, switchOrderTab, setSearchMode, assignReceipt, notice, focusBeamInput,
});
function beamEnter(){return enterInspection();}
const beamHome=attachHome({$, document, window, performance, matchMedia, ResizeObserver:globalThis.ResizeObserver, navigation,
 onBack:()=>beamNewSearch(), onReturns:()=>beamView(true)});
function beamShowHome(focus=true){return beamHome.showHome(focus);}

document.addEventListener('keydown',beamInspectionEscape,true);
inspectionInput.bindReturns({
 canScan:()=>navigation.isInspection()&&!dataImportBusy&&!!state.receipt&&!$('barcode').disabled&&!$('barcode').value&&$('fileMenuPanel').hidden,
 scan:value=>{
  const field=$('barcode');field.value=value;field.focus({preventScroll:true});
  $('scanform').requestSubmit();
 },
});
$('scanSound').checked=scanAudio.enabled();
$('scanSound').onchange=()=>scanAudio.setEnabled($('scanSound').checked);
$('beamConnect').onclick=()=>$('dataLauncher').click();
$('beamStart').onclick=beamAdvance;
const workSidebar=attachWorkSidebar({
 $,document,window,getStorage:()=>localStorage,getState:()=>state,isImportBusy:()=>dataImportBusy,isDirty:()=>dirty,
 beamKnownJobs,beamKnownAsns,workLabel,navigation,receiptDisplay,beamIcon,beamL,closeFileMenu,closeOrderInfo,
 beamNewSearch,beamView,switchWorkTab,switchOrderTab,notice,focusBeamInput,
});
function beamDrawJobs(){workSidebar.drawJobs();}
function beamSaveState(){workSidebar.updateSave();}
workbenchReady=true;
labelReceiptToggle();
beamRender();beamShowHome(false);beamSaveState();

function openRestoredWork(){
 beam.mode=isB2C()?'b2c':'b2b';
 if(state.receipt){beamView(false);focusBeamInput('barcode');}
 else beamNewSearch(true);
}

function finishBrowserRecovery(next,clearLookup=true){
 if(clearLookup)PhoneOrderUI.clear();state=normalizedActiveWork({...next,pending:next.pending||[],store:next.store||'',sources:next.sources||{},audit:next.audit||[]});
 lastBarcode='';dirty=false;draw();setUI('saved','작업 복구 완료',false,false);openRestoredWork();
}
browserRecovery=attachReturnsRecovery({
 $,document,window,beamL,isEnglish:()=>language==='en',getState:()=>state,noticeStrips,store:createIndexedRecoveryStore(),
 workspaceId:defaultInspectionWorkspace,WorkDelta,validateSession:Engine.validateSession,index:data=>Engine.getIndex(data).rawByReceipt,finishBrowserRecovery,
 uiConfirm,makeId,openUtilityDialog,
});

const driveExport=attachDriveExport({$, getState:()=>state, beamL, closeFileMenu, prepareSave:WorkDelta.prepareSave, importReference:referenceImport.importReferenceFiles});
const oneDriveExport=attachOneDriveExport({$, getState:()=>state, beamL, closeFileMenu, prepareSave:WorkDelta.prepareSave});

const organization=attachOrganization({$,document,window,l:beamL,closeFileMenu,notice,canSwitch:()=>document.body.dataset.beamView==='home'});
