import {attachInspectionTable} from './components/inspection-console/inspection-table.js';
import {inspectionTableProjection} from './components/inspection-console/inspection-table-model.js';
import {mappedRecoveryLabels,attachRecoveredHeaderLabels} from './domain/source-projection.js';
import {returnScanHistory} from './export/scan-history-xlsx.js';
import { attachInspectionSignalPlacement, clearInspectionUndo, paintInspectionCount } from './components/inspection-console/status-summary.js';
import { bindProductCodeCopy } from './components/product-identity/copy.js';
import { isInnerBoxCommand } from './domain/scanner-input.js';
import { attachMobileCamera } from './platform/camera-scan.js';
import { checkedWorkJSONSize as checkWorkJSONSize } from './features/returns/work-size.js';
import { createActivityProjection } from './features/returns/activity-projection.js';
import { createReturnsNavigation } from './features/returns/navigation-controller.js';
import { createReturnsPeeks } from './features/returns/peeks.js';
import { attachReturnsSelection } from './features/returns/selection.js';
import { attachExampleWorkbook } from './app/example-workbook.js';
import { attachWorkList } from './app/work-list.js';
import { attachReferencePanel, createReferenceDataApplier, dataDefinitions } from './app/reference-panel.js';
import { createInspectionView } from './features/returns/inspection-view.js';
import { attachReturnsRecovery, listUnfinishedReturns } from './app/browser-recovery.js';
import { attachUnfinishedWork } from './app/unfinished-work.js';
import { hasRecoveryRecords } from './features/returns/recovery.js';
import { attachPrinting } from './app/printing.js';
import { attachSettingsMenu } from './app/chrome.js';
import { attachReturnsAllocation } from './features/returns/allocation.js';
import { activityCellState as classifyActivity } from './features/returns/activity-view.js';
import { attachReturnsActivityPanel } from './features/returns/activity-panel.js';
import {bindReturnCompletionDialog,paintReturnCompletion,paintReturnReasonCodes} from './features/returns/completion-view.js';
import { attachReturnReinspection } from './features/returns/reinspection-controller.js';
import { localReturnsRecoveryKey } from './features/returns/recovery.js';
import {attachDiscrepancyReview} from './features/returns/discrepancy-review.js';
import { attachReturnsDiscrepancy } from './features/returns/discrepancy-view.js';
import { parseDelimited, identifierValue, quantityValue, excelDateValue, orderDateText } from './import/cell-values.js';
import { createReferenceRowAdapter, headerKey, headerIndex } from './import/return-reference-rows.js';
import { suggestExpectedProducts } from './features/returns/reference-suggestions.js';
import { validateReturnsWorkSession } from './features/returns/work-session-codec.js';
import { createReturnsCompletion } from './features/returns/completion.js';
import { attachReferenceImport } from './app/reference-import.js';
import { createWorkSession, workFields, savedReturnConfirmation } from './features/returns/work-session.js';
import { createPickingLocationView, locationTypeKey } from './features/returns/picking-location.js';
import { lastScannedCountLabel, drawLastScanned as renderLastScanned } from './features/returns/last-scan.js';
import { createReturnTracking } from './features/returns/tracking.js';
import { attachReturnsSearch } from './features/returns/search.js';
import { createReturnsView } from './features/returns/view-navigation.js';
import { attachHome } from './app/home.js';
import { attachHomeRecent } from './app/home-recent.js';
import { attachCommandBar } from './app/command-bar.js';
import { createMappingUI } from './import/mapping/ui.js';
import { createInspectionHistoryView } from './features/cartons/history-view.js';
import { createReturnPortableSource } from './inspection-archive/returns.js';
import { attachPortableInspections } from './app/portable-inspections.js';
import { createLocalInspectionExport } from './app/local-inspection-export.js';
import { attachReturnWorkFolders } from './features/returns/work-folder-controller.js';
import { createWorkDelta } from './features/returns/work-delta.js';
import { createOriginalOrderUI } from './features/returns/original-order-ui.js';
import { attachDriveExport } from './app/drive-export.js'; import { createCompletionDeliveryCoordinator } from './app/completion-delivery.js';
import { attachOneDriveExport } from './app/onedrive-export.js';
import { attachOrganization } from './app/organization.js'; import { attachOrganizationDrive, organizationDriveAvailable } from './app/organization-drive.js';
import { returnReportFields, validateReturnReportProfile, formatReturnReport } from "./domain/return-report.js";
import { folderShellMarkup, placeFolderOnRibbon } from './components/folder-reel/view.js';
import { createOriginalOrderLookup } from './domain/original-order-lookup.js';
import { bindConfirmationKeys, confirmationOpen, createActionConfirmation } from './ui/action-confirmation.js';
import { createNoticeStrips } from './ui/notice-strip.js';
import { MappingCore, returnChannelExact, returnChannelKey, returnChannelValues } from './import/mapping/profiles.js';
import { createPrintSession } from './platform/print.js';
import { createNavigation } from './app/navigation.js';
import { attachReturnIntake } from './features/returns/intake.js';
import { attachPhysicalReturns } from './features/returns/physical-count.js';
import { createIntakeStore } from './features/returns/intake-store.js';
import { attachProgressMarkers, coverageReadout, paintInspectionCapsule, returnCapsuleDescription } from './components/inspection-progress/view.js';
import { createReturnsScanCommands } from './features/returns/scan-commands.js';
import { mergeProductBrands } from "./domain/product-identity.js";
import { productIdentityMarkup } from "./components/product-identity/view.js";
import { attachCartonWorkspace } from "./features/cartons/workspace.js";
import { createOutboundDraftRepository } from "./features/cartons/drafts.js";
import { validateCartonMappings, prepareCartonReferences, createCartonReferenceIdentity, createCartonProfileNamespaces } from "./features/cartons/reference.js";
import { validateLabelPapers } from "./domain/product-labels.js";
import { latestScanEvent, recentScanEvents, scanHistoryPage } from "./domain/scan-history.js";
import { connectedRecoveryStore,connectedReturns } from './features/returns/connected-completion.js';
import { createIndexedRecoveryStore } from "./platform/indexed-recovery.js";
import { completionDatabase } from './platform/completion-deliveries.js';
import { readWorkCopy } from './platform/work-copy-file.js';
import { createReferenceFingerprint } from "./platform/reference-fingerprint.js";
import { createInspectionInput, flashScanFormat } from "./platform/inspection-input.js";
import { createScanAudio } from "./platform/scan-audio.js";
import { summarizeExpectedInventoryStatus } from "./domain/expected-inventory-status.js";
import { key, units, eventCode, matches, getIndex, invalidate, masterInfo, reconcile, asnProgress, storeMatches, inspectionEntryKey, inspectEntry, entryOutcome, candidateReceipts, readScanIndex, excessEntrySet, inspectionOverages } from "./domain/reconcile.js";
import { readWorkbook as readSpreadsheet } from "./import/workbook.js";
import { encodeReceiptCode128 } from "./domain/code128.js";
import { dispatchFields, validateDispatchProfile } from './domain/carton-verification.js';
import { looksLikeTracking, beamInitialKey } from "./domain/search-keys.js";
import { createLocalization } from "./ui/localization.js";
import { activeReturnJournals } from './features/returns/reinspection-storage.js';
import { createInspectionCompletionStore } from './platform/inspection-completions.js';
import { defaultInspectionWorkspace } from './platform/inspection-completion-record.js';
const ReferenceFingerprint = createReferenceFingerprint({
 currentData: () => state.data,
 getIndex,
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
 document, storage:()=>localStorage, performance, isEnglish:()=>language==='en', isImportBusy:()=>dataImportBusy, readRawSource:()=>state.sources?.raw, readLocationRows:()=>state.data.loc,
 MappingCore, returnChannelExact, returnChannelKey, returnChannelValues,
 returnChannelFormText, returnChannelFormValues, returnChannelInputLimit,
 defaultInspectionWorkspace, cartonProfiles, validateCartonMappings,
 returnReportFields, validateReturnReportProfile, dispatchFields,
 validateDispatchProfile, validateLabelPapers, locationTypeKey,
 Engine, readWorkbook, applyLiveChannelProfile, runCombinedWorkbook,
 uiConfirm, download, draw,localizeError:text=>uiData(text,MappingUI.protectedNames()),
});


const { tr, uiData, setUI, refreshUI, localizeStatic, invalidateProtectedText }=createLocalization({
 document,getLanguage:()=>language,getState:()=>state,getIndex,
});
bindConfirmationKeys(document);
const askToConfirm = createActionConfirmation(document, beamL);
function uiConfirm(message,options){return askToConfirm(uiData(message),options);}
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
function drawAsnProgress(rows,scans,correcting){
 const p=Engine.asnProgress(state.data,state.receipt,scans,state.pending||[],state.currentBatch||''),english=language==='en';
 const pendingExcess=!correcting&&state.receipt&&p.expected?otherAsnMix(state.receipt,rows).pendingUnits:0;
 const excess=p.excess+pendingExcess;
 paintInspectionCount($('returnInspectionCount'),state.receipt&&p.expected?p.covered:null,p.expected,english,{excess,widget:$('returnPrimaryActions')});
 paintInspectionCount($('returnResultsUnits'),p.covered,p.expected,english,{excess,results:true});
 paintReturnReasonCodes($,state.receipt?rawRows(state.receipt):null);
 $('asnProgress').dataset.phase=p.phase;
 $('orderCoverage').dataset.phase=p.phase;
 setUI('asnProgressStatus',p.phase==='waiting'?(state.receipt?'ASN 기준 데이터 없음':'ASN 선택 필요'):!correcting&&isInspectionConfirmed()?'✓ ASN 검수 완료':p.complete?'ASN 수량 일치 · 완료 대기':p.phase==='excess'?'! ASN 수량 초과':p.phase==='warning'?'! ASN 확인 필요':'… ASN 검수 진행',false,false);
 $('asnProgressCount').textContent=state.receipt?tr('실물')+' '+p.actual.toLocaleString()+' / '+tr('예정')+' '+p.expected.toLocaleString()+' EA':'— / —';
 setUI('asnProgressScope',(state.receipt?'ASN '+state.receipt+' · ':'')+'현재 ASN 전체 · 실물 / Expected quantity',false,true);
 const coverage=$('asnCoverage'),bar=$('asnProgressBar'),details=$('asnCoverageDetails');
 const readout=coverageReadout({...p,remaining:Math.max(0,p.expected-p.covered)},english,{
  unverified:Math.max(0,p.actual-p.covered-p.excess),locked:!correcting&&isInspectionConfirmed(),
 });
 coverage.textContent=readout.percent;
 details.textContent=p.percent===null?(english?'Waiting for order data':'오더 기준 대기'):readout.details;
 bar.value=readout.fill;
 const saved=!correcting&&savedReturnConfirmation(state,state.receipt);
 const decision=!correcting&&!saved&&p.complete?completionState():null;
 const matchReady=decision?.mode==='matched'&&!decision.blocked;
 const capsule=$('orderTabs').querySelector('[aria-current=true]');
 paintInspectionCapsule(capsule,readout,p.phase,{grouped:true,completed:!!saved,matchReady});
 $('returnPrimaryActions').style.setProperty('--action-widget-coverage',readout.fill+'%');
 if(capsule)capsule.setAttribute('aria-description',returnCapsuleDescription(readout,english,{saved,matchReady,covered:p.complete}));
 bar.setAttribute('aria-valuetext',[readout.quantity,coverage.textContent,details.textContent].filter(Boolean).join(' · '));
 $('asnBatchCount').textContent=tr('현재 묶음')+' '+p.batch.toLocaleString()+' · '+tr('미배정 입력')+' '+p.unassigned.toLocaleString();
}

const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
attachInspectionSignalPlacement(document,window);
const returnProgressMarkers=attachProgressMarkers(document,() => language==='en',() => beamIcon('warning'),{track:'returnProgressTrack',markers:'returnProgressMarkers',note:'returnProgressNote',capsule:true});
// Keep phone keyboards tied to deliberate input taps, not navigation.
function beamPhoneUI(){return globalThis.matchMedia?.('(max-width: 760px) and (any-pointer: coarse)').matches===true;}
function focusBeamInput(id,fallback){
 const field=$(id);
 if(!field?.disabled&&(!beamPhoneUI()||document.activeElement===field)){field.focus({preventScroll:true});return;}
 if(fallback)$(fallback)?.focus({preventScroll:true});
}
const makeId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let lastBarcode='',receiptIds=[];
let viewedSheetKey=null;
let state={version:1,data:{raw:[],sku:[],loc:[]},scans:[],receipt:'',sources:{},pending:[],store:'',audit:[]},dirty=false;
let auditTimezone;
function audit(action,events=[],receipt='',note=''){
 const now=new Date();
 auditTimezone??=Intl.DateTimeFormat().resolvedOptions().timeZone;
 state.audit??=[];
 const snapshot=events.map(s=>Object.freeze({id:s.id||'',barcode:s.barcode||'',sku:s.sku||'',kind:s.kind||'barcode',
  ...(s.entries?{entries:s.entries}:{}),...(s.grade?{grade:s.grade}:{}),qty:Engine.units(s),inputSource:s.inputSource||'scanner',at:s.at}));
 state.audit.push(Object.freeze({id:makeId(),at:now.toISOString(),timezone:auditTimezone,offsetMinutes:-now.getTimezoneOffset(),
  action,receipt,events:Object.freeze(snapshot),note}));
}
const noticeStrips=createNoticeStrips(document,$('beamNoticeStrip'));
bindProductCodeCopy(document, () => language === 'en');
const actionable=/확인|필요|선택|오류|없|불가|경고|다시|verify|warning|cannot|not found|select|required|unavailable|try again/i;
for(const [id,options] of Object.entries({
 feedback:{transient:true,scope:'inspection',tone:node=>/ · (?:초과|Excess)(?:[ ·]|$)/i.test(node.textContent)?'overage':inspectionNoticeTone(node),accept:text=>!text.includes('개 등록')||/ASN 변경/.test(text)},
 cartonFeedback:{transient:true,scope:'inspection',tone:inspectionNoticeTone},
 beamDriveExportStatus:{container:'beamDriveNotice'},beamOneDriveExportStatus:{container:'beamOneDriveNotice'},
 cartonSearchNote:{container:'cartonFind',tone:'warning',accept:()=>$('cartonWorkspace').dataset.mode==='outbound'},cartonSource:{key:'reference-import',accept:text=>actionable.test(text)},
 beamSearchStatus:{accept:text=>!/^검색 결과|^\d+[\s,]+(orders?|results?|matches)/i.test(text)&&actionable.test(text)},
 cartonImportError:{transient:true,tone:'error'},allocationError:{scope:'inspection',tone:'error'},
 demoStatus:{},reportNotice:{},productLabelStatus:{},
 beamEmptyText:{container:'beamEmpty',accept:text=>actionable.test(text)},
}))noticeStrips.bind(id,options);

function inspectionNoticeTone(node){
 return /초과|excess|over expected|오류|error/i.test(node.textContent)?'error':'warning';
}
function showImportNotice(message,tone='info',announce=true){
 noticeStrips.show(uiData(message,MappingUI.protectedNames()),{tone,scope:'ui',key:'reference-import',announce});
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
  const activeDialog=[...document.querySelectorAll('dialog[open]:not([data-home])')].at(-1);
  noticeStrips.show(message.textContent,{tone:severity,scope:!activeDialog&&document.body.dataset.beamView==='inspection'?'inspection':'ui',announce:activeDialog?activeDialog.id!=='dataDialog':!!message.closest('[hidden],[inert]')});
 }
}
const {collection:returnBox, allocationEvent, allocationOptions, allocationReviewEntries, asnStoreKey, currentOrderComparison,
 drawAsnNavigation, drawOrderWorkspace, drawReturnMixHint, drawWorkUnverified, eventInCurrentMode, returnMixCovers,
 excessAllocationSource, openAllocation, otherAsnMix, routeUniqueOrder, selectedWorkStoreKey,
 stageOutsideScans, storeUnregistered, switchOrderTab, wmsUnverifiedEntries}=attachReturnsAllocation({
 $, document, Engine, audit, beamL:(ko,en)=>beamL(ko,en), candidateReceipts, changed,
 completionMark:id=>completionMark(id), draw, entryOutcome, esc, excessEntrySet, focusBeamInput,
 inspectEntry, inspectionCompletion:id=>inspectionCompletion(id), inspectionReportState:()=>inspectionReportState(),
 isB2C, getLanguage:()=>language, setLastBarcode:value=>{lastBarcode=value;}, lastKey, makeId, modeAllowsReceipt,
 notice, openUtilityDialog, readScanIndex, receiptDisplay:id=>receiptDisplay(id), reconcileView,
 referenceFingerprintState:()=>referenceFingerprintState(), refreshReportDialog,
 getReadCache:()=>renderReadCache, startNewWork:(...args)=>startNewWork(...args),
 getState:()=>state, setState:value=>{state=value;}, storeReceiptCandidates,
 tr, uiIndex, workReceiptGate:()=>workReceiptGate(),
 returnReadOnly:id=>returnReadOnly(id),collectionDecision:()=>currentReturnDecision(),
 collectionFlash:active=>flashScanFormat($('returnBoxScan'),active),
});
const {close:closeDiscrepancyPreview,refresh:refreshDiscrepancyPreview}=attachReturnsDiscrepancy({
 element:$,comparison:()=>reconcileView(state.data,state.receipt,visibleInspectionScans()),
 unverified:rows=>correctionEvents()?rows.filter(row=>row.unregistered).map(row=>({...row,qty:row.actual})):wmsUnverifiedEntries(),
 isEnglish:()=>language==='en',tr,esc,uiData,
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
const {splitWork, saveWorkDetails, workHasEntries, workReceiptGate, workAllowsReceipt, workContextWarning, workSnapshot,
 workLabel, normalizedActiveWork, drawWorkTabs, switchWorkTab, startNewWork, activeWorkAudit, requestedWork, consumeRequest}=createWorkSession({
 $, document, requestAnimationFrame, getState:()=>state, setState:value=>{state=value;},
 getLanguage:()=>language, isImportBusy:()=>dataImportBusy, isB2C, selectedWorkStoreKey, modeAllowsReceipt,
 asnStoreKey, notice, receiptDisplay, rawRows, makeId, closeStoreList, closeReceiptList, resolvedStoreName,
 canSplit:()=>!isOrganizationInspection()&&!$('barcode').value.trim(),
 splitScopeAllowed:id=>uiIndex().modeSets.b2b.has(id), splitBusy:(batch,id)=>isReturnFinishing(batch,id),
 validateSplit:next=>{Engine.validateSession(next,{preserveIndex:true});WorkDelta.validateWorkSheets(next);},
 resetWorkView:()=>{lastBarcode='';orderSearchCache=null;activity.setPage(0);inspectionView.resetPage();}, changed, draw,
});

const completionDelivery=createCompletionDeliveryCoordinator({connections:()=>({drive:driveExport,oneDrive:oneDriveExport,organization}),
 localWarning:blocked=>notice(blocked?beamL('동기화 공간을 확보한 후 다시 완료해 주세요. 스캔은 유지돼요.','Free sync capacity and finish again. Your scans are kept.'):beamL('검수를 완료했지만 동기화 대기열에 추가할 수 없어요.','Inspection finished, but could not be added to the sync queue.'),'warning'),
});
const returnDelivery=completionDelivery.returns(Engine);
const {inspectionReportState, referenceFingerprintState, awaitReferenceFingerprint, confirmationContext,
 confirmationSignature, invalidateConfirmations, inspectionCompletion, isInspectionConfirmed, completionLabel,
 completionMark, completionState, completeLocalInspection, confirmMatchedInspection, recoverDelivery, returnReadOnly, isReturnFinishing}=createReturnsCompletion({
 getState:()=>state, setState:value=>{state=value;}, getLanguage:()=>language, getReadCache:()=>renderReadCache,
 selectedWorkStoreKey, readScanIndex, rawRows, reconcileView, tr, Engine, receiptDisplay, formatReturnReport,
 MappingUI, ReferenceFingerprint, exactLegacyConfirmation, asnStoreKey, esc, beamIcon,
 confirmationFingerprintGuard, audit, changed, draw, focusBeamInput,
 completionFeedback:openReturnsCompletion,delivery:returnDelivery,connectedFinish:(...args)=>connected.original(...args),
});

const inspectionView=createInspectionView({
 $, getState:()=>state, getLanguage:()=>language, setReceiptIds:value=>{receiptIds=value;},
 enforceActiveMode, syncSearchMode, referenceFingerprintState, closeOrderInfo, syncAvailabilitySetting,
 endQuestPeek, closeDiscrepancyPreview, modeReceiptIds, isB2C, storeReceiptCandidates, workReceiptGate,
 receiptDisplay, closeReceiptList, syncStoreDisplay, drawWorkTabs, setMarkup, tr, setUI,
 receiptIdentityLabel, receiptBarcodeValue, drawOverviewTracking:rows=>drawOverviewTracking(rows), rawRows,
 drawWorkUnverified, currentOrderComparison, sortProductRows, esc, productIdentityMarkup, uiData,
 pickingLocationLine:row=>pickingLocationLine(row), correctionEvents,
});
const {drawWorkspaceContext,drawInspectionTotals,drawComparison}=inspectionView;
const {latestSheetEvent,scanActivityRows,projectActivityRows,sheetEvents,syncSheetView,undoSheetEvent,legacyScanOutcomes}=createActivityProjection({
 $, Engine, allocationOptions, candidateReceipts, entryOutcome, eventInCurrentMode, excessAllocationSource,
 focusBeamInput, getHistoryPage:()=>activity.page(), setHistoryPage:value=>activity.setPage(value), inspectEntry,
 resetComparisonPage:()=>inspectionView.resetPage(), getLanguage:()=>language, setLastBarcode:value=>{lastBarcode=value;},
 lastKey, latestScanEvent, matchesReference, matchesStore, mergeProductBrands, receiptDisplay, recentScanEvents,
 reconcileView, getReadCache:()=>renderReadCache, undoScan:event=>returnsScan.undo(event), scanHistoryPage,
 selectedWorkStoreKey, storeUnregistered, setUI, getState:()=>state, tr, getViewedSheetKey:()=>viewedSheetKey,
 setViewedSheetKey:value=>{viewedSheetKey=value;},correctionEvents,
});
const activity=attachReturnsActivityPanel({element:$,getState:()=>state,getLanguage:()=>language,tr,esc,beamIcon,units:Engine.units,
 scanActivityRows,projectActivityRows,sheetEvents,latestSheetEvent,undoSheetEvent,receiptDisplay,
 lastKey,legacyScanOutcomes,storeUnregistered,
 comparison:()=>reconcileView(state.data,state.receipt,visibleInspectionScans()),openUtilityDialog,onSequencePreview:drawLastScanned,
});
var browserRecovery;
let requestedReferenceRecovery;
let workbenchReady=false;
let workMutation=0,returnReinspection,returnsTable;
function correctionEvents(){return returnReinspection?.events()??null;}
function visibleInspectionScans(){return correctionEvents()??state.scans;}
function currentReturnDecision(){
 const original=state,{receipt,currentBatch,data}=state,revision=workMutation,organization=isOrganizationInspection();
 return ()=>state===original&&state.receipt===receipt&&state.currentBatch===currentBatch&&state.data===data&&
  workMutation===revision&&isOrganizationInspection()===organization;
}
function changed(){workMutation++;dirty=true;setUI('saved','저장 필요',false,false);browserRecovery?.schedule();}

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
  if(!scanOnly){drawWorkspaceContext();if(workbenchReady)recoverDelivery();}
  returnReinspection?.sync();
  const draft=correctionEvents(),scans=draft??state.scans;
  const rows=reconcileView(state.data,state.receipt,scans);
  drawInspectionTotals(rows);refreshDiscrepancyPreview(rows);
  if(!scanOnly)drawOrderWorkspace();
  const projected=drawComparison(rows);syncSheetView();drawLast(rows);activity.drawRecent(rows,projected);drawSkuQuest(rows);drawLastScanned(rows);
  drawAsnProgress(rows,scans,!!draft);
  returnProgressMarkers.update(state.receipt,inspectionOverages(state.data,state.receipt,scans));
  updateConfirmButton();if(!draft)drawReturnMixHint(rows);else $('returnMixNotice').hidden=true;
  drawAsnNavigation();
  if(!scanOnly){drawSuggestions();drawTargetLock();updateDataRows();PhoneOrderUI.sync();}
 }finally{renderReadCache=null;}
 returnsTable?.update();
 if(workbenchReady){
  beamSaveState();
  if(!navigation.isInspection())beamRender();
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
function lastKey(event){return inspectionEntryKey(state.data,state.receipt,event);}
function assignReceipt(id,automatic=false,keepStoreFocus=false){if(isB2C())return selectCustomerOrder(id);if(state.receiptLocked&&id!==state.receipt){notice('검수 대상 고정을 먼저 해제해 주세요.','warning');return false;}if(!workAllowsReceipt(id))return workContextWarning();if(returnReadOnly(id))return switchOrderTab(id);let pending=(state.pending||[]).filter(e=>!e.holdForStore);const held=(state.pending||[]).filter(e=>e.holdForStore);const moving=[];if(moving.length){/* Explicit target selection re-evaluates this batch without changing its scanned content. */const prior=state.receipt;audit('ASN 연결 수정',moving,prior,'변경 ASN: '+id);state.scans=state.scans.filter(e=>!moving.includes(e));pending=[...pending,...moving.map(({receipt,...e})=>e)];}/* An explicit ASN choice accepts pending scans for reconciliation, including outside-ASN items. */state.currentBatch??=makeId();audit(automatic?'ASN 자동 연결':'ASN 수동 연결',pending,id);state.receipt=id;state.assignment=automatic?'자동 연결':'수동 연결';state.autoPaused=false;for(const scan of pending)state.scans.push({...scan,receipt:id,scanOutcome:entryOutcome(state.data,id,state.scans,scan),batch:scan.batch||state.currentBatch});lastBarcode=pending.at(-1)?lastKey(pending.at(-1)):'';state.pending=held;stageOutsideScans();changed();draw();if($('message').dataset.reason==='asn-selection')notice('');if(!keepStoreFocus)focusBeamInput('barcode');return true;}
function autoAssign(keepStoreFocus=false){if(state.receiptLocked||state.receipt||state.autoPaused)return false;const ids=getCandidates();return ids.length===1?assignReceipt(ids[0],true,keepStoreFocus):false;}
async function releaseBatch(){if(returnReadOnly())return;if(state.receiptLocked){notice('검수 대상 고정을 먼저 해제해 주세요.','warning');return;}const events=state.scans.filter(e=>e.receipt===state.receipt&&e.batch&&e.batch===state.currentBatch&&!e.allocationConfirmed);if(!state.receipt)return;const current=currentReturnDecision();if(!await uiConfirm('현재 묶음 '+events.reduce((n,e)=>n+Engine.units(e),0)+'개를 보류로 돌리고 ASN을 수정할까요? 이전 묶음은 유지됩니다.')||!current()||state.receiptLocked||returnReadOnly())return;const old=state.receipt;audit('ASN 연결 수정',events,old,'현재 묶음을 보류로 이동');state.scans=state.scans.filter(e=>!events.includes(e));state.pending??=[];state.pending.push(...events.map(({receipt,...e})=>e));state.receipt='';state.assignment='수정 중';state.autoPaused=true;lastBarcode='';changed();draw();$('receipt').focus();};
function drawTargetLock(){
 const locked=!!state.receiptLocked&&!!state.receipt,button=$('newreceipt');
 button.hidden=!locked&&!(state.receipt&&state.assignment==='자동 연결'&&!state.store?.trim()&&!state.storeSelection);button.disabled=!state.receipt;button.setAttribute('aria-pressed',String(locked));
 button.textContent=tr(locked?'고정 해제':'검수 대상 고정');
 button.setAttribute('title',tr(locked?'고정을 해제해도 기존 ASN과 입력 기록은 유지됩니다.':'선택한 ASN을 고정합니다. 다른 상품도 이 ASN의 검수로 기록됩니다.'));
 $('receiptToggle').disabled=locked&&$('receiptToggle').getAttribute('aria-haspopup')!=='dialog';$('receipt').disabled=locked;$('store').disabled=locked;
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
 if(returnReadOnly())return false;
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
$('barcode').addEventListener('input',()=>clearInspectionUndo($('beamTerminal')));
const returnsScan = createReturnsScanCommands({
 current:()=>state,
 identity:{id:makeId,now:()=>new Date().toISOString()},
 routing:{
  canRegister:canRegisterScan,readOnly:returnReadOnly,storeKey:selectedWorkStoreKey,autoAssign,event:allocationEvent,
  stageOutside:stageOutsideScans,moveUnique:routeUniqueOrder,
 },
 effects:{
  accepted:event=>returnsTable?.accepted(event),notice,audit,changed,draw,audio:scanAudio.play,scanFormat:active=>flashScanFormat($('barcode'),active),
  lastEvent:event=>{lastBarcode=lastKey(event);},
  pendingFeedback:()=>setUI('feedback',state.autoPaused?'ASN을 선택해 주세요 · 입력 기록 유지':
   getCandidates().length?'상품을 더 스캔해 주세요 · 입력 기록 유지':'상품과 매장을 확인해 주세요 · 입력 기록 유지',false,true),
  assignedFeedback:({value,quantity,moved,outcome,event})=>{
   const row=reconcileView(state.data,state.receipt,state.scans).find(item=>item.key===lastBarcode);
   const status=outcome==='held'?'ASN 배정 확인':row?.status||'확인 필요';
   setUI('feedback',value+' · '+quantity+'개 등록 · '+status+
    (moved?' · 검수 ASN 변경 '+(receiptDisplay(state.receipt)||state.receipt):''),false,true);
   // The actionable ASN notice already covers this scan. Keep unrelated warnings on their own.
   if(outcome==='excess'&&row?.excess>0&&!returnMixCovers(event)){
    const sku=row.sku||value;
    noticeStrips.show(beamL('초과 · SKU '+sku+' 실물 전량 '+row.actual+'개를 찾기 쉬운 박스에 따로 모아 주세요. 필요하면 사진을 남겨 주세요.',
     'Overage · Set all '+row.actual+' units of SKU '+sku+' aside together in an easy-to-find carton. Take a photo if needed.'),
     {tone:'overage',scope:'inspection',key:'return-overage',announce:true});
   }
  },
 },
});
function registerReturnInput(barcode){
 if(returnsTable?.entering())return false;
 if(returnBox.active()||confirmationOpen(document)||dataImportBusy)return false;
 return correctionEvents()?returnReinspection.scan(barcode):returnsScan.register({barcode,kind:'code',qty:1,inputSource:'unified'});
}
$('scanform').onsubmit=async e=>{
 e.preventDefault();if(returnBox.active()||confirmationOpen(document))return;
 const field=$('barcode'),value=field.value,barcode=value.trim();if(!barcode)return;
 if(correctionEvents()){
  if(returnReinspection.isBusy())return;
  const still=currentReturnDecision();
  field.value='';const saved=await registerReturnInput(barcode);
  if(!saved&&still()&&correctionEvents()&&!field.value)field.value=value;
  return;
 }
 if(isInnerBoxCommand(barcode)||registerReturnInput(barcode)){field.value='';focusBeamInput('barcode');}
};
$('undo').onclick=()=>{if(!returnBox.active()){if(correctionEvents())void returnReinspection.undo();else undoSheetEvent();}};
$('reset').onclick=async()=>{if(returnBox.active()||returnReadOnly())return;const current=currentReturnDecision();if(await uiConfirm(`ASN ${state.receipt}의 스캔 기록만 초기화할까요? 저장된 작업파일은 바뀌지 않습니다.`)&&current()&&!returnReadOnly()){if(!returnsScan.reset())return;closeOrderInfo();setUI('feedback','이 ASN의 스캔 기록을 초기화했습니다.',false,true);focusBeamInput('barcode');}};
const refreshResults=()=>drawComparison(reconcileView(state.data,state.receipt,visibleInspectionScans()));$('filter').onchange=refreshResults;$('results').ontoggle=refreshResults;
function download(name,content,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
const date=()=>new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
function checkedWorkJSONSize(value,limit){return checkWorkJSONSize(value,limit,language==='en');}

/* v1.10 work-only backup. Reference and customer commitments bind local content;
   they are not signatures, access controls, anonymization or proof of authorship. */
const WorkDelta=createWorkDelta({getState:()=>state, isEnglish:()=>language==='en', workFields, Engine, MappingCore, ReferenceFingerprint, awaitReferenceFingerprint, checkedWorkJSONSize});
$('save').onclick=async()=>{
 try{
  const tableHeaders=mappedRecoveryLabels(state.data.raw);const work={...state,savedAt:new Date().toISOString(),...(tableHeaders?{tableHeaders}:{})};WorkDelta.validateWorkSheets(work);checkedWorkJSONSize(work);download('반품검수-작업-'+date()+'.json',JSON.stringify(work,null,2),'application/json');setUI('saved','다운로드 요청됨',false,false);notice('작업파일 다운로드를 확인하세요.');
 }catch(error){
  if(error?.code!=='WORK_SIZE_LIMIT'){notice(error.message,'error');return;}
  const prompt=language==='en'?'The complete backup exceeds 50 MB. Save inspection records only? Reference data, customer names and source labels will not be included. To restore, load the same original reference files and mappings first. Legacy confirmation text becomes unverified hash commitments. Scans at the end of saving are included.':'전체 작업파일이 50MB를 넘습니다. 검수 기록만 저장할까요? 기준자료·고객명·출처는 제외합니다. 복원하려면 동일한 원본 기준자료와 열 연결을 먼저 불러와야 합니다. 이전 확정 원문은 확정 권한 없는 참고 해시로 보관하며, 저장 완료 시점의 스캔까지 포함합니다.';
  const original=state, revision=workMutation;
  if(!await uiConfirm(prompt)||original!==state||revision!==workMutation)return;
  try{const prepared=await WorkDelta.prepareSave();prepared.assertCurrent();download('반품검수-기록전용-원본필요-'+date()+'.json',prepared.text,'application/json');setUI('saved',language==='en'?'Records download requested':'기록 다운로드 요청됨',false,false);notice(language==='en'?'Verify the work-only backup download. Keep the matching original reference files separately.':'기록 전용 파일 다운로드를 확인하세요. 일치하는 원본 기준자료를 별도로 보관해야 합니다.');}catch(e){notice(e.message,'error');}
 }
};
$('restore').onclick=()=>$('backup').click();
$('backup').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 const before=state,revision=workMutation;
 try{
  if(f.size>50e6)throw Error('작업파일은 50MB 이하만 열 수 있습니다.');const parsed=JSON.parse(await f.text());let next;
  if(parsed?.format==='logistics-work-delta'){
   const prepared=await WorkDelta.prepareRestore(parsed);
   if(!await uiConfirm(language==='en'?'Reference data and customer lookup data match. Restore these inspection records and replace the current work? Current source data stays in place. Hash commitments do not grant inspection confirmation.':'기준자료와 고객명 조회 자료가 일치합니다. 현재 검수 기록을 이 파일로 바꿔 복원할까요? 현재 기준자료는 유지되며 참고 해시는 검수 확정 권한이 없습니다.'))return;
   next=WorkDelta.finalizeRestore(prepared);
  }else{
   if(parsed?.tableHeaders!==undefined){attachRecoveredHeaderLabels(parsed.data?.raw||[],parsed.tableHeaders);delete parsed.tableHeaders;}
   next=Engine.validateSession(parsed);if(next.workSheets!==undefined)WorkDelta.validateWorkSheets(next);if(dirty&&!await uiConfirm('현재 작업을 불러온 작업파일로 바꿀까요? 저장하지 않은 변경은 사라집니다.'))return;
  }
  if(state!==before||revision!==workMutation)return;
  PhoneOrderUI.clear();state=normalizedActiveWork({...next,pending:next.pending||[],store:next.store||'',sources:next.sources||{},audit:next.audit||[]});lastBarcode='';dirty=false;draw();if(state.data.raw.length)$('dataPanel').open=false;setUI('saved','작업파일 불러옴',false,false);notice('작업파일을 불러왔습니다.');
 }catch(err){notice(err.message,'error');}finally{e.target.value='';}
 if(state!==before){
  browserRecovery?.schedule();
  openRestoredWork();
  navigateRecoveredReturns();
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
 getPapers:MappingUI.labelPapers,receiptDisplay,openAsnReport,archiveScope:currentAsnArchiveScope,isArchiveOpen:()=>archives.isOpen(),
 openAsnArchive(source,selected){
  const isSelected=()=>navigation.isInspection()&&JSON.stringify(currentAsnArchiveScope())===JSON.stringify(selected);
  archives.exportSelected(source,options=>asnArchive.portableSelection(selected,options),isSelected);
 },
});
const inspectionInput = createInspectionInput(document, window);
const { drawOverviewTracking, trackingMatches, trackingOrders, trackingNotFound } = createReturnTracking({
 $,document,getState:()=>state,getIndex:Engine.getIndex,workReceiptGate,isEnglish:()=>language==='en',isB2C,noticeStrips,
});
let exampleWorkbook;
const { pickingLocationData, outboundLocation, pickingLocationLine, drawPickingLocation, drawPhysicalPickingLocation, drawCartonPickingLocation } = createPickingLocationView({
 $,document,getState:()=>state,getLocationRules:raw=>exampleWorkbook?.getLocationRules(raw)??MappingUI.locationRules(),
 getIndex:Engine.getIndex,masterInfo:Engine.masterInfo,isEnglish:()=>language==='en',tr,esc,
});
const cartonWorkspace=attachCartonWorkspace({entryProfile:MappingUI.dataEntry,draftRepository:createOutboundDraftRepository(),completions:createInspectionCompletionStore({activeReturnJournals}),referenceIdentity:createCartonReferenceIdentity(),workspaceId:defaultInspectionWorkspace,clearScanner:inspectionInput.clearCartons,askToConfirm,readWorkbook:readSpreadsheet,engine:Engine,isEnglish:()=>language==='en',localizeError:text=>uiData(text,MappingUI.protectedNames()),openLabels:printing.openLabels,
 openReport:printing.openReport,openCompleted:(kind,source,details)=>openFinishedLauncher(kind,source,details),openDispatch:printing.openDispatch,delivery:completionDelivery.cartons,openScanHistory:activity.openExternalHistory,
 canReinspectLocal:()=>!isOrganizationInspection()&&completionDelivery.personal(),
 dispatchProfile:MappingUI.dispatchProfile,cartonProfile:MappingUI.cartonProfile,organizationCartonProfile:MappingUI.organizationCartonProfile,saveCartonMapping:MappingUI.saveCartonMapping,
 showHome:()=>beamShowHome(),notice:showImportNotice,
 renderActivity:(entries,recentSize,rowsOnly)=>activity.markup(entries,true,recentSize,rowsOnly),quantityLabel:lastScannedCountLabel,audio:scanAudio.play,unlockAudio:scanAudio.unlock,
 locationFor:outboundLocation,drawCartonPickingLocation,getProductCatalog:()=>state.data.sku, syncLocation:syncAvailabilitySetting,progressIcon:()=>beamIcon('warning')});
inspectionInput.bindCartons(cartonWorkspace.input);
const navigation = createNavigation(document, cartonWorkspace);
attachMobileCamera({
 field:$('barcode'),l:beamL,unlockAudio:scanAudio.unlock,focusFrame:()=>true,
 scope:()=>navigation.isInspection()&&!dataImportBusy&&$('fileMenuPanel').hidden&&state.receipt
  ?JSON.stringify([viewedSheetKey,state.currentBatch,state.receipt,!!correctionEvents()]):null,
 submit:registerReturnInput,
});

exampleWorkbook=attachExampleWorkbook({
 $,getState:()=>state,getWorkMutation:()=>workMutation,isDirty:()=>dirty,isImportBusy:()=>dataImportBusy,isEnglish:()=>language==='en',
 uiConfirm,beamL,download,MappingUI,MappingCore,Engine,readWorkbook,readSpreadsheet,prepareReferencePhones,
 normalizedActiveWork,prepareCartonReferences,cartonWorkspace,
 commit(next,phones){
  PhoneOrderUI.clear();state=next;lastBarcode='';PhoneOrderUI.commitPrepared(phones);
  changed();draw();$('dataPanel').open=false;notice('');beam.mode='b2b';beamNewSearch(true);
 },
});

const peeks=createReturnsPeeks({
 $,document,window,esc,tr,isEnglish:()=>language==='en',getState:()=>state,
 receiptDisplay:id=>receiptDisplay(id),activityCellState:(...args)=>activityCellState(...args),beamIcon,
});
function closeOrderInfo(restore){peeks.closeOrderInfo(restore);}
function endQuestPeek(){peeks.endQuestPeek();}
function drawSkuQuest(rows){peeks.drawSkuQuest(rows);}
const returnsRecoveryStore=createIndexedRecoveryStore();
let scopedRecovery;
function returnStore(){
 const owner=asnRecoveryWorkspace();
 if(!owner||owner===defaultInspectionWorkspace)return returnsRecoveryStore;
 if(scopedRecovery?.owner!==owner)scopedRecovery={owner,store:connectedRecoveryStore(returnsRecoveryStore,owner)};
 return scopedRecovery.store;
}
const connected=connectedReturns({delivery:returnDelivery,grant:()=>activeASNRecovery(),store:returnStore,recovery:()=>browserRecovery,makeId});
returnReinspection=attachReturnReinspection({
 $,document,l:beamL,store:returnStore,workspace:()=>asnRecoveryWorkspace(),connected,organization:isOrganizationInspection,queued:returnDelivery.queued,
 recoveryKey:localReturnsRecoveryKey,getState:()=>state,
 getReference:()=>referenceFingerprintState().status==='ready'?referenceFingerprintState().root:null,readyReference:awaitReferenceFingerprint,
 authorized:()=>isOrganizationInspection()?!!connected.lease():completionDelivery.personal()&&!driveExport?.authority()&&!oneDriveExport?.authority(),
 capture:currentReturnDecision,unchanged:still=>still(),flush:()=>browserRecovery.flush(),
 restore:entry=>browserRecovery.restoreCorrection(entry),
 adopt:(entry,previous)=>browserRecovery.adoptCorrection(entry,previous),
 label:receiptDisplay,eventCode:Engine.eventCode,makeId,validate:envelope=>WorkDelta.validateEnvelope(envelope),
 saved:()=>inspectionCompletion(),savedEvidence:()=>savedReturnConfirmation(state,state.receipt),
 render:()=>draw(true),syncLocation:syncAvailabilitySetting,closeResults:()=>closeOrderInfo(),scanSaved:scanAudio.play,
 focusScan:()=>{if(navigation.isInspection())focusBeamInput('barcode','returnRecheckClose');},
 completed:openReturnsCompletion,
 scan(scope,barcode,events){
  const event={id:makeId(),barcode,kind:'code',qty:1,inputSource:'unified',at:new Date().toISOString(),
   sequence:1+[state.scans,events].reduce((max,list)=>list.reduce((n,item)=>Math.max(n,item.sequence||0),max),0),
   batch:scope.batch,receipt:scope.receipt};
  return {...event,scanOutcome:entryOutcome(state.data,scope.receipt,events,event)};
 },
 outcome(scope,events){
  const rows=reconcileView(state.data,scope.receipt,events);
  if(!rows.some(row=>row.expected>0)||rows.some(row=>row.unresolved||row.status==='정보 충돌'))return null;
  return rows.some(row=>row.unregistered||row.actual!==row.expected)?'difference':'matched';
 },
});
const {refresh:paintDiscrepancyReview}=attachDiscrepancyReview({
 $,document,beamL,getState:()=>state,isOrganizationInspection,openUtilityDialog,
 loadReinspection:returnReinspection.open,audit,changed,draw,
});
window.addEventListener('beforeunload',e=>{if(dirty || returnReinspection.isBusy() || !physicalReturns.readiness().mayReload){e.preventDefault();e.returnValue='';}});draw();

let theme='light';try{const pref=localStorage.getItem('returns-app-theme');theme=pref==='dark'||pref==='light'?pref:(window.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light');}catch{}
function applyTheme(value){theme=value;document.documentElement?.setAttribute('data-theme',theme);$('theme').ariaPressed=String(theme==='dark');$('theme').setAttribute?.('aria-label',tr(theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환'));$('theme').setAttribute?.('title',tr(theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환'));try{localStorage.setItem('returns-app-theme',theme);}catch{}}
$('theme').onclick=()=>applyTheme(theme==='dark'?'light':'dark');applyTheme(theme);

let localeIntent=0;
async function switchLanguage(nextLanguage){
 const intent=++localeIntent;
 // Language is a user interaction boundary, not a scan hot path. Drain
 // pending local work before publishing the new locale; a quick reload can
 // otherwise interrupt the ordinary 450ms autosave window.
 if(dirty&&browserRecovery){
  await browserRecovery.flushSaved();
  if(intent!==localeIntent)return;
 }
 const asnDraft=$('receipt').value;closeStoreList();language=nextLanguage==='en'?'en':'ko';try{localStorage.setItem('returns-app-language',language);}catch{}noticeStrips.refreshLanguage();localizeStatic();refreshUI();draw();if(asnDraft!==receiptDisplay(state.receipt)){$('receipt').value=asnDraft;renderReceiptList();}applyTheme(theme);updateLanguageToggle();MappingUI.refreshLanguage();browserRecovery?.refresh();cartonWorkspace.refresh();navigation.refreshLanguage();physicalReturns.refreshReference();commandBar.refreshLanguage();PhoneOrderUI.refreshLanguage();}$('language').onclick=()=>switchLanguage(language==='ko'?'en':'ko');$('language').onchange=()=>switchLanguage($('language').value);function updateLanguageToggle(){$('beamLanguageLabel').textContent=language==='ko'?'한국어':'English';const label=language==='ko'?'현재 한국어 · 영어로 변경':'Currently English · Switch to Korean';$('language').setAttribute('aria-label',label);$('language').setAttribute('title',label);$('language').value=language;}localizeStatic();draw();updateLanguageToggle();

const openInspectionConfirm=bindReturnCompletionDialog({
 $,getState:()=>state,completionState,confirmationSignature,returnReadOnly,beamL,openUtilityDialog,
 notice,confirmationFingerprintGuard,confirmMatchedInspection, completeLocalInspection,
 printComparison:()=>printing.printReturnsComparison(),
});
function fingerprintReadinessMessage(status){return language==='en'?(status==='error'?'Reference verification is unavailable. Inspection completion remains unavailable; inspection records are retained.':'Preparing reference verification. Inspection records are retained.'):(status==='error'?'기준 데이터 확인을 준비하지 못했습니다. 검수 기록은 유지됩니다. 지금은 검수를 완료할 수 없습니다.':'기준 데이터 확인을 준비하고 있습니다. 검수 기록은 유지합니다.');}
function confirmationFingerprintGuard(){const reference=referenceFingerprintState();if(reference.status==='ready')return true;notice(fingerprintReadinessMessage(reference.status),'warning');return false;}

function openAsnReport(){
 if(savedReturnConfirmation(state,state.receipt)&&!inspectionCompletion()){
  notice(beamL('완료 당시 기준자료를 연결해야 이 기록의 보고용 내역을 볼 수 있어요.',
   'Reconnect the original reference to produce the saved inspection report.'),'warning');return;
 }
 const result=refreshReportDialog();
 if(result.blocked||result.mode!=='report'){notice(result.message,'warning');return;}
 openUtilityDialog('reportDialog','asnShare','confirmationText');
}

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
 if(returnReadOnly())return;
 const result=completionState();if(result.blocked){notice(result.message,'warning');return;}if(!confirmationFingerprintGuard())return;
 openInspectionConfirm(result.mode);
};
$('orderMixReview').onclick=()=>{const first=allocationReviewEntries().find(e=>(e.receipt||e.holdOrigin)===state.receipt);if(first&&!state.receiptLocked)openAllocation(first.id,$('orderMixReview'));};
$('copyConfirmation').onclick=async()=>{const result=refreshReportDialog();if(result.blocked){$('copyConfirmation').disabled=true;return;}try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(result.message);notice('안내문을 복사했습니다.');}catch{$('confirmationText').focus();$('confirmationText').select?.();notice('안내문을 선택했습니다. Ctrl+C 또는 복사 메뉴를 사용하세요.');}};

let skipWorkbookDataDialogFocusRestore=false,helpClosingView;
function closeUtilityDialog(dialog){
 if(dialog.id==='helpDialog')helpClosingView=document.body.dataset.beamView;
 if(dialog.id==='dataDialog'&&requestedReferenceRecovery){
  requestedReferenceRecovery.resolve(true);
  requestedReferenceRecovery=null;
 }
 dialog.close();
}
function openUtilityDialog(id,launcher,focusId){const d=$(id);d.returnFocus=launcher;if(typeof d.showModal==='function')d.showModal();else{notice('이 브라우저는 대화상자를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어 주세요.','error');return;}if(id==='dataDialog')MappingUI.refresh();$(focusId).focus();}
for(const [id,launcher,close,focusId]of [['dataDialog','dataLauncher','dataClose','openWorkbook'],['helpDialog','helpLauncher','helpClose','helpClose'],['activityDialog',null,'activityClose','activityClose'],['reportDialog',null,'reportClose','confirmationText'],['confirmDifferenceDialog',null,'confirmDifferenceClose','confirmDifferenceClose'],['allocationDialog',null,'allocationClose','allocationClose'],['mixAsnDialog',null,'mixAsnClose','mixAsnClose'],['discrepancyReviewDialog',null,'discrepancyReviewClose','discrepancyReviewClose'],['newWorkDialog',null,'newWorkClose','newWorkClose'],['clearCompletionsDialog','clearCompletionsLauncher','clearCompletionsCancel','clearCompletionsCancel']]){const d=$(id);if(launcher)$(launcher).onclick=()=>openUtilityDialog(id,launcher,focusId);$(close).onclick=()=>closeUtilityDialog(d);d.onclose=()=>{
 if(id==='dataDialog'&&skipWorkbookDataDialogFocusRestore){skipWorkbookDataDialogFocusRestore=false;return;}
 if(id==='dataDialog'&&dataImportBusy)return;
 const target=$(d.returnFocus||launcher);
 if(id==='helpDialog'){
  // The close event may arrive after Enter has already moved focus to scanning.
  const focused=document.activeElement;
  const newerFocus=focused&&focused!==document.body&&focused!==document.documentElement&&!d.contains(focused);
  if(d.open||newerFocus||helpClosingView!==document.body.dataset.beamView)return;
 }
 if(target&&!target.hidden&&!target.disabled)target.focus();else if(id==='confirmDifferenceDialog')focusBeamInput('barcode','receiptBarcode');};d.oncancel=e=>{e.preventDefault();closeUtilityDialog(d);};d.onkeydown=e=>{if(id==='confirmDifferenceDialog'&&e.key==='Enter'){e.preventDefault();return;}if(e.key!=='Tab')return;const nodes=Array.from(d.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,a[href],[tabindex="0"]')).filter(n=>n.getClientRects().length);if(!nodes.length){e.preventDefault();return;}const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};}

function updateConfirmButton(){paintReturnCompletion({
 $,state,completionState,savedReturnConfirmation,inspectionCompletion,returnReadOnly,receiptIds,latestSheetEvent,
 isOrganizationInspection,beamL,completionMark,inspectionReportState,referenceFingerprintState,
 fingerprintReadinessMessage,language,allocationReviewEntries,refreshReportDialog,paintDiscrepancyReview,
});
 const draft=correctionEvents();
 $('asnShare').disabled=!!draft;
 $('orderTabs').toggleAttribute('data-reinspection-draft',!!draft);
 if(!draft)return;
 $('activeAsnMark').replaceChildren();
 $('barcode').disabled=false;
 $('scanbutton').disabled=returnReinspection.isBusy();
 $('undo').disabled=returnReinspection.isBusy()||!draft.length;
 $('returnReview').hidden=$('returnRecheck').hidden=$('orderMixReview').hidden=true;
 $('confirmHint').textContent=beamL('재검수 중 · 이전 완료본 유지','Reinspection in progress · previous completion kept');
}


function isOrganizationInspection(){
 return organizationDriveAvailable&&new URLSearchParams(window.location.search).has('organization')||
    !!MappingUI.organizationCartonProfile?.();
}
function activityCellState(e,ledger=false){return classifyActivity(e,ledger,language,tr);}

function syncAvailabilitySetting(){const on=cartonWorkspace.locationMode()??(state.availabilityEnabled===true);$('availabilityToggle').setAttribute('aria-checked',String(on));$('availabilityState').textContent=on?'ON':'OFF';}
// Display-only picking projection; reference rows and all original Loc values remain intact.
function drawLastScanned(rows,preview){
 return renderLastScanned(rows,{element:$,getState:()=>state,getLanguage:()=>language,scanActivityRows,
  drawPickingLocation,activityCellState,preview});
}


peeks.bindQuest();

const settingsMenu=attachSettingsMenu({$,document,window,afterOpen(){
 $('beamOpenPortableArchive').hidden=$('beamPreparePortableReader').hidden=!archives.enabled();
}});
function closeFileMenu(returnFocus){settingsMenu.close(returnFocus);}

document.querySelector('.order-workspace-top').addEventListener('scroll',()=>closeReceiptList());window.addEventListener('resize',()=>closeReceiptList());
$('receiptToggle').onpointerdown=e=>e.preventDefault();
function openReceiptPicker(){
 if(state.receiptLocked)return;
 const field=$('receipt');field.hidden=false;
 field.value=receiptDisplay(state.receipt);field.setAttribute('aria-invalid','false');
 field.focus({preventScroll:true});field.select();
 if(field.getAttribute('aria-expanded')!=='true'){resetReceiptIndex();renderReceiptList();}
}
$('receiptToggle').onclick=()=>{
 if(beamOpenWorkStoreReceipts())return;
 if($('receipt').getAttribute('aria-expanded')==='true'){$('receiptToggle').focus({preventScroll:true});closeReceiptList();}
 else openReceiptPicker();
};
$('receiptToggle').onkeydown=e=>{
 if(e.key==='ArrowDown'){e.preventDefault();if(beamOpenWorkStoreReceipts()||state.receiptLocked)return;openReceiptPicker();$('receipt').onkeydown(e);}
 else if(e.key==='Escape'){e.preventDefault();closeReceiptList();}
};

$('availabilityToggle').onclick=()=>{
 if(cartonWorkspace.toggleLocation())return;
 state.availabilityEnabled=state.availabilityEnabled!==true;
 // Location is a view preference, not a mutation of the evidence being revised.
 // Do not change the shared recovery revision underneath an active draft.
 if(!returnReinspection.rememberLocation(state.availabilityEnabled))changed();
 draw();
};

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
$('resultPrev').onclick=()=>{inspectionView.previousPage();refreshResults();$('results').querySelector('.tablewrap').scrollTop=0;};
$('resultNext').onclick=()=>{inspectionView.nextPage();refreshResults();$('results').querySelector('.tablewrap').scrollTop=0;};
$('orderTabs').onclick=e=>{const tab=e.target.closest?.('[data-order-tab]');if(tab&&!tab.disabled&&tab.dataset.orderTab!==state.receipt)switchOrderTab(tab.dataset.orderTab);};
$('orderTabs').onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const list=[...$('orderTabs').querySelectorAll('button[data-order-tab]:not(:disabled)')],at=list.indexOf(e.target);if(at<0)return;e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?list.length-1:(at+(e.key==='ArrowRight'?1:-1)+list.length)%list.length;list[n].focus();};
const referenceImport=attachReferenceImport({
 currentReturnDecision,uiConfirm,
 $,document,isEnglish:()=>language==='en',getState:()=>state,isBusy:()=>dataImportBusy,setBusy:value=>{dataImportBusy=value;},
 closeSettings(){
  const settings=$('dataDialog');
  if(settings.open){skipWorkbookDataDialogFocusRestore=true;settings.close();}
 },
 Engine,MappingUI,MappingCore,PhoneOrderCore,PhoneOrderUI,readWorkbook,readSpreadsheet,prepareCartonReferences,cartonWorkspace,
 noticeStrips,notice,showImportNotice,localizeError:(text,extra=[])=>uiData(text,[...MappingUI.protectedNames(),...extra]),tr,closeReceiptList,closeStoreList,changed,draw,replaceData,updateDataRows,updateDataApply,
 finishDataImport,dataImportError,refreshPhysicalReference:()=>physicalReturns.refreshReference(),beamResetSelection:()=>beamResetSelection(),beamView:(...args)=>beamView(...args),beamRender:()=>beamRender(),openUtilityDialog,navigation,focusBeamInput,dataDefinitions,showImportProgress,
 onWorkbookSettled:async connected=>{
  const chosen=requestedReferenceRecovery;
  requestedReferenceRecovery=null;
  if(!chosen)return;
  const opened=connected&&await Promise.resolve().then(chosen.resume).catch(()=>false);
  chosen.resolve(opened);
  if(!opened){
   notice(beamL('선택한 복구본에 원래 기준 자료가 필요해요. 저장된 작업은 그대로예요.',
    'This recovery needs its original reference. The saved work is unchanged.'),'warning');
  }
 },
});
function applyLiveChannelProfile(...args){return referenceImport.applyLiveChannelProfile(...args);}
function prepareReferencePhones(parsed){return referenceImport.prepareReferencePhones(parsed);}
function runCombinedWorkbook(...args){return referenceImport.runCombinedWorkbook(...args);}
MappingUI.init((message,tone,announce=false)=>showImportNotice(message,tone,announce));
PhoneOrderUI.init({getContext:()=>({data:state.data.raw,raw:state.data.raw,catalog:state.data.sku,batch:state.currentBatch,b2c:isB2C(),receipt:state.receipt,store:JSON.stringify([state.store||'',state.storeSelection||null])}),getRows:rawRows,isEnglish:()=>language==='en',parseDelimited:Engine.parseDelimited,readWorkbook,localizeError:text=>uiData(text,MappingUI.protectedNames())});
{const button=$('phoneLookupLauncher'),dialog=$('phoneLookupSettings'),open=button.onclick;button.onclick=()=>{closeFileMenu(true);open();};dialog.addEventListener('close',()=>$('fileMenuButton').focus());}
$('newWorkTab').onclick=()=>{if(switchWorkTab('',true))notice(language==='en'?'New work sheet opened.':'새 작업 시트를 열었어요.');};
$('workTabs').onclick=e=>{const b=e.target.closest?.('[data-work-tab]');if(b)switchWorkTab(b.dataset.workTab);};
syncSearchMode();
/* Separate search state: nothing viewed or typed here is an inspection event. */
const beam={mode:isB2C()?'b2c':'b2b',query:'',sku:'',picked:'',candidate:'',phase:'search',party:'',nodes:new Map(),motion:null,index:null,lookup:null,composing:false,skuComposing:false};
const archives=attachPortableInspections({document,window,l:beamL,download,exportPreference:true,
 canUse:()=>!isOrganizationInspection()&&completionDelivery.personal()&&!driveExport?.authority()&&!oneDriveExport?.authority()});
const asnArchive=createReturnPortableSource({workspace:defaultInspectionWorkspace,
 readCheckpoint:()=>returnsRecoveryStore.read(localReturnsRecoveryKey),allowed:archives.enabled});
function currentAsnArchiveScope(){
 if(!navigation.isInspection()||!archives.enabled()||correctionEvents())return null;
 const record=savedReturnConfirmation(state,state.receipt);
 if(!record?.archive)return null;
 return {batch:record.batch,receipt:record.receipt,completedAt:record.at,revisionId:record.archive.revisionId};
}
$('beamPreparePortableReader').onclick=()=>{
 if(!archives.enabled())return;
 closeFileMenu(true);
 window.open(new URL('archive-reader/',document.baseURI),'_blank','noopener,noreferrer');
};
$('beamOpenPortableArchive').onclick=()=>{
 closeFileMenu(true);
 archives.open($('fileMenuButton'));
};
let activeIntakeArchive=()=>null,configuredIntake=null;
function intakeScope(){
 const raw=state.data.raw,profile=MappingUI.cartonProfile().id,catalog=state.data.sku;
 const route=activeIntakeArchive(raw);
 if(!route)return {raw,profile,catalog};
 const workspaceId='archive-intake:'+route.destination;
 const current=()=>{
  const live=activeIntakeArchive(state.data.raw);
  return live?.generation===route.generation&&live.destination===route.destination&&MappingUI.cartonProfile().id===profile;
 };
 if(configuredIntake?.route.generation!==route.generation||configuredIntake.profile!==profile){
  const storage=createIndexedRecoveryStore(undefined,completionDatabase);
  configuredIntake={route,profile,store:createIntakeStore({workspaceId,storage,archive:{route,current}})};
 }
 return {raw,catalog,profile,intakeStore:configuredIntake.store,intakeQueued:()=>organization.flush()};
}
const returnIntake=attachReturnIntake({archives,store:createIntakeStore({workspaceId:defaultInspectionWorkspace}),document,isEnglish:()=>language==='en',scope:intakeScope,findWaybills:value=>trackingMatches(value,()=>true,true),lookupRows:rawRows,customerFor:id=>uiIndex().orderSearch.get(id)?.names?.join(' / ')||rawRows(id)[0]?.seller,historyCustomerFor:id=>uiIndex().orderSearch.get(id)?.names?.join(' / '),orderFacts:PhoneOrderUI.intakeDetails,
 notifyComplete:(text,origin)=>noticeStrips.show(text,{tone:'complete',key:'return-intake-complete',origin}),focus:focusBeamInput,refreshLookup:()=>beamRender(),setIntakeNavigation:navigation.setReturnsIntake,openCompleted:(details,current)=>openAuxiliaryCompletion('inbound',$('beamBack'),details,current),allowed:id=>uiIndex().modeSets.b2c.has(id),isVisible:()=>!$('beamSearch').hidden});
const physicalReturns=attachPhysicalReturns({$,document,window,archives,l:beamL,getState:()=>state,Engine,trackingMatches,
 openUtilityDialog,askToConfirm,navigation,audio:scanAudio,drawPhysicalPickingLocation,workspaceId:defaultInspectionWorkspace,openScanHistory:activity.openExternalHistory,
 openCompleted:(details,current)=>openAuxiliaryCompletion('returns',$('beamBack'),details,current),
 capturePublication(){
  const admitted=MappingUI.referenceAdmission(state.data.raw);
  return completionDelivery.physicalCapture(admitted??MappingUI.organizationCartonProfile()?.admission,
   admitted?referenceFingerprintState():{});
 },
 publicationQueued:completionDelivery.physicalQueued,
 prepareArchive:completionDelivery.prepareArchive,
 entryProfile:MappingUI.dataEntry,getPhysicalGrades:()=>MappingUI.physicalGrades(),getReferenceHeaders:()=>MappingUI.returnReferenceHeaders(),
 openFiling:(record,options)=>workFolders.openBlindFiling(record,options),
 openFolders:(source,folderId)=>workFolders.openDirectory(source,folderId)});
attachMobileCamera({field:$('returnIntakeScan'),l:beamL,unlockAudio:scanAudio.unlock,manageDock:false,
 scope:()=>!dataImportBusy&&returnIntake.cameraScope(),submit:returnIntake.submitCamera});
const returnAddDialog=$('returnAddDialog'),returnAddButton=$('physicalReturnsLaunch');
let returnAddSource=null,returnAddChoice=false;
function openReturnAdd(source){
 returnAddChoice=false;returnAddSource=source;
 openUtilityDialog('returnAddDialog',source?.id,'returnAddTitle');
}
returnAddButton.onclick=()=>openReturnAdd(returnAddButton);
returnAddDialog.onclose=()=>{
 if(!returnAddDialog.open&&!returnAddChoice&&returnAddSource?.getClientRects().length)
  returnAddSource.focus({preventScroll:true});
};
$('physicalReturnsChoose').onclick=()=>{
 returnAddChoice=true;returnAddDialog.close();
 const viaLauncher=returnAddSource!==returnAddButton;
 physicalReturns.open({newFlow:viaLauncher,origin:returnAddSource});
};
$('returnIntakeMode').onclick=()=>{
 returnAddChoice=true;returnAddDialog.close();
 if($('beamSearch').hidden&&beamView(true)===false)return;
 returnAddButton.hidden=true;returnIntake.open();
};
const {beamRender, beamResetSelection, beamAdvance, beamTicketFace, beamOpenWorkStoreReceipts, quickReturnMatches,paintSearchIntakeStamps}=attachReturnsSearch({
 $, document, window, performance, beam, beamL, getState:()=>state, getLanguage:()=>language, isImportBusy:()=>dataImportBusy,
 asnStoreKey, beamEnter, beamInitialKey, beamPhoneUI, customerLookupKey,
 encodeReceiptCode128, Engine, esc, focusBeamInput, folderShellMarkup,
 looksLikeTracking, mergeProductBrands, navigation, openUtilityDialog,
 PhoneOrderUI, placeFolderOnRibbon, productIdentityMarkup, rawRows,
 receiptBarcodeValue, receiptDisplay, returnIntake, summarizeExpectedInventoryStatus,
 updatePhysicalReturns:physicalReturns.update,
 trackingMatches, uiIndex,
});
function beamView(search,animate=false){return returnsView(search,animate);}
const returnsView=createReturnsView({$, navigation, returnIntake, beamRender, window, matchMedia, focusBeamInput});
returnsTable=attachInspectionTable({
 entryProfile:MappingUI.dataEntry,
 entrySession(){
  if(!navigation.isInspection()||!state.receipt||correctionEvents()||returnReadOnly()||isReturnFinishing(state.currentBatch,state.receipt)||returnBox.active())return null;
  const current=currentReturnDecision(),events=state.scans.filter(e=>e.receipt===state.receipt);
  return {events,receipt:state.receipt,async commit(updates,profile){
   const valid=()=>current()&&!returnReadOnly()&&navigation.isInspection()&&!correctionEvents()&&!returnBox.active()&&
    MappingUI.dataEntry().profile===profile.profile;
   if(!valid())return false;
   const scans=state.scans.map(e=>e.receipt===state.receipt&&updates.has(e.id)?Object.freeze(updates.get(e.id)):e);
   if(!await browserRecovery.saveEntries(scans,valid)||!valid())return false;
   state.scans=scans;workMutation++;dirty=true;setUI('saved','저장 필요',false,false);draw();
   return true;
  }};
 },
 root:$('beamTerminal'),identity:()=>$('beamTerminal').querySelector('.beam-inspect-identity'),
 docks:()=>[$('scanform'),$('returnPrimaryActions')],scanner:()=>$('barcode'),l:beamL,
 capture:()=>navigation.isInspection()&&state.receipt?{key:JSON.stringify([state.currentBatch,state.receipt,!!correctionEvents()]),token:workMutation+':'+(correctionEvents()?.length??''),source:state.data.raw,state}:null,
 project(){
  const draft=correctionEvents(),events=draft??sheetEvents(true,'all'),allScans=draft??state.scans,audit=draft?[]:activeWorkAudit();
  const receipts=new Set([state.receipt,...events.map(e=>e.receipt),...audit.map(a=>a.receipt)].filter(Boolean));
  const history=returnScanHistory({data:state.data,events,allScans,audit});
  if(draft)history.coverage='unavailable';
  return inspectionTableProjection(history,state.data.raw.filter(row=>receipts.has(row.receipt)),row=>row.receipt,event=>event.scope,{l:beamL});
 }
});
returnsTable.update();


const {beamKnownJobs,beamKnownAsns,beamNewSearch,beamInspectionEscape,enterInspection,openReturnScope}=createReturnsNavigation({
 $, document, navigation, beam, beamL, beamResetSelection, beamView, getState:()=>state,
 isImportBusy:()=>dataImportBusy, rawRows, uiIndex, returnProgressMarkers, closeFileMenu, endQuestPeek,
 closeOrderInfo, closeDiscrepancyPreview, closeReceiptList, closeStoreList, workHasEntries, pauseReinspection:returnReinspection.pause, openLauncher:()=>commandBar.openFrom($('beamBack')),
 switchWorkTab, switchOrderTab, requestedWork, consumeRequest, selectedWorkStoreKey, setSearchMode, assignReceipt, notice, focusBeamInput,
});
function beamEnter(){return enterInspection();}
const beamHome=attachHome({$, window, navigation,
 onBack:()=>{
  if(returnIntake.current())returnIntake.back();
  else if(navigation.isPhysical()){if(navigation.show('search')!==false)$('physicalReturnsLaunch').focus({preventScroll:true});}
  else if(navigation.isInspection())commandBar.openFrom($('beamBack'));
  else beamNewSearch();
 }, onReturns:()=>beamView(true)});
function beamShowHome(focus=true){return beamHome.showHome(focus);}
const quickNotFound=()=>beamL('일치하는 대상을 찾지 못했어요. 검색어를 다시 확인해 주세요.','No match. Check your search and try again.');
const quickAmbiguous=()=>beamL('같은 번호가 여러 대상에 있어요. 해당 작업의 검색 화면에서 선택해 주세요.','Several scopes share that identifier. Choose one in the work search.');
const canLeaveForLauncher=()=>!dataImportBusy&&!returnReinspection.isBusy()&&!returnIntake.hasActiveProduct()&&navigation.canQuickLeave()&&cartonWorkspace.canQuickLeave()&&!(navigation.isInspection()&&$('barcode').value.trim());
async function openReturnsCompletion(record){
 const receipt=state.receipt,batch=state.currentBatch,data=state.data;
 const current=()=>navigation.isInspection()&&state.receipt===receipt&&state.currentBatch===batch&&state.data===data;
 if(!current()||receipt!==record.receipt||!await browserRecovery.flushSaved()||!current())return;
 const meta=rawRows(receipt),store=state.searchMode==='b2c'?'':state.storeSelection?.name||state.store;
 const waybill=state.searchMode==='b2c'?meta[0]?.returnTracking:state.workWaybill;
 const rows=reconcileView(data,receipt,state.scans).filter(row=>row.actual>0)
  .map(row=>[row.name||row.sku||row.barcode,row.actual.toLocaleString()+' EA']);
 openFinishedLauncher('returns',$('beamBack'),{
  scope:store||receiptDisplay(receipt),identifier:[waybill,receiptDisplay(receipt)].filter(Boolean).join(' · '),
  barcode:waybill||receiptDisplay(receipt),rows,quantity:$('returnInspectionCount').textContent,label:completionLabel(record),matched:record.outcome==='matched',
  print:()=>{if(current())printing.printReturnsComparison();},
 });
}
function openAuxiliaryCompletion(kind,source,details,current){
 if(!current())return false;
 return openFinishedLauncher(kind,source,{
  ...details,print:()=>{if(current())printing.printCompletionReceipt(details,current);},
 });
}
function openFinishedLauncher(kind,source,details){
 return commandBar.openCompleted(source,{kind,...details});
}
const commandBar=attachCommandBar({$,document,window,l:beamL,navigation,showHome:beamShowHome,defaultMode:()=>MappingUI.workPreferences().primary,
 openSearch:kind=>kind==='returns'?beamNewSearch():beamHome.openSearch(kind),openWorkspace:source=>workFolders.openDirectory(source),openNewTask:openReturnAdd,
 canLeave:canLeaveForLauncher,
 blocked:()=>beamL('진행 중인 입력이나 저장을 마친 뒤 이동해 주세요.','Finish the current input or save before switching work.'),
 active:dock=>({kind:dock?.id==='cartonScanForm'?$('cartonWorkspace').dataset.mode:'returns',
  returnMode:navigation.isInspection()?state.searchMode||'b2b':beam.mode,
  store:navigation.isInspection()&&state.searchMode!=='b2c'?state.storeSelection?.name||state.store:'',
  includeReceived:$('beamIncludeReceivedInput').checked}),
 cartons:(...args)=>cartonWorkspace.launcherResults(...args),
 paintReturns:paintSearchIntakeStamps,
 openCarton:(kind,target)=>cartonWorkspace.openQuickScope(kind,target,()=>navigation.show('carton',kind)),
 async resolve(kind,value,boxLabel,chosenId,options){
  const noReference=()=>({message:beamL('설정에서 이 작업의 기준 자료를 연결해 주세요.','Connect reference data for this work in Settings.')});
  if(kind==='returns'){
   if(!state.data.raw.length)return noReference();
   const {matches,directId,stale}=await quickReturnMatches(value,options);
   if(stale)return {message:quickNotFound()};
   const match=matches.find(item=>item.id===(chosenId||(!options.previewOnly&&directId)));
   if(match)return {open:()=>{if(returnIntake.current())returnIntake.leave();return openReturnScope(match.id,match.mode);}};
   if(!matches.length||chosenId)return {message:quickNotFound()};
   return {choices:matches};
  }
  const receipts=cartonWorkspace.launcherResults(kind,value,boxLabel);
  if(!receipts)return noReference();
  const {result}=receipts;
  if(kind==='outbound'){
   if(result.exact&&result.carton)return {open:()=>cartonWorkspace.openQuickScope(kind,{group:result.exact,box:result.carton},()=>navigation.show('carton',kind))};
   if(result.groups.length){
    const ambiguous=cartonWorkspace.resolveQuickScope(kind,value,boxLabel).kind==='ambiguous';
    return {receipts,message:ambiguous?quickAmbiguous():''};
   }
   return {message:quickNotFound()};
  }
  const target=cartonWorkspace.resolveQuickScope(kind,value,boxLabel);
  if(!options.previewOnly&&target.kind==='match')return {open:()=>cartonWorkspace.openQuickScope(kind,target,()=>navigation.show('carton',kind))};
  if(result.groups.length)return {receipts,message:target.kind==='ambiguous'?quickAmbiguous():''};
  if(target.kind==='ambiguous')return {message:quickAmbiguous()};
  if(boxLabel)return {message:beamL('이 로케이션에서 해당 박스라벨을 찾지 못했어요.','This carton label was not found at that location.'),field:'box'};
  return {message:quickNotFound()};
 },
});


document.addEventListener('keydown',beamInspectionEscape,true);
navigation.watchView(view=>{if(view!=='inspection'){returnBox.stop();returnReinspection.pause(false);}});
inspectionInput.bindReturns({
 field:()=>$('barcode'),scope:()=>JSON.stringify([state.currentBatch,state.receipt,!!correctionEvents()]),
 canScan:()=>navigation.isInspection()&&!dataImportBusy&&!!state.receipt&&!$('barcode').disabled&&!$('barcode').value&&$('fileMenuPanel').hidden,
 rejectedScan:()=>{
  flashScanFormat($('barcode'),true);
  setUI('feedback',beamL('스캔 입력란에서 다시 찍어 주세요.','Scan again in the barcode field.'),false,false);
 },
 scan:value=>{
  const field=$('barcode');field.value=value;field.focus({preventScroll:true});
  $('scanform').requestSubmit();
 },
});
$('scanSound').checked=scanAudio.enabled();
$('scanSound').onchange=()=>scanAudio.setEnabled($('scanSound').checked);
$('beamConnect').onclick=()=>$('dataLauncher').click();
$('beamStart').onclick=beamAdvance;
const workList=attachWorkList({
 $,window,getState:()=>state,isImportBusy:()=>dataImportBusy,isDirty:()=>dirty,beamKnownJobs,beamKnownAsns,workLabel,saveWorkDetails,splitWork,workRevision:()=>workMutation,
 navigation,receiptDisplay,beamL,beamView,switchWorkTab,switchOrderTab,notice,focusBeamInput,
 historyParty:work=>{
  if(work.searchMode==='b2c')return !isOrganizationInspection()&&uiIndex().modeSets.b2c.has(work.receipt)
   ? uiIndex().orderSearch.get(work.receipt)?.names?.[0]||'' : '';
  return work.storeSelection?.name||work.store||rawRows(work.receipt)[0]?.seller||'';
 },
});
const workFolders=attachReturnWorkFolders({$,document,window,l:beamL,getState:()=>state,workDelta:WorkDelta,workspaceId:defaultInspectionWorkspace,download,workList,confirmSplit:uiConfirm,
 navigation,showHome:()=>beamShowHome(false),physicalWorkspace:physicalReturns.currentScope,openBlindRecord:physicalReturns.openFiled,exportBlindFolder:physicalReturns.exportFiled,canExportBlind:()=>archives.enabled(),localExport:createLocalInspectionExport({workspaceId:defaultInspectionWorkspace,getState:()=>state,validateEnvelope:WorkDelta.validateEnvelope}),canLocalExport:()=>!isOrganizationInspection(),printWorkTotals:printing.printReturnWorkTotals,historyView:options=>createInspectionHistoryView({...options,archives}),archives,beforeShortcut:()=>{closeFileMenu(true);closeOrderInfo();},newWork:()=>beamNewSearch(true)});
const homeRecent=attachHomeRecent({$,document,navigation,l:beamL,listReturns:workList.list,openReturns:workList.open,
 listCartons:cartonWorkspace.recentWork,openCartons:row=>cartonWorkspace.openRecent(row,()=>navigation.show('carton',row.kind)),
 listBlind:physicalReturns.recentCompleted,openBlind:physicalReturns.openFiled,
 canOpen:canLeaveForLauncher,notify:message=>notice(message,'warning')});
new MutationObserver(()=>homeRecent.render()).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
function beamSaveState(){workList.updateSave();}
workbenchReady=true;

beamRender();beamShowHome(false);beamSaveState();
function openRestoredWork(){
 beam.mode=isB2C()?'b2c':'b2b';
 if(state.receipt){beamView(false);focusBeamInput('barcode');}
 else beamNewSearch(true);
}
// Post-recovery navigation is independent of the restored work and its reference.
async function navigateRecoveredWork(kind,isCurrent){
 const {primary,recovery}=MappingUI.workPreferences();
 if(recovery==='original')return;
 let go=recovery==='primary';
 if(recovery==='ask'){
  const names={returns:beamL('반품','Returns'),outbound:beamL('출고','Outbound'),inventory:beamL('재고관리','Inventory')};
  go=await askToConfirm(beamL(names[kind]+' 작업을 복구했어요. 검수 기록은 그대로 저장되어 있어요.',names[kind]+' work is recovered. Inspection records are unchanged.'),{
   title:beamL('복구 후 이동할 화면','After recovery'),accept:beamL('기본 작업 런처 · ','Primary launcher · ')+names[primary],alternate:beamL('복구한 작업 계속','Continue recovered work')});
  go=go===true;
 }
 if(!go||!isCurrent()||!canLeaveForLauncher())return;
 if(beamShowHome(false))commandBar.selectHomeMode(primary);
}
function navigateRecoveredReturns(){
 const recovered=state,revision=workMutation;
 void navigateRecoveredWork('returns',()=>state===recovered&&workMutation===revision);
}
function finishBrowserRecovery(next,clearLookup=true){
 if(clearLookup)PhoneOrderUI.clear();state=normalizedActiveWork({...next,pending:next.pending||[],store:next.store||'',sources:next.sources||{},audit:next.audit||[]});
 lastBarcode='';dirty=false;draw();setUI('saved','작업 복구 완료',false,false);openRestoredWork();
}
let activeASNRecovery=()=>null;
const asnRecoveryWorkspace=()=>isOrganizationInspection()?activeASNRecovery()?.workspace??null:defaultInspectionWorkspace;
browserRecovery=attachReturnsRecovery({
 $,document,window,beamL,isEnglish:()=>language==='en',getState:()=>state,noticeStrips,store:returnStore,
 workspaceId:defaultInspectionWorkspace,recoveryWorkspace:asnRecoveryWorkspace,WorkDelta,validateSession:Engine.validateSession,index:data=>Engine.getIndex(data).rawByReceipt,
 finishBrowserRecovery(next,clearLookup){
  const granted=activeASNRecovery();
  if(granted)MappingUI.admitReference(next.data.raw,granted.admission);
  finishBrowserRecovery(next,clearLookup);
 },
 uiConfirm,makeId,openUtilityDialog,resumeCorrection:returnReinspection.resume,afterRestore:()=>{navigateRecoveredReturns();},
});
const driveExport=attachDriveExport({$, getState:()=>state, beamL, closeFileMenu, prepareSave:WorkDelta.prepareSave, importReference:referenceImport.importReferenceFiles,delivery:completionDelivery.store,personal:completionDelivery.personal,onAuthorityChange:archives.clear});
const oneDriveExport=attachOneDriveExport({$, getState:()=>state, beamL, closeFileMenu, prepareSave:WorkDelta.prepareSave,delivery:completionDelivery.store,personal:completionDelivery.personal,onAuthorityChange:archives.clear});
const organization=organizationDriveAvailable?attachOrganizationDrive({$,document,window,l:beamL,closeFileMenu,notice,
 openReference:launcher=>{if(!$('dataDialog').open)openUtilityDialog('dataDialog',launcher,'dataClose');},
 reconnectMode(){
  const carton=cartonWorkspace.reconnectState();
  if(!physicalReturns.readiness().mayReload)return 'physical-pending';
  if(navigation.isPhysical())return 'physical';
  if(dataImportBusy||MappingUI.isBusy()||carton==='busy')return 'busy';
  if(carton==='carton')return carton;
  if(workHasEntries()||hasRecoveryRecords(state)||state.workSheets?.length)return 'returns';
  return Object.values(state.data).some(rows=>Array.isArray(rows)&&rows.length)?'reference':carton;
 },
 canDetach:()=>!navigation.isPhysical()&&physicalReturns.readiness().mayReload,
 reloadReference(){dirty=false;window.location.reload();},
 onRecoveryAuthorityChange(){browserRecovery.refresh();void browserRecovery.flush();},
 applyProfile(value,enabled){archives.clear();return MappingUI.setOrganizationProfile(value,enabled);},delivery:completionDelivery.store}):attachOrganization({$,document,window,l:beamL,closeFileMenu,notice,canSwitch:()=>document.body.dataset.beamView==='home',delivery:completionDelivery.store});
activeIntakeArchive=raw=>{
 const admission=raw.length?MappingUI.referenceAdmission(raw):MappingUI.organizationCartonProfile()?.admission;
 const active=organization.authority();
 return admission&&active?.destination===admission.destination?organization.archiveRoute?.('b2c-intake',admission.identity)??null:null;
};
activeASNRecovery=()=>{
 const raw=state.data.raw;
 const admission=raw.length?MappingUI.referenceAdmission(raw):MappingUI.organizationCartonProfile()?.admission;
 const route=organization.authority();
 if(!admission||route?.provider!=='organization-drive'||admission.destination!==route.destination||
    admission.generation!==route.generation)return null;
 return {admission,workspace:JSON.stringify(['organization-returns',route.destination,admission.identity.fileId,admission.identity.revision])};
};

function recoveryAuthorization(){
 if(!isOrganizationInspection())return 'local';
 const route=organization.authority?.();
 return route?JSON.stringify([route.destination,route.generation]):null;
}
function requestRecoveryReference(resume){
 if(requestedReferenceRecovery||$('dataDialog').open)return Promise.resolve(false);
 return new Promise(resolve=>{
  requestedReferenceRecovery={resume,resolve};
  openUtilityDialog('dataDialog','beamUnfinishedWork','openWorkbook');
  if(!$('dataDialog').open){requestedReferenceRecovery=null;resolve(false);}
 });
}
const cartonRecoverySource=(kind,label)=>({label,list:paging=>{
 const authority=recoveryAuthorization();
 return cartonWorkspace.listRecovery(kind,mode=>navigation.show('carton',mode),
  ()=>!!authority&&authority===recoveryAuthorization()&&canLeaveForLauncher(),paging);
}});
const physicalRecoverySource=(correction,label)=>({label,list:paging=>{
 const authority=recoveryAuthorization();
 return physicalReturns.listRecovery(paging,correction,()=>!!authority&&authority===recoveryAuthorization(),isOrganizationInspection());
}});
async function restoreUnfinishedCopy(file,still){
 const current=()=>still()&&!isOrganizationInspection()&&canLeaveForLauncher();
 if(!current())return false;
 const copy=await readWorkCopy(file);
 if(!current())return false;
 if(copy.format==='beam-inventory-work'||copy.format==='beam-managed-inventory-work'||copy.format==='beam-scoped-inventory-work'||copy.format==='beam-outbound-work')return cartonWorkspace.restoreRecoveryCopy(file,current);
 const restore=copy.format==='beam-intake-work'?returnIntake.restoreWorkCopy:
  copy.format==='beam-blind-work'?physicalReturns.restoreWorkCopy:null;
 if(!restore||!await askToConfirm(beamL('이 작업 사본을 가져올까요?','Restore this work copy?'))||!current())return false;
 return restore(copy,current);
}
attachUnfinishedWork({
 document,l:beamL,authorization:recoveryAuthorization,canOpen:canLeaveForLauncher,
 sources:[
  cartonRecoverySource('inventory',()=>beamL('재고 실사','Inventory count')),
  cartonRecoverySource('inventory-correction',()=>beamL('재고 재검수','Inventory corrections')),
  cartonRecoverySource('outbound',()=>beamL('출고','Outbound')),
  cartonRecoverySource('outbound-correction',()=>beamL('출고 재검수','Outbound corrections')),
  {label:()=>beamL('ASN 반품','ASN Returns'),allowed:()=>!!asnRecoveryWorkspace(),
   list:paging=>{
    const workspace=asnRecoveryWorkspace();
    return listUnfinishedReturns(browserRecovery,paging,beamL,(row,still)=>{
     const current=()=>still()&&workspace===asnRecoveryWorkspace()&&canLeaveForLauncher();
     return current()&&requestRecoveryReference(()=>browserRecovery.recoverSelection(row,current));
    });
   }},
  physicalRecoverySource(false,()=>beamL('ASN 없는 반품','Blind Returns')),
  physicalRecoverySource(true,()=>beamL('반품 재검수','Blind Returns corrections')),
  {label:()=>beamL('반품 입고','Return Intake'),
   allowed:()=>!isOrganizationInspection()||!!activeIntakeArchive(state.data.raw),
   list:paging=>{
    const authority=recoveryAuthorization(),archive=activeIntakeArchive(state.data.raw)?.generation;
    return returnIntake.listRecovery(paging,()=>beamView(true),()=>!!authority&&authority===recoveryAuthorization()&&
     (authority==='local'||!!archive&&archive===activeIntakeArchive(state.data.raw)?.generation),requestRecoveryReference);
   }},
 ],
 restoreCopy:{allowed:()=>!isOrganizationInspection(),open:restoreUnfinishedCopy},
});
