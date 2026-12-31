import {attachInspectionTable} from '../../components/inspection-console/inspection-table.js';
import {inspectionTableProjection} from '../../components/inspection-console/inspection-table-model.js';
import {cartonSource} from '../../domain/source-projection.js';
import {cartonScanHistory} from '../../export/scan-history-xlsx.js';
import { createInspectionHistory } from '../../platform/inspection-history.js';
import { actionsPerPage,validateActionCoverage } from '../../platform/inspection-action-history.js';
import { bindInspectionShareMenu } from '../../components/inspection-console/share-menu.js';
import { bindNextCarton } from './next-carton.js';
import { exactOutboundCarton } from '../../domain/outbound-order-search.js';
import { acknowledgeInspectionUndo, clearInspectionUndo, paintInspectionCount, paintInspectionIdentity } from '../../components/inspection-console/status-summary.js';
import { desktopRecentQuery, desktopRecentSize, bindScanSequence, renderScanSequence, scanSequencePreview, scanSequenceOrdinal, scanSequenceSize } from '../../components/inspection-console/sequence.js';
import { paintInventoryExceptions,cartonActivityEntry,renderCartonHistory,renderCartonReadout,renderCartonResults } from './inspection-view.js';
import { bindOutboundScopeInfo,drawOutboundShipment,refreshOutboundScopeInfo } from './scope-info.js';
import { updateInspectionContext } from '../../app/inspection-context.js';
import { confirmationOpen } from '../../ui/action-confirmation.js';
import { flashScanFormat } from '../../platform/inspection-input.js';
import { attachMobileCamera } from '../../platform/camera-scan.js';
import { createWorkbookSource } from '../../import/workbook.js';
import { createManagedLooseUI } from './managed-loose-ui.js';
import { planLooseBoxRecheck } from './loose-box-recheck.js';
import { createCartonReferenceImporter } from './reference-import.js';
import { applyOutboundDemand, readOutboundDemand } from './reference.js';
import { createCartonCompletionController } from './completion-controller.js';
import { maxCompletionEvents,savedInventoryMethod } from '../../platform/inspection-completion-record.js';
import { attachProgressMarkers, coverageReadout, paintInspectionCapsule } from '../../components/inspection-progress/view.js';
import { createRoutedScannerBurst, createScanEventClock, inspectScanShape,isInnerBoxCommand } from '../../domain/scanner-input.js';
import { inspectionCoverage, masterInfo } from '../../domain/reconcile.js';
import { createCartonProductReadout, createCartonWork } from './model.js';
import { inventoryPackLock, sameInventoryPackProduct } from './inventory-pack-lock.js';
import { appendInventoryScanRows, attachInventoryScanPaste } from './inventory-scan-paste.js';
import { createInventoryReinspection } from './inventory-reinspection-controller.js';
import { createInventoryCheckpoints } from './inventory-checkpoints.js';
import { captureCarton, createOutboundDrafts, draftCarton, matchingDraftCarton } from './drafts.js';
import { createCartonRecovery } from './recovery.js';
import { captureInventoryWorkingReference } from './recovery-copy.js';
import {inventoryWorkingReferenceDigest} from '../../platform/inventory-working-reference.js';
import {decodeOutboundScopedReference,outboundWorkingReferenceDigest} from '../../platform/outbound-working-reference.js';
import { createOutboundReceipts } from './outbound-receipts.js';
import { catalogCasePacks, codeKey, exactInventoryScope, inventoryCandidates, matchCartonScan, cartonCaseOptions, cartonCaseUnitCount, inventoryCaseUnitCount, cartonVerificationPlan, outboundCandidates, outboundDispatch } from '../../domain/carton-verification.js';

import {activeExceptionKeys,createExceptionIndex,createInspectionExceptionShelf} from '../../components/inspection-console/exception-shelf.js';
import { showInspectionCompletion } from '../../components/inspection-console/completion-feedback.js';

export function attachCartonWorkspace({entryProfile,clearScanner,askToConfirm,readWorkbook,engine,isEnglish,localizeError=value=>value,openLabels,openReport,openCompleted=()=>false,openDispatch,openScanHistory,dispatchProfile,cartonProfile,organizationCartonProfile=()=>null,saveCartonMapping,showHome,notice,renderActivity,quantityLabel,audio,unlockAudio,locationFor,drawCartonPickingLocation,syncLocation,progressIcon,completions,referenceIdentity,workspaceId,getProductCatalog,draftRepository,delivery,canReinspectLocal=()=>false}){
 const $=id=>document.getElementById(id), root=$('cartonWorkspace'), l=(ko,en)=>isEnglish()?en:ko;
 let sourceTable;
 const history=$('cartonHistory'),wideRecent=window.matchMedia(desktopRecentQuery);
 bindScanSequence($('cartonScanSequence'),history);
 const historyPanel=$('cartonHistoryPanel'),actions=$('cartonPrimaryActions');
 const pins=createInspectionExceptionShelf(history,l),indexExceptions=createExceptionIndex();
 function sizeRecentHistory(){
  const available='--inspection-ledger-available';
  if(!wideRecent.matches||!history.getClientRects().length||getComputedStyle(actions).position!=='fixed'||actions.hidden){
   history.style.removeProperty(available);return;
  }
  const space=Math.max(48,Math.floor(actions.getBoundingClientRect().top-history.getBoundingClientRect().top-12))+'px';
  if(history.style.getPropertyValue(available)===space)return;
  const following=history.scrollHeight-history.clientHeight-history.scrollTop<2;
  history.style.setProperty(available,space);
  if(following)history.scrollTop=history.scrollHeight;
 }
 const historyResize=new ResizeObserver(sizeRecentHistory);
 for(const node of [historyPanel.querySelector('summary'),pins.root,actions,$('beamNoticeSlot')])historyResize.observe(node);
 historyPanel.addEventListener('toggle',sizeRecentHistory);
 window.addEventListener('resize',sizeRecentHistory);
 wideRecent.addEventListener('change',()=>{
  if(!root.hidden&&!$('cartonInspection').hidden&&!historyPanel.querySelector('.case-edit-input'))render();
 });
 const work=createCartonWork(),combinedStatus=new Map();
 const localRecovery=()=>canReinspectLocal()&&!organizationCartonProfile();
 const archiveRecoveryBinding=(admission=organizationCartonProfile()?.admission,kind='inventory')=>admission?
  delivery?.capture(admission,kind).routes.find(route=>route.provider==='archive-inbox')?.generation:undefined;
 const correctionRecoveryAuthority=kind=>localRecovery()?null:archiveRecoveryBinding(undefined,kind);
 bindOutboundScopeInfo(document,{rows:()=>rowList(),productReadout:row=>productReadout(row),l});
 const drafts=createOutboundDrafts(workspaceId,{
  store:draftRepository,
  admit:()=>completions.enableCapture(),
  disposition:(d,options)=>completions.outboundDraftDisposition(workspaceId,d,options),
  onCleaned:d=>completions.acknowledgeDraftCleanup(workspaceId,d),
  recoveryBinding:()=>archiveRecoveryBinding(undefined,'outbound'),
  onError:kind=>notice(kind==='conflict'?
  l('다른 창의 미완료 검수는 덮어쓰지 않았어요.','Unfinished work in the other tab was not overwritten.'):
  kind==='read-unavailable'?l('미완료 검수를 불러오지 못했어요. 박스를 다시 선택해 주세요.','Could not load unfinished work. Select the carton again to retry.'):
  l('미완료 검수를 이 브라우저에 저장하지 못했어요.','Could not save the unfinished inspection in this browser.'),'warning')});
 const inventoryDrafts=createInventoryCheckpoints(completions,kind=>notice(kind==='conflict'?
  l('다른 창 또는 다른 실사 방식의 기록이 있어요. 이 창의 스캔은 아직 저장되지 않았어요.','Another tab or counting method has saved work. Scans in this tab are not yet saved.'):
  l('미완료 실사를 이 브라우저에 저장하지 못했어요. 이 탭을 닫지 마세요.','Could not save the unfinished count. Keep this tab open.'),'warning'),
  archiveRecoveryBinding);
 function checkpoint(g=group,b=box,updates){
  const stage=snapshot=>!updates||!snapshot?snapshot:()=>{
   const state=snapshot(),events=Array.isArray(state)?state:state.events;
   for(const event of events){
    const next=updates.get(event.id);
    if(!next)continue;
    if(next.entries)event.entries=next.entries;
    if(next.grade!==undefined)event.grade=next.grade;
   }
   return state;
  };
  const selected=selection();
  if(g&&reinspection.queue(selected))return;
  if (mode==='inventory'&&g) {
   return inventoryDrafts.queue(selected,persistence.checkpointScope(selected),stage(work.inventoryCheckpoint(g,b)),
    localRecovery()&&!view()?.organizationAdmission?()=>work.effectiveInventoryReference(g,b)??captureInventoryWorkingReference(g,b):undefined,
    view()?.organizationAdmission?archiveRecoveryBinding(view().organizationAdmission):undefined);
  }
  if(mode!=='outbound'||!g||!b)return;
  const run=hasLiveCarton(g,b)?persistence.run(view()):null;
  const admission=view()?.organizationAdmission;
  return drafts.queue(g,b,stage(work.draftCheckpoint(g,b)),
   run?{referenceId:run.referenceId,runId:run.runId}:undefined,
   {localRecovery:localRecovery()&&!admission,scanUnit,...(admission?{recoveryBinding:archiveRecoveryBinding(admission,'outbound')}:{})});

 }
 const flushDrafts=()=>{void drafts.flush();void inventoryDrafts.flush();void reinspection.flush();};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDrafts();});
 window.addEventListener('pagehide',flushDrafts);
 const markers=attachProgressMarkers(document,isEnglish,progressIcon,{track:'cartonScopeCapsule',markers:'cartonProgressMarkers',note:'cartonProgressNote',capsule:true});
 function writeQuantity(element,value){
  if(element.textContent===value.quantity&&!!element.firstElementChild===!!value.quantityBadge)return;
  if(!value.quantityBadge){element.textContent=value.quantity;return;}
  const {before,text,after}=value.quantityBadge,badge=document.createElement('span');
  badge.className='carton-excess-badge';badge.textContent=text;
  element.replaceChildren(before,badge,after);
 }
 function writeCoverage(ids,p,options){
  const [quantity,percent,meter,details]=ids.map($),value=coverageReadout(p,isEnglish(),{...options,inlineExcess:true});
  writeQuantity(quantity,value);
  if(percent.textContent!==value.percent)percent.textContent=value.percent;
  meter.max=100;meter.value=value.fill;meter.dataset.phase=p.phase;
  if(details.textContent!==value.details)details.textContent=value.details;
  meter.setAttribute('aria-valuetext',[value.quantity,value.percent,value.details].filter(Boolean).join(' · '));
 }
 function showOutboundOverage(rows=[]){
  const face=$('outboundOverageNotice').firstElementChild;
  const items=rows.filter(r=>!r.unregistered&&!r.conflict&&r.actual>r.expected)
   .map(r=>(r.sku||r.barcode||r.key)+' +'+(r.actual-r.expected).toLocaleString()+' EA');
  const text=items.length?l('초과 스캔','Overscan')+' · '+items.join(' · '):'';
  if(face.textContent!==text)face.textContent=text;
  face.hidden=!text;
 }
 function drawOutboundProgress(boxCoverage,rows){
  const {covered,excess,unverified}=work.outboundOrderProgress(group,persistence.savedFor(view(),group));
  const expected=work.outboundOrderExpected(group,persistence.savedFor(view(),group)),remaining=Math.max(0,expected-covered),actual=covered+excess;
  const order={expected,covered,excess,remaining,phase:unverified?'warning':'progress',
   percent:expected?(actual>expected?Math.max(101,Math.floor(actual/expected*100)):Math.floor(covered/expected*100)):null};
  writeCoverage(['outboundOrderQuantity','outboundOrderPercent','outboundOrderMeter','outboundOrderDetails'],order,{unverified});
  const unknown=rows.reduce((total,r)=>total+(r.unregistered||r.conflict?r.actual:0),0);
  writeCoverage(['cartonCount','cartonPercent','cartonMeter','cartonCoverageDetails'],boxCoverage,{unverified:unknown,locked:locked()});
  markers.update(scopeKey(),{events:work.outboundOverages(group,box),expected:boxCoverage.expected});
 }
 let lastSweep=-Infinity;
 function sweepCompletions(){
  const now=Date.now();if(now>=lastSweep&&now-lastSweep<86_400_000)return;
  lastSweep=now;
  void completions.prune().catch(()=>{if(lastSweep===now)lastSweep=-Infinity;});
 }
 sweepCompletions();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sweepCompletions();});
 $('clearCompletionsConfirm').onclick=async()=>{
  const button=$('clearCompletionsConfirm');
  button.disabled=true;
  try{
   if(reinspection.hasEdits()||work.hasManagedWork()||work.hasManagedWork('inventory'))throw Error('Reinspection active');
   await persistence.clear();
   invalidateSelection();
   receiptPicker.refreshCompletionMarks();
   if(inspectionActive())render();
   $('clearCompletionsDialog').close();
   notice(l('이 브라우저의 검수 완료 기록을 지웠어요.','Saved inspection completions were cleared from this browser.'));
  }catch{
   $('clearCompletionsStatus').textContent=l('완료 기록을 지우지 못했어요. 다시 시도해 주세요.','Could not clear saved completions. Try again.');
  }finally{button.disabled=false;}
 };
 $('clearCompletionsLauncher').addEventListener('click',()=>{$('clearCompletionsStatus').textContent='';});
 const persistence=createCartonCompletionController({
  completions,referenceIdentity,workspaceId,work,drafts,inventoryDrafts,l,delivery,
  matchesSelection:s=>matchesSelection(s),usesCorrection:()=>!!reinspection.active(),warn:value=>warn(value),
  onSummaries:()=>receiptPicker.refreshCompletionMarks(),onChange:()=>render(),
  onRun(kind,source,run){
   if(kind!=='outbound'||reinspection.hasEdits('outbound'))return;
   for(const {order,box:b} of work.outboundDrafts()){
    const target=matchingDraftCarton(source.index,order.id,b,order);
    if(!target)continue;
    const prior=drafts.get(order.id,b)?.run;
    if(work.managedLoose(order,b)&&prior)continue;
    if(prior?.referenceId===run.referenceId&&prior.runId===run.runId)continue;
    drafts.queue(target,b,work.draftCheckpoint(target,b),{referenceId:run.referenceId,runId:run.runId});
   }
  },
  onRead(){
   render();
   void reinspection.refresh();
   if(!$('cartonScan').disabled&&matchMedia('(pointer:fine)').matches&&[document.body,$('cartonGroupTitle'),$('cartonInspectionTitle')].includes(document.activeElement))focusStage('cartonScan');
  },
 });
 function correctionRoute(){
  const selected=selection(),accepted=persistence.selectedCompletion()?.archiveDelivery;
  if(!accepted)return null;
  return delivery?.capture(selected.source?.organizationAdmission,selected.mode).routes.find(route=>
   route.provider==='archive-inbox'&&route.destination===accepted.destination&&route.generation===accepted.generation)??null;
 }
 const reinspection=createInventoryReinspection({
  scopeEligible:s=>s.mode==='inventory'&&!persistence.selectedCompletion()?.managedInventory||s.mode==='outbound'&&hasLiveCarton(s.group,s.box)&&
   persistence.selectedCompletion()?.archive?.version===2&&persistence.selectedCompletion()?.evidence?.partial===false,
  allowed:()=>!!correctionRoute()||canReinspectLocal()&&!view()?.organizationAdmission&&!(delivery?.capture()?.routes?.length),
  archiveRoute:correctionRoute,delivery,recoveryAuthority:correctionRecoveryAuthority,
  work,selection,matches:s=>matchesSelection(s),scope:s=>s.group?persistence.checkpointScope(s):null,
  record:persistence.selectedCompletion,confirm:askToConfirm,warn:value=>warn(value),render,verify:persistence.verify,readEffective:completions.inspect,l,
 });
 let selectionVersion=0,reopening=null;
 function connect(kind,file,index,admission){
  if(kind==='outbound')applyOutboundDemand(index,outboundDemand);
  work.connect(kind,file.name,index,kind==='outbound');
  work.reference(kind).organizationAdmission=admission;
  if(kind==='outbound')for(const {order,box:b,state} of [...work.outboundDrafts()]){
   const target=matchingDraftCarton(index,order.id,b,order);
   if(target&&!work.managedLoose(order,b)&&work.moveDraft(order,target,b,state))drafts.queue(target,b,work.draftCheckpoint(target,b));
  }
  persistence.associate(kind,file,work.reference(kind));
 }
 function invalidateSelection(){
  looseUI.close();
  clearInspectionUndo(root);
  sourceTable?.close();
  share.close();
  nextCarton.dismiss();
  paste.close(false);
  pendingCase=null;
  reopening=null;
  selectionVersion++;
  persistence.invalidate();
 }
 function selection(){return {version:selectionVersion,clearGeneration:persistence.generation(),mode,group,box,source:view(),recovery:reopening};}
 const matchesSelection=s=>s.version===selectionVersion&&s.mode===mode&&s.group===group&&s.box===box&&s.source===view()&&inspectionActive();
 let combinedReference=null,outboundDemand=[],loadingDemand=false,searchIntent=0;
 const receiptPicker=createOutboundReceipts($('outboundReceiptHost'),{l,onChoose:select,onDispatch:printDispatch,isComplete:(g,key)=>persistence.isSaved(mode,g,key)});
 let inventoryLocation=null,inventoryReceipt=false,inventoryLocationTried=false;
 let mode=null,group=null,box=null,loading=false,page=0,stage='search',outboundLocationOn=true,inventoryLocationOn=false,scanUnit='each',pendingCase=null;
 const locationMode=()=>root.hidden?null:mode==='outbound'?outboundLocationOn:mode==='inventory'?inventoryLocationOn:null;
 const view=()=>work.reference(mode);
 const searchIndex=()=>view()?.index;
 const rowList=()=>group?work.rows(mode,group,box):[], productReadout=createCartonProductReadout(getProductCatalog);
 let packReference, inventoryPacks;
 function inventoryPack({sku,barcode}) {
  const catalog = getProductCatalog();
  if (!packReference || packReference.sku !== catalog) {
   packReference = {sku:catalog};
   inventoryPacks = catalogCasePacks(catalog,inventoryCaseUnitCount);
  }
  const byBarcode = barcode ? masterInfo(packReference,{kind:'barcode',barcode}) : null;
  if (byBarcode?.conflict || (sku && byBarcode?.sku && codeKey(sku)!==codeKey(byBarcode.sku))) return null;
  return inventoryPacks.get(codeKey(sku||byBarcode?.sku));
 }
 function activePackLock(kind=mode,current=group,target=box){
  if(kind!=='inventory'||!inventoryLocationOn||!current)return null;
  return inventoryPackLock(work.activityEvents(kind,current,target),()=>work.rows(kind,current,target),inventoryPack);
 }
 function blockedByPack(lock,current,target,code){
  if(!lock)return false;
  const match=matchCartonScan(work.effectiveInventoryGroup(current,target),target,code);
  return !match.coverageEligible||!sameInventoryPackProduct(lock.product,match);
 }
 const inspectionActive=()=>!root.hidden&&!!group&&(mode==='inventory'||(stage==='inspection'&&box!==null));
 const inspectionContext=()=>({
  mode,orderId:group.id,externalId:group.external,
  ...(mode==='inventory'?{party:group.id,partyLabel:'Location',work:box===null?'Whole location':'Carton: '+box}:{
   work:'Carton: '+box,party:[...group.stores].join(' / '),partyLabel:'Destination Store',
  }),
  inspectionAt:(mode==='inventory'?persistence.savedFor(view(),group).find(summary=>summary.box===box)?.completedAt:null)??work.latest(mode,group,box)?.at,
  scans:work.printScans(mode,group,box),
  rows:rowList().map(r=>({...r,status:r.conflict?'conflict':r.unregistered?'unexpected':r.actual>r.expected?'excess':r.actual===r.expected?'matched':'short'})),
 });
 const dispatchContext=(g=group)=>({...outboundDispatch(g),fields:dispatchProfile().fields});
 function printDispatch(order){
  const source=view(),version=selectionVersion;
  openDispatch(dispatchContext(order),()=>!root.hidden&&mode==='outbound'&&source===view()&&version===selectionVersion);
 }
 const scopeKey=()=>JSON.stringify([workspaceId,selectionVersion,group?.id,box]);
 const locked=()=>work.locked(mode,group,box);
 const looseHold=()=>!!group&&work.looseHeld(mode,group,box);
 const managedMode=()=>!!group&&(mode==='outbound'?work.managedLoose(group,box):work.inventoryManaged(group,box));
 const managedSettings=()=>mode==='outbound'?work.managedLooseSettings(group,box):work.inventoryManagedSettings(group,box);
 const managedProfile=()=>!!group&&!reinspection.active()&&!view()?.organizationAdmission&&
  (managedMode()||!work.scanCount(mode,group,box)||mode==='outbound')?(managedSettings()||cartonProfile(workspaceId).looseBox):null;
 const innerBoxState=()=>mode==='outbound'?work.innerBoxCounts(group,box):work.inventoryBoxCounts(group,box);
 const completionConflict=()=>persistence.issue()==='completion-conflict';
 const savedMethod=()=>mode==='inventory'?savedInventoryMethod(persistence.savedFor(view(),group)):null;
 const scopeAllowed=()=>{const method=savedMethod();return (!method||method===(box===null?'whole':'box'))&&work.canScan(mode,group,box);};
 function reportAvailable(){
  if(!inspectionActive()||looseHold()||reinspection.active()||completionConflict()||persistence.detailEvicted(selection())||
     (locked()&&persistence.checking()))return false;
  if(mode==='outbound')return true;
  return !persistence.checking()&&!persistence.saving()&&scopeAllowed()&&
   !['invalid','stale','legacy-interpretation'].includes(persistence.issue());
 }
 const warn=value=>{$('cartonFeedback').textContent=value;};
 function canPasteInventory(s){
  return s.mode==='inventory'&&stage==='inspection'&&matchesSelection(s)&&
   s.clearGeneration===persistence.generation()&&!persistence.checking()&&!persistence.saving()&&
   !persistence.issue()&&!persistence.detailEvicted(s)&&scopeAllowed()&&!locked()&&!looseHold()&&!managedProfile()&&!managedMode();
 }
 const paste=attachInventoryScanPaste({$,l,clearScanner,
  capture(){
   const s=selection();
   return canPasteInventory(s)?{...s,target:s.group.id+' · '+(s.box??l('Location 전체','Whole location'))}:null;
  },
  apply(s,rows){
   if(!canPasteInventory(s))return {issue:'scope'};
   if(rows.length+work.scanCount(s.mode,s.group,s.box)>maxCompletionEvents)return {issue:'capacity'};
   const importedAt=Date.now(),pasteId=crypto.randomUUID();
   const result=appendInventoryScanRows(rows,(code,line)=>{
    if(blockedByPack(activePackLock(s.mode,s.group,s.box),s.group,s.box,code))return 'pack-locked';
    return work.scan(s.mode,s.group,s.box,code,importedAt,'each',undefined,{pasteRow:line,pasteId});
   });
   if(result.added)checkpoint();
   return result;
  },
  showResult(message,warning){
   warn('');render();notice(message,warning?'warning':'info');
  },
 });
 function localize(){
  const inventory=mode==='inventory';
  $('cartonTitle').textContent=inventory?l('재고 검색','Inventory search'):l('출고','Outbound');
  $('cartonLocationLabel').hidden=!inventory;
  $('cartonBoxField').hidden=!inventory||!inventoryLocation;
  $('cartonQuery').placeholder=inventory?'Location':l('주문·박스·매장·DAS','Order · Carton · Store · DAS');
  if(inventory)$('cartonQuery').removeAttribute('aria-label');
  else $('cartonQuery').setAttribute('aria-label',l('주문 식별자 · 박스 라벨 · 매장명 · DAS','Order ID, carton label, store or DAS'));
  $('outboundNextLabel').placeholder=l('다음 박스 라벨 스캔','Scan next carton label');
  $('cartonBoxQuery').placeholder=l('박스 라벨 (선택)','Carton label (optional)');
  $('cartonBack').setAttribute('aria-label', inventory?l('재고 검색으로 돌아가기','Back to inventory search'):l('출고 검색으로 돌아가기','Back to outbound search'));
  $('cartonScan').placeholder=l('바코드 또는 SKU','Barcode or SKU');
  const status=combinedStatus.get(mode);
  const messages={
   missing:l('연결한 RAW에 이 작업의 시트가 없어요.','The connected workbook has no sheet for this workflow.'),
   mapping:l('통합 RAW는 연결됐어요. 이 작업의 시트와 열을 지정해 주세요.','The workbook is connected. Select the sheet and columns for this workflow.'),
   invalid:l('이 작업의 시트에서 읽을 수 없는 값이 있어요.','This workflow’s sheet contains values that could not be read.'),
   preserved:l('기존 검수 기록을 유지했어요. 새 RAW로 바꾸려면 시트를 다시 연결하세요.','Existing inspection work was kept. Link the sheet to switch to the new workbook.'),
   empty:l('이 작업의 시트에 검수할 수량이 없어요.','This workflow’s sheet has no quantities to verify.'),
  };
  const connected=!!view()?.name,reason=messages[status];
  const previous=connected&&reason&&status!=='preserved'?l('이전 기준 파일 사용 중','Using previous reference'):'';
  $('cartonSource').textContent=[reason,previous].filter(Boolean).join(' · ')||(!connected&&inventory?l('설정에서 기준 파일을 연결하면 검색할 수 있어요.','Connect a workbook in Settings to search.'):'');
  $('cartonMapButton').hidden=stage!=='search'||!combinedReference||!status||status==='ready';
  $('cartonMapButton').disabled=loading;
  $('outboundReferenceFiles').hidden=inventory||stage!=='search'||root.hidden;
  $('outboundDemandButton').disabled=loading||loadingDemand;
  $('outboundPickingButton').disabled=loading||loadingDemand;
 }
 function make(tag,value,attrs={}){
  const {dataset,...props}=attrs,el=document.createElement(tag);Object.assign(el,props);if(dataset)Object.assign(el.dataset,dataset);if(value!==null)el.textContent=value;return el;
 }
 const referenceImporter=createCartonReferenceImporter({$,l,make,readWorkbook,engine,isEnglish,localizeError});
 let referenceRequest=null,demandRequest=null;
 const exactHeld=token=>matchesSelection(token)&&token.clearGeneration===persistence.generation()&&looseHold()&&innerBoxState().open===token.innerBox;
 async function heldBinding(token){
  if(token.mode==='inventory'){
   const scope=persistence.checkpointScope(token);
   if(!scope||!exactHeld(token))return null;
   const record=await inventoryDrafts.verifiedManaged(scope);
   const local=work.inventoryCheckpoint(token.group,token.box)?.();
   if(!record||!local||!exactHeld(token)||JSON.stringify(record.events)!==JSON.stringify(local.events)||
      JSON.stringify(record.managedInventory)!==JSON.stringify(local.managedInventory))return null;
   return {workId:record.managedInventory.workId,cartonId:token.box??token.group.id,revision:record.revision,referenceRevision:scope.referenceId,innerBox:token.innerBox};
  }
  await drafts.flush();
  if(!exactHeld(token)||drafts.unsaved())return null;
  const saved=drafts.get(token.group.id,token.box);
  if(!saved?.managedLoose||saved.innerOpen!==token.innerBox||saved.historyRecovered)return null;
  const proof=await drafts.readSelected({key:saved.key,revision:saved.revision});
  if(!proof||proof.historyRecovered||!exactHeld(token))return null;
  return {workId:saved.jobId,cartonId:token.box,revision:saved.revision,referenceRevision:saved.run?.referenceId||'saved-carton',innerBox:token.innerBox};
 }
 const makeLooseUI=()=>createManagedLooseUI({document,l,anchor:$('inventoryExceptions'),audio,readProduct:item=>productReadout({...item,result:'unexpected'}),
  async begin(token){const binding=await heldBinding(token);return binding?(token.mode==='inventory'?work.beginInventoryManagedRecheck(token.group,token.box,binding):work.beginManagedRecheck(token.group,token.box,binding)):null;},
  async compare(token,file,signal){
   const binding=await heldBinding(token);
   if(!binding)return l('현재 박스의 저장 상태를 확인할 수 없습니다.','Could not verify the current box checkpoint.');
   const prefs=cartonProfile(workspaceId),catalog=getProductCatalog();
   const {index,savedMapping}=await referenceImporter.read(file,{target:token.mode,rememberedMapping:prefs.mappings[token.mode],productCatalog:catalog,packs:catalogCasePacks(catalog),includeDemand:false,signal});
   const current=signal.aborted?null:await heldBinding(token);
   if(!current||current.revision!==binding.revision)return l('검수 범위가 변경되었습니다.','Inspection scope changed.');
   const target=token.mode==='outbound'?matchingDraftCarton(index,token.group.id,token.box,token.group):index.groups.get(token.group.id);
   if(!target||token.box!==null&&!target.boxes.has(token.box))return l('선택한 RAW에 현재 박스가 없습니다.','Current carton not found in selected RAW.');
   const events=work.activityEvents(token.mode,token.group,token.box);
   const plan=planLooseBoxRecheck({binding,group:target,box:token.box,held:events.filter(e=>e.innerBox===token.innerBox),prior:events.filter(e=>e.innerBox!==token.innerBox)});
   if(!plan)return l('RAW 비교에서 상품 식별이 충돌했습니다.','Product identity conflict in selected RAW.');
   const keep=plan.items.filter(e=>e.action==='keep').length;
   if(token.mode==='inventory'&&localRecovery()&&!view()?.organizationAdmission&&!token.source.recoveryOnly){
    const reference=captureInventoryWorkingReference(target,token.box),original=captureInventoryWorkingReference(token.group,token.box);
    const [before,after]=await Promise.all([inventoryWorkingReferenceDigest(original),inventoryWorkingReferenceDigest(reference)]);
    const candidatePlan=before&&after&&before!==after?work.beginInventoryRawRecheck(token.group,token.box,binding,reference):null;
    const latest=signal.aborted?null:await heldBinding(token);
    if(candidatePlan&&latest?.revision===binding.revision){
     const label=[file.name,savedMapping?.sheet].filter(Boolean).join(' · ');
     return {message:l(label+' · 유지 '+candidatePlan.items.filter(i=>i.action==='keep').length+' / 분리 '+candidatePlan.items.filter(i=>i.action==='separate').length,label+' · Keep '+candidatePlan.items.filter(i=>i.action==='keep').length+' / Separate '+candidatePlan.items.filter(i=>i.action==='separate').length),state:candidatePlan,reference,digests:{before,after}};
    }
   }
   if(token.mode==='outbound'&&localRecovery()&&!view()?.organizationAdmission&&!token.source.recoveryOnly){
    const rows=captureCarton(target,token.box),original=captureCarton(token.group,token.box);
    const [before,after]=await Promise.all([outboundWorkingReferenceDigest(original),outboundWorkingReferenceDigest(rows)]);
    const reference=decodeOutboundScopedReference({version:1,before,after,rows},token.group.id,token.box);
    const candidatePlan=reference?work.beginOutboundRawRecheck(token.group,token.box,binding,reference):null;
    const latest=signal.aborted?null:await heldBinding(token);
    if(candidatePlan&&latest?.revision===binding.revision){
     const label=[file.name,savedMapping?.sheet].filter(Boolean).join(' · ');
     return {message:l(label+' · 유지 '+candidatePlan.items.filter(i=>i.action==='keep').length+' / 분리 '+candidatePlan.items.filter(i=>i.action==='separate').length,label+' · Keep '+candidatePlan.items.filter(i=>i.action==='keep').length+' / Separate '+candidatePlan.items.filter(i=>i.action==='separate').length),state:candidatePlan,reference};
    }
   }
   return l(file.name+' · 유지 '+keep+' / 분리 '+(plan.items.length-keep)+' · 비교 전용, 현재 RAW 변경 없음',file.name+' · Keep '+keep+' / Separate '+(plan.items.length-keep)+' · Comparison only; current RAW unchanged.');
  },
  async commit(token,state,candidate){
   const binding=await heldBinding(token);
   if(!binding||binding.revision!==state.binding.revision)return false;
   if(token.mode==='inventory'){
    const staged=candidate?work.stageInventoryRawRecheck(token.group,token.box,state,binding,candidate.reference,candidate.digests):work.stageInventoryManagedRecheck(token.group,token.box,state,binding),scope=persistence.checkpointScope(token);
    if(!scope||!staged)return false;
    const proof=await inventoryDrafts.commitManagedRecheck(scope,binding.revision,staged,()=>exactHeld(token));
    return !!proof&&exactHeld(token)&&work.applyInventoryManagedRecheck(token.group,token.box,proof)&&!looseHold();
   }
   const staged=candidate?work.stageOutboundRawRecheck(token.group,token.box,state,binding,candidate.reference):work.stageManagedRecheck(token.group,token.box,state,binding);
   if(!staged)return false;
   const proof=await drafts.commitManagedRecheck(token.group,token.box,binding.revision,staged,persistence.run(token.source)?.generation,()=>exactHeld(token));
   return !!proof&&exactHeld(token)&&work.restoreDraft(token.group,token.box,proof)&&!looseHold();
  },
  leave:()=>back(),onReleased:()=>{render();focusStage('cartonScan');}
 });
 // Do not construct a hidden modal or its keyboard controls in unrelated
 // Returns/Inventory sessions.
 let looseController;
 const looseUI={open:(...args)=>(looseController??=makeLooseUI()).open(...args),
  close:()=>looseController?.close(),busy:()=>looseController?.busy()??false};

 async function load(file,references){
  if(loading||!file)return;
  if((mode==='outbound'&&work.hasManagedWork()&&!view()?.recoveryOnly)||(mode==='inventory'&&work.hasManagedWork('inventory'))){notice(l('낱개 박스 검수를 마친 뒤 RAW를 변경하세요.','Finish the loose box inspection before replacing the RAW file.'),'warning');return;}
  if(reinspection.hasEdits()){notice(l('열려 있는 재검수를 먼저 마쳐 주세요.','Finish the open reinspection before replacing this reference.'),'warning');return;}
  const target=mode,previous=view(),version=selectionVersion,prefs=cartonProfile(workspaceId);
  const admit=prefs.beginConnection(),trigger=document.activeElement;
  let retry=false;
  if(target!=='outbound'&&work.hasJobs(target)&&!await askToConfirm(l('이 업무의 기존 검수 기록이 바뀝니다. 새 자료를 연결할까요?','Loading a new reference replaces this mode’s inspection history. Continue?')))return;
  if(loading||target!==mode||previous!==view()||version!==selectionVersion||root.hidden)return;
  const canonical=organizationCartonProfile();
  if(canonical&&(!canonical.admission||work.hasScans(target))){
   notice(l('현재 검수를 마치고 승인된 조직 프로필을 확인해 주세요.','Finish active work and check the approved organization profile.'),'warning');return;
  }
  const productCatalog=references?references.productCatalog:getProductCatalog();
  const controller=new AbortController();
  referenceRequest=controller;
  loading=true;
  localize();
  try{
   const {index,demand,savedMapping}=await referenceImporter.read(file,{
    target,productCatalog,packs:references?.packs??catalogCasePacks(productCatalog),rememberedMapping:canonical?canonical.mappings[target]:prefs.mappings[target],canonical:!!canonical,
    review:!!references,includeDemand:!references,signal:controller.signal,onProgress:p=>{
     if(p.phase==='sheet'&&version===selectionVersion)$('cartonSource').textContent=l('읽는 중 · ','Reading · ')+p.rowsProcessed.toLocaleString();
    },
   });
   if(target==='outbound'&&previous?.recoveryOnly&&work.hasManagedWork()){
    const candidate={index,organizationAdmission:canonical?.admission};
    referenceIdentity.associate(candidate,file,target);
    const reference=await referenceIdentity.reference(candidate);
    for(const {order,box:b} of work.outboundDrafts()){
     if(!work.managedLoose(order,b))continue;
     const saved=drafts.get(order.id,b),matched=matchingDraftCarton(index,order.id,b,order);
     if(!saved?.run||saved.run.referenceId!==reference.referenceId||!matched||
        JSON.stringify(saved.rows)!==JSON.stringify(captureCarton(matched,b)))
      throw Error(l('저장된 검수와 같은 RAW를 연결하세요.','Connect the exact RAW used by the saved inspection.'));
    }
   }
   if(!index.groups.size)throw Error(l('검수할 예정 수량이 없습니다.','There are no positive expected quantities.'));
   if(version!==selectionVersion||target!==mode||previous!==view()||root.hidden)return;
   if(canonical?.admission?.generation!==organizationCartonProfile()?.admission?.generation)return;
   const permission=canonical?'canonical':admit(target,savedMapping);
   if(productCatalog!==getProductCatalog()||(references&&references!==combinedReference)||!permission){
    retry=true;
    throw Error(l('작업이 변경되었습니다. 다시 연결하세요.','Work changed. Connect the source again.'));
   }
   if(demand.length)outboundDemand=demand;
   installReference(target,file,index,canonical?.admission);combinedStatus.set(target,'ready');render();
   if(permission==='save'&&savedMapping)saveCartonMapping(prefs.id,target,savedMapping,workspaceId);
   notice(l('검수 기준 연결 완료','Inspection reference connected'));
  }catch(e){if(!controller.signal.aborted&&e.name!=='AbortError')notice(e.message,'error');}
  finally{
   if(referenceRequest===controller){
    referenceRequest=null;loading=false;
    if(!root.hidden)localize();
    if(retry&&document.activeElement===document.body&&trigger===$('outboundPickingButton')&&trigger.closest('dialog[open]'))
     focusStage(trigger.id);
   }
  }
 }
 const phoneLayout=matchMedia('(max-width: 760px)');
 const inspection=$('cartonInspection'),scanBlock=inspection.querySelector('.carton-overview');
 const coverage=inspection.querySelector('.carton-coverage'),termBar=inspection.querySelector('.beam-term-bar');
 const feedback=$('cartonFeedback');
 function layoutInspection(){
  const compact=stage==='inspection'&&phoneLayout.matches;
  if(compact===inspection.classList.contains('carton-scan-first'))return;
  inspection.classList.toggle('carton-scan-first',compact);
  if(compact&&mode==='outbound')coverage.before(scanBlock,feedback);
  else termBar.after(scanBlock,feedback);
 }
 phoneLayout.addEventListener('change',layoutInspection);
 function focusStage(id){
  $(id)?.focus({preventScroll:true});
 }
 function showInspection(unit='each'){
  stage='inspection';page=0;$('cartonFilter').value='all';scanUnit=unit;warn('');clearScanner();$('cartonScan').value='';render();window.scrollTo(0,0);
  focusStage(matchMedia('(pointer:fine)').matches&&!$('cartonScan').disabled?'cartonScan':'cartonInspectionTitle');
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const panel=$('cartonInspection');panel.classList.remove('beam-entering');void panel.offsetWidth;panel.classList.add('beam-entering');
  }
 }
 const hasLiveCarton=(g,b)=>!!view()?.name&&!view()?.recoveryOnly&&view()?.index.groups.get(g.id)===g&&g.boxes.has(b);
 function verifySelection(){
  if(mode==='outbound'&&!hasLiveCarton(group,box)&&!work.locked(mode,group,box))return;
  void persistence.verify(selection());
 }
 function clearInventoryLookup(){
  inventoryLocation=null;inventoryReceipt=false;inventoryLocationTried=false;$('cartonBoxQuery').value='';
 }
 function submitInventoryLookup(index,query){
  if(!inventoryLocation||document.activeElement!==$('cartonBoxQuery')){
   clearInventoryLookup();
   inventoryLocation=codeKey(query)?inventoryCandidates(index,query,'').selection?.group.id??null:null;
   inventoryLocationTried=true;
   if(inventoryLocation)$('cartonQuery').value=inventoryLocation;
   renderSearch();
   if(inventoryLocation)$('cartonBoxQuery').focus({preventScroll:true});
   return;
  }
  inventoryReceipt=true;
  renderSearch();
  if(!$('outboundReceiptHost').hidden)receiptPicker.focus();
 }
 function installReference(kind,file,index,admission){
  const active=mode===kind&&group&&stage==='inspection'&&kind==='outbound'?{group,box,scanUnit}:null;
  connect(kind,file,index,admission);
  if(mode!==kind)return;
  invalidateSelection();
  if(active){
   const matched=matchingDraftCarton(index,active.group.id,active.box,active.group);
   const draft=drafts.get(active.group.id,active.box);
   group=matched||(draft&&draftCarton(draft))||active.group;
   box=active.box;scanUnit=active.scanUnit;
   if(scanUnit==='case'&&!cartonCaseOptions(work.effectiveOutboundGroup(group,box),box).editable)scanUnit='each';
   verifySelection();return;
  }
  group=null;box=null;stage='search';clearInventoryLookup();$('cartonQuery').value='';
 }
 async function select(g,boxMatch,next=null,recovery=null){
  if(looseUI.busy())return;
  if(mode==='outbound'&&(!boxMatch||!g.boxes.has(boxMatch)))return;
  flushDrafts();
  if(!next)invalidateSelection();
  const version=selectionVersion;
  if(mode==='outbound'){
   const source=view(),intent=searchIntent;
   const current=()=>intent===searchIntent&&version===selectionVersion&&!root.hidden&&mode==='outbound'&&(next?stage==='inspection'&&next.active():stage==='search')&&view()===source;
   if(!work.outboundActionCapture(g,boxMatch)&&!work.latest('outbound',g,boxMatch)&&!work.locked('outbound',g,boxMatch)){
    try{
     if(!await drafts.load()||!current())return;
     const saved=await drafts.resolve(g.id,boxMatch);
     if(!current())return;
     if(saved?.recoveryBinding&&(!source?.organizationAdmission||
        archiveRecoveryBinding(source.organizationAdmission,'outbound')!==saved.recoveryBinding)){
      notice(l('이 검수의 조직 연결을 확인한 뒤 다시 열어 주세요.','Reconnect the organization for this inspection, then reopen it.'),'warning');
      return;
     }
     if(saved&&matchingDraftCarton(source?.index,g.id,boxMatch,{external:saved.rows[0]?.external})===g){
      if(saved.managedLoose&&JSON.stringify(saved.rows)!==JSON.stringify(captureCarton(g,boxMatch))){
       notice(l('이 낱개 박스는 다른 RAW에 저장되어 있습니다. 저장된 작업을 복구하세요.','This loose box was saved against a different RAW. Restore the saved work first.'),'warning');return;
      }
      if(!work.restoreDraft(g,boxMatch,saved)){
       notice(l('미완료 검수를 읽을 수 없어요.','The unfinished inspection could not be read.'),'warning');return;
      }
      drafts.claim(saved);
      if(saved.historyRecovered)notice(l('실물 수량을 복구했어요. 확인 가능한 작업 이력만 유지돼요.',
       'Your counts were restored. Only verified action history was kept.'),'warning');
     }
    }catch{
     if(current())notice(l('미완료 기록의 상태를 확인할 수 없어요.','The unfinished inspection could not be verified.'),'warning');
     return;
    }
   }
   if(!current())return;
   if(next){next.advance();invalidateSelection();}
   $('outboundOrderCoverage').open=false;
   $('cartonHistoryPanel').open=true;
  }
  group=g;box=boxMatch??null;reopening=recovery;
  verifySelection();
  showInspection();
  return true;
 }
 const nextCarton=bindNextCarton({$,l,resolve:label=>exactOutboundCarton(searchIndex(),label),openInspection:select,onSearch:()=>{back();focusStage('cartonQuery');}});
 // Keep shortcuts only for this tab's actual work and its exact loaded reference.
 const recentScopes=new Map();
 function rememberRecentScope(){
  if(!inspectionActive())return;
  const last=work.latest(mode,group,box),summary=persistence.selectedCompletion();
  const timestamp=last?.at??summary?.completedAt;
  const at=typeof timestamp==='number'?timestamp:Date.parse(timestamp);
  if(!Number.isFinite(at))return;
  const key=JSON.stringify([mode,group.id,box]), source=work.reference(mode);
  recentScopes.delete(key);
  recentScopes.set(key,{kind:mode,group:group.id,box,at,source,
   title:mode==='inventory'?group.id:([...group.stores].join(' / ')||group.id),detail:box||''});
  if(recentScopes.size>12)recentScopes.delete(recentScopes.keys().next().value);
 }
 function back(){
  flushDrafts();
  rememberRecentScope();
  if(stage==='inspection'){
   const previousGroup=group,previousBox=box;
   invalidateSelection();group=null;box=null;stage='search';page=0;clearScanner();warn('');$('cartonScan').value='';render();
   if(mode==='outbound'&&hasLiveCarton(previousGroup,previousBox))receiptPicker.openCartons(previousGroup,{focus:false});
   window.scrollTo(0,0);
   receiptPicker.resume(mode==='inventory'?previousBox:null);
   if(mode==='inventory'&&!$('outboundReceiptHost').contains(document.activeElement))
    focusStage(matchMedia('(pointer:fine)').matches?'cartonQuery':'cartonTitle');
   return;
  }
  if(mode==='outbound')searchIntent++;
  if(receiptPicker.back())return;
  showHome();
 }
 function renderSearch(){
  const value=$('cartonQuery').value.trim(),i=searchIndex(),outbound=mode==='outbound';
  const note=$('cartonSearchNote'),label=outbound?'':codeKey($('cartonBoxQuery').value);
  if(!outbound){
   $('cartonBoxField').hidden=!inventoryLocation;
   root.dataset.lookup=inventoryLocation?'carton':'location';
   const result=i&&inventoryReceipt&&inventoryLocation?inventoryCandidates(i,inventoryLocation,label):null;
   const browse=!value&&!inventoryLocation&&!inventoryLocationTried;
   receiptPicker.update(browse||result?i:null,browse?'':JSON.stringify([inventoryLocation,label]),result,{mode});
   const matches=result?.cartons.get(result.groups[0])?.length??0;
   const invalid=inventoryLocationTried&&!inventoryLocation;
   note.hidden=!invalid&&(!result||!label);
   note.textContent=invalid?l('Location 한 곳을 특정할 수 있도록 코드를 입력해 주세요.','Enter a code that identifies one location.'):
    matches?l(`일치하는 박스 ${matches}개`,`${matches} matching ${matches===1?'carton':'cartons'}`):
    l('일치하는 박스가 없어요. Location과 박스 라벨을 확인하세요.','No matching cartons. Check the location and carton label.');
   return;
  }
  const result=i?outboundCandidates(i,value):null;
  const key=value;
  note.hidden=!i||!!result?.groups.length||!key;
  receiptPicker.update(i,key,result,{mode,das:result?.exactBatch===true});
  note.textContent=!i?'':
    !value?l('매장 파일을 열거나 주문·박스 라벨을 검색하세요.','Open a store folder or search for an order or carton label.'):
    result.groups.length?l('파일을 열어 출고 주문을 선택하세요.','Open the folder and choose an outbound order.'):l('일치하는 출고 주문이 없어요.','No matching outbound orders.');

 }
 function render({liveScan=false}={}){
  localize();
  syncLocation();
  const outbound=mode==='outbound',panel=$('cartonInspection');
  const ready=!!group&&(outbound?stage==='inspection'&&box!==null:true);
  root.dataset.mode=mode;root.dataset.stage=stage;root.dataset.referenced=String(!!view());
  layoutInspection();
  $('cartonFind').hidden=stage!=='search';
  $('cartonBack').hidden=stage!=='inspection';
  $('beamWorkStatus').hidden=stage==='inspection';
  $('cartonSearchButton').disabled=$('cartonBoxQuery').disabled=$('cartonQuery').disabled=!view()?.name;
  if(!$('cartonFind').hidden)renderSearch();
  $('cartonSheet').hidden=!group;
  $('cartonOrder').hidden=!group||!outbound;
  $('cartonOrderMeta').hidden=!outbound;
  panel.hidden=!ready;
  if(!ready)sourceTable?.update();
  paste.update(ready&&!outbound,ready&&!outbound&&canPasteInventory(selection()));
  updateInspectionContext(document,{view:'carton',key:ready?JSON.stringify([mode,group.id,box]):'',label:outbound?(group?.external||group?.id||''):l('Location 정보','Location details'),title:group?.id,outbound,rows:outbound?[]:[[l('검수 범위','Inspection scope'),box??l('Location 전체','Whole location')]]});
  drawOutboundShipment(document,ready&&outbound?group:null,box,l);
  if(!ready||!outbound)showOutboundOverage();
  if(!ready)refreshOutboundScopeInfo(document,'',outbound);
  if(!group)return;
  $('cartonGroupTitle').textContent=group.external||group.id;
  const details=$('cartonOrderDetails');
  details.hidden=!outbound;
  if(outbound){
   details.textContent=[!hasLiveCarton(group,box)?l('저장된 피킹 자료','Saved picking data'):'',group.das?'DAS · '+group.das:'',group.external&&group.external!==group.id?group.id:'',[...group.countries].join(' / ')].filter(Boolean).join(' · ');
   if(hasLiveCarton(group,box)&&group.pickingIncomplete)details.append(document.createElement('br'),l('피킹 미완료 자료','Picking export is incomplete'));
  }
  const verifying=persistence.checking();
  $('outboundOrderCoverage').hidden=!outbound||!ready;
  $('outboundOrderBreakdown').hidden=verifying;
  $('cartonPercent').hidden=!outbound;
  if(!ready||!outbound)markers.update(null,{events:[],expected:0});
  if(!ready){pins.update('',[]);paintInventoryExceptions($);paintInspectionCount($('cartonInspectionCount'),null,null,isEnglish(),{widget:actions});return;}
  sourceTable?.update();
  const rows=rowList(),p=inspectionCoverage(rows);
  paintInspectionCount($('cartonResultsUnits'),p.covered,p.expected,isEnglish(),{excess:p.excess,results:true});
  const pct=p.percent===null?'—':p.percent+'%';
  const coveredText=p.covered.toLocaleString()+' / '+p.expected.toLocaleString()+' EA · '+pct;
  const report=[
   p.remaining?l(p.remaining.toLocaleString()+'개 남음',p.remaining.toLocaleString()+' remaining'):'',
   p.excess?l(p.excess.toLocaleString()+'개 초과',p.excess.toLocaleString()+' excess'):'',
   p.needsReview?l('확인 필요','Review needed'):'',
   p.complete?l(persistence.isSaved(mode,group,box)?'검수 완료':locked()?'현재 탭 기록':'수량 일치 · 완료 대기',persistence.isSaved(mode,group,box)?'Complete':locked()?'Scans in this tab':'Ready to confirm'):'',
  ].filter(Boolean).join(' · ');
  $('cartonCoverageLabel').textContent=box===null?l('Location 전체 진행','Location progress'):l('박스 전체 진행','Carton progress');
  if(outbound){drawOutboundProgress(p,rows);showOutboundOverage(p.excess?rows:undefined);}
  else{
   $('cartonCount').textContent=coveredText;
   $('cartonCoverageDetails').textContent=report;
   const meter=$('cartonMeter');meter.max=p.expected||1;meter.value=p.covered;meter.dataset.phase=p.phase;
   meter.setAttribute('aria-valuetext',[coveredText,report].filter(Boolean).join(' · '));
  }
  $('cartonCurrent').textContent=box??l('Location 전체','Whole location');
  const completed=p.complete&&locked()&&persistence.isSaved(mode,group,box);
  const coverage=coverageReadout(p,isEnglish());
  paintInspectionCapsule($('cartonScopeCapsule'),coverage,p.phase,{completed});
  $('cartonPrimaryActions').style.setProperty('--action-widget-coverage',String(coverage.fill)+'%');
  $('cartonInspectionTitle').textContent=outbound?([...group.stores].filter(Boolean).join(' / ')||group.external||group.id):group.id;
  paintInspectionIdentity($('cartonInspectorIdentity'),$('cartonInspectionTitle').textContent,box??l('Location 전체','Whole location'));
  const verificationPlan=$('cartonVerificationPlan'),plan=outbound?cartonVerificationPlan(work.effectiveOutboundGroup(group,box),box):null;
  verificationPlan.hidden=!plan||!(plan.eachUnits||plan.caseCount);
  if(!verificationPlan.hidden)verificationPlan.textContent=l('자료상 검수 단위','Planned verification unit')+' · '+[
   plan.eachUnits?l('낱개 '+plan.eachUnits+' EA','Each '+plan.eachUnits+' EA'):'',
   plan.caseCount?l('제품 박스 '+plan.caseCount+'개 ('+plan.caseUnits+' EA)',plan.caseCount+' product cases ('+plan.caseUnits+' EA)'):'',
   plan.unspecifiedUnits?l('미지정 '+plan.unspecifiedUnits+' EA','Unspecified '+plan.unspecifiedUnits+' EA'):'',
  ].filter(Boolean).join(' · ');

  refreshOutboundScopeInfo(document,scopeKey(),outbound);
  const last=productReadout(work.latest(mode,group,box));
  const recentSize=wideRecent.matches?desktopRecentSize:5;
  const scans=work.recent(mode,group,box,Math.max(scanSequenceSize,recentSize)).reverse(),scanTotal=work.scanCount(mode,group,box),rail=$('cartonScanSequence');
  const paintReadout=preview=>renderCartonReadout({$,l,last:preview?productReadout(preview.entry):last,
   preview,ordinal:preview?.number??scanSequenceOrdinal(rail),showLocations:locationMode()===true,drawCartonPickingLocation,quantityLabel,english:isEnglish(),inventoryPack:outbound?null:inventoryPack});
  const method=savedMethod(),allowed=scopeAllowed(),saving=persistence.saving()||reinspection.busy();
  const issue=persistence.issue()||(!verifying&&persistence.detailEvicted(selection())?'detail-unavailable':null);
  paintInventoryExceptions($,verifying||issue||!allowed?null:p,rows);
  if(looseHold()&&!verifying&&!saving){
   const selected=selection(),open=innerBoxState().open;
   looseUI.open({...selected,key:scopeKey(),innerBox:open},work.activityEvents(mode,group,box).filter(event=>event.innerBox===open).length);
  }
  paintInspectionCount($('cartonInspectionCount'),verifying||issue||!allowed?null:p.covered,p.expected,isEnglish(),{excess:p.excess,widget:actions});
  const discrepant=rows.some(r=>r.conflict||r.expected!==r.actual);
  root.dataset.persistence=verifying?'reading':saving?'saving':issue||'idle';
  const draftBlocked=['draft-method-conflict','draft-invalid','draft-unauthorized'].includes(issue)||!!reinspection.active()?.conflict;
  for(const id of ['cartonScan','cartonAdd'])$(id).disabled=!allowed||locked()||looseHold()||verifying||saving||draftBlocked;
  $('cartonUndo').disabled=!allowed||locked()||looseHold()||!last||!!pendingCase||verifying||saving;
  const finish=$('cartonFinish');
  const finishKo=discrepant?'실물 확인 완료':'검수 완료',finishEn=discrepant?'Confirm physical count':'Finish inspection';
  if(finish.dataset.ko!==finishKo){finish.dataset.ko=finishKo;finish.dataset.en=finishEn;}
  const finishLabel=l(finishKo,finishEn);
  if(finish.textContent!==finishLabel)finish.textContent=finishLabel;
  finish.disabled=!allowed||locked()||looseHold()||!last||!!pendingCase||(outbound&&!work.managedLoose(group,box)&&!!work.innerBoxCounts(group,box).open)||verifying||saving||draftBlocked||(issue==='stale'||issue==='completion-conflict'||issue==='legacy-interpretation')||(outbound&&!hasLiveCarton(group,box));
  renderScanMode(outbound);

  $('cartonLabelTrigger').hidden=!outbound;
  $('cartonLabelTrigger').disabled=issue==='completion-conflict'||issue==='detail-unavailable'||(locked()&&verifying);
  $('cartonReport').disabled=!reportAvailable();
  const repair=reinspection.control();
  $('inventoryReinspect').hidden=!repair;
  $('cartonFinish').hidden=!!repair;
  if(repair){$('inventoryReinspect').textContent=repair.label;$('inventoryReinspect').disabled=repair.busy||verifying;}
  if(method==='conflict')warn(l('저장된 실사 방식이 충돌합니다. 이 Location의 기록은 읽기 전용입니다.','Saved counting methods conflict. This Location is read-only.'));
  else if(!allowed)warn(method?l('이 Location은 이미 다른 실사 방식으로 완료했어요.','This Location was completed using the other counting method.'):
   l('중복 집계를 막기 위해 먼저 시작한 실사 방식에서만 입력할 수 있어요. 그 스캔을 모두 취소하면 방식을 바꿀 수 있어요.','To prevent double counting, use the counting method already started. Undo its scans to switch methods.'));
  else if(issue==='draft-method-conflict')warn(l('다른 방식으로 시작한 미완료 실사가 있어요. 해당 Location 전체 또는 박스 검수를 다시 열어 주세요.','Unfinished work uses another counting method. Reopen the whole location or the carton you started.'));
  else if(issue==='draft-invalid')warn(l('미완료 실사 기록을 읽지 못했어요. 이 범위를 다시 선택해 주세요.','Could not read the unfinished count. Select this scope again to retry.'));
  else if(issue==='draft-unauthorized')warn(l('이 실사의 조직 연결을 확인한 뒤 다시 열어 주세요.','Reconnect the organization for this count, then reopen it.'));
  else if(issue==='detail-unavailable')warn(l('저장된 검수 기록을 열 수 없어요. 이 범위를 다시 선택해 주세요.','Could not open saved inspection details. Select this scope again to retry.'));
  else if(locked())warn(persistence.isSaved(mode,group,box)?(discrepant?l('실물 확인 완료 · 차이 처리 필요','Physical count confirmed · discrepancies unresolved'):l('검수를 완료했어요.','Inspection complete.')):l('현재 탭의 검수 기록을 표시하고 있어요.','Showing inspection scans from this tab.'));
  else if(issue==='completion-conflict')warn(l('다른 창의 완료 기록과 현재 입력이 달라요. 현재 입력은 미완료로 유지됩니다.','The saved completion differs from these inputs. Your inputs remain unfinished.'));
  else if(issue==='legacy-interpretation')warn(l('이전 완료 기록의 FULL 해석을 확인할 수 없어요. 새 검수 회차를 시작하면 이전 기록은 보존됩니다.','The earlier FULL interpretation could not be verified. Start a new run to keep the earlier record.'));
  else if(issue==='invalid')warn(l('저장된 완료 기록을 확인할 수 없어요.','The saved completion could not be verified.'));
  else if(issue==='stale')warn(l('다른 창에서 검수 회차를 변경했어요. 다시 연결하면 현재 회차를 열 수 있어요.','The inspection run changed in another tab. Reconnect to open the active run.'));
  else if(issue==='unavailable')warn(l('완료 상태 저장소에 연결할 수 없어요.','Completion storage is unavailable.'));
  $('recentScanLabelCarton').textContent=l('최근 입력 '+recentSize+'건','Last '+recentSize+' scans');
  const drawRows=(recent,target,size=recentSize)=>renderCartonHistory({$,l,make,events:recent.map(productReadout),renderActivity,recentSize:size,target,
   outbound,managedLoose:managedMode(),groupUnits:n=>work.innerBoxUnitCount(group,box,n,mode),editable:!$('cartonScan').disabled,pendingCase:target?null:pendingCase,innerNumber,onCaseEdit:editCaseHistory,
   retainKey:!target&&wideRecent.matches?[key,l('ko','en')].join(':'):null});
  const {over,unknown}=activeExceptionKeys(rows),key=scopeKey();
  const candidates=!verifying&&!issue&&allowed&&(over.size||unknown.size)
   ?indexExceptions(work.activityEvents(mode,group,box),e=>e.result==='excess'?'excess':e.result==='unexpected'?'unknown':null):[];
  const pinned=candidates.filter(({event,kind})=>kind==='excess'?over.has(event.key):unknown.has('unknown:'+event.value));
  const omit=pins.update(key,pinned,{project:items=>items,draw:(surface,items,size)=>drawRows(items,surface,size),
   latest:scanTotal,total:scanTotal,onPreview:paintReadout});
  if(!liveScan)sizeRecentHistory();
  renderScanSequence(rail,scans.map(e=>e.result==='unexpected'?'unknown':e.result),scanTotal,isEnglish(),
   {records:scans,scope:key,onPreview:paintReadout,drawRows,recentSize,omit,scrollViewport:wideRecent.matches?history:null,deferRows:liveScan});
  paintReadout(scanSequencePreview(rail));
  const effective=work.effectiveInventoryGroup(group,box),planned=outbound?null:box===null?effective.totals:effective.boxes.get(box);
  page=renderCartonResults({$,l,make,rows,page,planned,box,productReadout,showLocations:locationMode()===true,locationFor});
 }
 function editCaseHistory(cell,event){
  const input=make('input',null,{type:'text',inputMode:'numeric',enterKeyHint:'done',autocomplete:'off',className:'case-edit-input',ariaLabel:l('박스당 수량','Units per case')});
  const pending=pendingCase,selectionAtOpen=selection(),burst=createRoutedScannerBurst();
  const editClock=createScanEventClock(()=>window.performance.now());
  const cancel=event?null:make('button',l('취소','Cancel'),{type:'button',className:'case-edit-cancel'});
  input.value=event?String(event.qty):'';
  input.placeholder=l('수량','Units');
  let done=false;
  function close(focus){
   done=true;
   if(!event)pendingCase=null;
   render();if(focus)focusStage('cartonScan');
  }
  function save(focus){
   if(done||!matchesSelection(selectionAtOpen)||$('cartonScan').disabled)return;
   const quantity=cartonCaseUnitCount(input.value);
   if(!quantity){
    input.setAttribute('aria-invalid','true');return;
   }
   const result=event?work.reviseCaseUnits(group,box,event.id,quantity):
    work.scan('outbound',group,box,pending.value,pending.at,'case',quantity,pending.inputSource);
   if(!result||['wrong-unit','conflict','case-size'].includes(result)){
    warn(l('수량을 변경하지 못했어요. 검수 수량은 그대로예요.','Could not change the quantity. Counts are unchanged.'));return;
   }
   checkpoint();warn('');close(focus);
  }
  const rejectBarcode=()=>{
   burst.clear();input.value=event?String(event.qty):'';
   warn(l('수정란에는 수량만 입력하세요.','Enter the quantity here, not a barcode.'));
  };
  input.addEventListener('beam-interrupted-edit-scan',rejectBarcode);
  input.oninput=()=>input.removeAttribute('aria-invalid');
  input.onkeydown=e=>{
   if(e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.repeat){burst.cancel();return;}
   const tick=editClock.read(e,burst.discontinue);
   const decision=burst.consume(e.key==='Tab'?'Enter':e.key,tick.now,{reliable:tick.reliable});
   if((e.key==='Enter'||e.key==='Tab')&&(decision.value||decision.interrupted)){
    e.preventDefault();rejectBarcode();return;
   }
   if(e.key==='Escape'){e.preventDefault();close(true);}
   if(e.key==='Enter'){e.preventDefault();save(true);}
  };
  input.onblur=()=>{
   if(done||!input.isConnected||!event)return;
   if(burst.plausible()){rejectBarcode();close(false);return;}
   if(input.value!==String(event.qty))save(false);else close(false);
  };
  cell.replaceChildren(input);
  if(cancel){cancel.onclick=()=>close(true);cell.append(cancel);}
  $('cartonHistoryPanel').open=true;input.focus();input.select();
 }
 const innerNumber=number=>String(number).padStart(2,'0');
 function renderScanMode(outbound){
  const {editable}=outbound?cartonCaseOptions(work.effectiveOutboundGroup(group,box),box):{editable:!!managedProfile()||managedMode()};
  const last=work.latest(mode,group,box),lastUnits=scanUnit==='case'&&last?.unit==='case'?last.qty:null;
  const scanner=$('cartonScan'),inner=innerBoxState();
  const total=inner.full+inner.grouped;
  const innerCount=$('cartonInnerBoxCount');innerCount.hidden=!outbound||work.managedLoose(group,box)||!(total||inner.open);
  innerCount.textContent=outbound&&(!innerCount.hidden)?(l('작은 박스 '+total+'개 · FULL '+inner.full+' + 낱개 묶음 '+inner.grouped,'Inner boxes '+total+' · Full '+inner.full+' + grouped '+inner.grouped)+(inner.open?l(' · '+innerNumber(inner.open)+' 열림 · ]로 닫기',' · '+innerNumber(inner.open)+' open · scan ] to close'):'')):'';
  $('cartonScanModes').hidden=!outbound&&!editable;
  $('cartonScanEach').disabled=scanner.disabled||!!pendingCase;
  $('cartonScanCase').disabled=scanner.disabled||!editable||!!pendingCase||!!inner.open&&!managedMode()||!outbound&&!!activePackLock();
  $('cartonScanEach').setAttribute('aria-pressed',String(scanUnit==='each'));
  $('cartonScanCase').setAttribute('aria-pressed',String(scanUnit==='case'));
  const units=$('cartonScanUnitNote');
  units.hidden=!lastUnits;
  units.textContent=lastUnits?l('박스당 수량 · '+lastUnits+' EA','Units per case · '+lastUnits+' EA'):'';
  scanner.placeholder=scanUnit==='case'?l('박스·상품 바코드 / SKU','Case or item barcode / SKU'):l('바코드 또는 SKU','Barcode or SKU');
  scanner.setAttribute('aria-label',scanner.placeholder);
 }
 function add(value, inputSource){
  if(sourceTable?.entering())return false;
  const field=$('cartonScan');
  if(!inspectionActive()||field.disabled||confirmationOpen(document)||nextCarton.active())return;
  const shape=inspectScanShape(value,200),code=codeKey(value);
  if(shape==='invalid'){
   flashScanFormat(field,true);
   warn(l('바코드 또는 SKU 형식을 확인해 주세요.','Check the barcode or SKU format.'));return;
  }
  if(!code)return;
  const effective=mode==='inventory'?work.effectiveInventoryGroup(group,box):work.effectiveOutboundGroup(group,box);
  const preferences=managedProfile(),loose=scanUnit==='each'?preferences:null;
  if(loose&&code===loose.command){
   if(activePackLock()){field.value='';flashScanFormat(field,true);audio('conflict');warn(l('현재 묶음을 먼저 완료하세요.','Finish the current pack group first.'));return;}
   const product=matchCartonScan(effective,box,code),known=(getProductCatalog()||[]).some(row=>[row.sku,row.barcode,row.caseBarcode].some(value=>codeKey(value)===code));
   const occupied=known||product.status!=='unexpected'||view()?.index.boxes.has(code)||view()?.index.groups.has(code)||
    [...view().index.groups.values()].some(g=>[...g.totals.values()].some(r=>[r.sku,r.barcode,r.caseInput?.code,r.verification?.caseBarcode].some(v=>v===code)));
   if(occupied){flashScanFormat(field,true);audio('conflict');warn(l('다음 박스 바코드가 상품 또는 박스 코드와 같습니다.','Next box barcode conflicts with a product or carton code.'));return;}
   if(mode==='inventory'){
    if(!innerBoxState().open?work.startInventoryLoose(group,box,loose):work.nextInventoryLoose(group,box))checkpoint();
   }else if(!work.managedLoose(group,box)){
    if(work.startManagedLoose(group,box,loose))checkpoint();
   }else if(work.nextManagedLoose(group,box))checkpoint();
   field.value='';render();return;
  }
  if(isInnerBoxCommand(code)&&mode!=='outbound'){field.value='';return;}
  if(pendingCase){warn(l('최근 입력에서 대기 중인 스캔의 수량을 먼저 입력하세요.','Enter the pending scan quantity in Recent inputs first.'));return;}
  if(isInnerBoxCommand(code)){
   if(mode==='outbound'&&work.managedLoose(group,box)){field.value='';return;}
   flashScanFormat(field,false);
   $('cartonScan').value='';
   if(scanUnit!=='each'){warn(l('작은 박스는 낱개 모드에서 열고 닫아요.','Open or close inner boxes in Each mode.'));return;}
   const state=work.innerBoxCommand(group,box,code);
   if(state==='opened'||state==='closed')checkpoint();
   render();
   warn(state==='already-open'?l('이미 열려 있어요. ]로 먼저 닫아 주세요.','An inner box is already open. Scan ] to close it.'):
    state==='not-open'?l('열린 작은 박스가 없어요. [로 열 수 있어요.','No inner box is open. Scan [ to open one.'):'');
   return;
  }
  const packLock=activePackLock();
  if(packLock&&scanUnit==='case'||blockedByPack(packLock,group,box,code)){
   field.value='';flashScanFormat(field,true);audio('conflict');
   const item=packLock.product.sku||packLock.product.barcode||packLock.product.value,n=packLock.remaining.toLocaleString();
   warn(l(item+' · 현재 묶음 '+n+'개를 먼저 스캔해 주세요.',item+' · Scan '+n+' more for the current group first.'));
   if(matchMedia('(pointer:fine)').matches)focusStage('cartonScan');
   return;
  }
  let fullQuantity;
  if(mode==='inventory'&&preferences){
   if(scanUnit==='case'){
    const candidate=matchCartonScan(effective,box,code),size=inventoryPack(candidate);
    if(!candidate.coverageEligible||!Number.isSafeInteger(size)||size<2){field.value='';flashScanFormat(field,true);audio('conflict');warn(l('확인된 입수단위가 있는 상품을 스캔하세요.','Scan an item with a verified units-per-case value.'));return;}
    fullQuantity=size;
   }
   if(!work.startInventoryManaged(group,box,preferences)){field.value='';flashScanFormat(field,true);audio('conflict');warn(l('현재 작업은 기존 방식으로 검수하세요.','Continue this existing inspection in its original mode.'));return;}
  }
  if(loose&&!innerBoxState().open){
   const match=matchCartonScan(effective,box,code);
   const row=(box===null?effective.totals:effective.boxes.get(box))?.get(match.key),size=mode==='inventory'?inventoryPack(match):row?.verification?.unitsPerCase||row?.catalogPack;
   if(match.status==='unexpected'||match.key!=null&&(!size||row.expected%size!==0)){
    if(!(mode==='inventory'?work.startInventoryLoose(group,box,loose):work.startManagedLoose(group,box,loose))){flashScanFormat(field,true);audio('conflict');warn(l('낱개 박스 기록을 시작하지 못했습니다.','Could not start the loose box record.'));return;}
   }
  }
  const result=work.scan(mode,group,box,value,undefined,scanUnit,fullQuantity,inputSource);
  if(mode==='outbound'&&scanUnit==='case'&&(result==='case-size'||result==='wrong-unit')){
   const item=matchCartonScan(effective,box,code,0,'case',1);
   if(item.key){
    pendingCase={value:code,item,at:Date.now(),inputSource};$('cartonScan').value='';$('cartonHistoryPanel').open=true;render();
    warn(l('최근 입력에서 박스당 수량을 입력하면 기록돼요.','Enter the units per case in Recent inputs to record this scan.'));
    return;
   }
  }
  if(result==='managed-capacity'){flashScanFormat(field,true);audio('conflict');field.value='';warn(l('작업 이력 한도에 도달했습니다. 현재 검수를 완료하세요.','Action history limit reached. Finish the current inspection.'));return;}
  if(result==='case-size'||result==='wrong-unit'){
   flashScanFormat(field,shape==='symbols');
   $('cartonScan').value='';
   warn(scanUnit==='case'?l('이 박스의 상품 바코드 또는 SKU를 확인해 주세요. 수량은 그대로예요.','Check the barcode or SKU for this carton. Counts are unchanged.'):
    l('제품 박스 바코드예요. FULL 박스 모드로 바꿔 주세요.','This is a case barcode. Switch to Full case mode.'));
   return;
  }
  if(result==='conflict'){audio('conflict');warn(l('여러 품목과 일치합니다. 상품 바코드를 확인하세요.','Code matches multiple products. Check the product barcode.'));return;}
  if(!result)return;
  flashScanFormat(field,shape==='symbols'&&result==='unexpected');
  audio(result==='unexpected'?'unknown':result);
  checkpoint();$('cartonScan').value='';render({liveScan:wideRecent.matches&&!pendingCase});
  if(result==='accepted')sourceTable?.accepted(work.latest(mode,group,box));
  warn(result==='unexpected'?l('이 범위에 예정되지 않은 상품이에요.','Not expected in this scope.'):result==='excess'&&mode!=='outbound'?l('예정 수량 초과','Over expected quantity'):'');
  return true;
 }
 $('cartonSearchForm').onsubmit=e=>{
  e.preventDefault();
  const query=$('cartonQuery').value,index=searchIndex();
  if(!index||stage!=='search')return;
  if(mode==='outbound'){
   searchIntent++;
   const result=outboundCandidates(index,query);
   if(result.exact&&result.carton)select(result.exact,result.carton);
   else if(result.openOrder)receiptPicker.openCartons(result.exact,{expand:true});
   else if(result.groups.length||!query.trim()) receiptPicker.focus();
   else renderSearch();
   return;
  }
  submitInventoryLookup(index,query);
 };
 $('cartonBack').onclick=back;
 $('cartonDispatch').onclick=()=>{if(mode==='outbound'&&group)printDispatch(group);};
 $('cartonSearchForm').onkeydown=e=>{
  if(mode==='inventory'&&e.key==='Enter'&&(e.repeat||e.isComposing||e.keyCode===229)){e.preventDefault();return;}
  if(e.key==='ArrowDown'&&!e.isComposing&&e.keyCode!==229&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();receiptPicker.focus();}
 };
 $('cartonQuery').oninput=()=>{
  if(mode==='outbound'&&stage==='search')searchIntent++;
  if(mode==='inventory')clearInventoryLookup();
  renderSearch();
 };
 $('cartonBoxQuery').oninput=()=>{inventoryReceipt=false;renderSearch();};
 document.addEventListener('keydown',event=>{
  if(event.code!=='KeyB'||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.repeat||
     event.isComposing||event.keyCode===229||event.defaultPrevented||(mode!=='outbound'&&!managedProfile()&&!managedMode())||
     !inspectionActive()||pendingCase||document.querySelector('dialog:modal'))return;
  const field=$('cartonScan'), target=event.target;
  if(field.disabled||field.value||!(target===field||target===document.body||
     root.contains(target)&&!target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])')))return;
  const button=$(scanUnit==='case'?'cartonScanEach':'cartonScanCase');
  if(button.disabled||button.hidden)return;
  event.preventDefault();button.click();
 });
 for(const [id,unit] of [['cartonScanEach','each'],['cartonScanCase','case']]){
  $(id).onclick=()=>{
   if($(id).disabled||!inspectionActive()||scanUnit===unit)return;
   scanUnit=unit;
   if(work.draftCheckpoint(group,box))checkpoint();
   clearScanner();$('cartonScan').value='';warn('');render();
   if(matchMedia('(pointer:fine)').matches)focusStage('cartonScan');
  };
 }
 $('cartonScanForm').onsubmit=e=>{e.preventDefault();add($('cartonScan').value);};
 attachMobileCamera({field:$('cartonScan'),l,unlockAudio,focusFrame:()=>inspection.classList.contains('carton-scan-first'),scope:()=>inspectionActive()&&!pendingCase?JSON.stringify([selectionVersion,mode,group?.id,box]):null,submit:value=>add(value,'camera')});
 $('outboundPickingButton').onclick=()=>$('cartonFile').click();
 $('outboundDemandButton').onclick=()=>$('outboundDemandFile').click();
 $('outboundDemandFile').onchange=async e=>{
  const file=e.currentTarget.files[0];e.currentTarget.value='';
  if(!file||loadingDemand)return;
  const destination=work.reference('outbound'),workbookSource=createWorkbookSource(file);
  demandRequest=workbookSource;
  loadingDemand=true;localize();
  try{
   const demand=await readOutboundDemand(file,readWorkbook,{Engine:engine,language:isEnglish()?'en':'ko',workbookSource},true);
   if(demandRequest!==workbookSource||mode!=='outbound'||root.hidden||work.reference('outbound')!==destination)return;
   if(!demand.length){
    notice(l('주문 자료에서 Order ID · SKU · 주문 수량을 확인해 주세요.','Check Order ID, SKU and Ordered Units in the order file.'),'error');
    return;
   }
   outboundDemand=demand;
   const source=work.reference('outbound');
   if(source)applyOutboundDemand(source.index,outboundDemand);
   if(!root.hidden)render();
   notice(l('출고 주문 자료 연결 완료','Outbound order data connected'));
  }finally{
   workbookSource.dispose();
   if(demandRequest===workbookSource){demandRequest=null;loadingDemand=false;if(!root.hidden)localize();}
  }
 };
 $('cartonMapButton').onclick=()=>{
  if(combinedReference)load(combinedReference.file,combinedReference);
 };
 $('cartonFile').onchange=e=>{const file=e.currentTarget.files[0];e.currentTarget.value='';load(file);};
 $('cartonUndo').onclick=()=>{
  if(!group||$('cartonUndo').disabled)return;
  const latest=work.latest(mode,group,box);
  if(!latest||!work.undo(mode,group,box))return;
  checkpoint();warn('');render();
  const count=latest.qty.toLocaleString();
  acknowledgeInspectionUndo(root,l('입력 취소 · '+count+' EA','Scan undone · '+count+' EA'));
 };
 $('cartonFinish').onclick=async()=>{
  if($('cartonFinish').disabled||!inspectionActive())return;
  const s=selection(),rows=rowList(),hasDifference=rows.some(r=>r.conflict||r.expected!==r.actual);
  const last=work.latest(s.mode,s.group,s.box),scanCount=work.scanCount(s.mode,s.group,s.box);
  const scopeLabel=$('cartonCurrent').textContent;
  const report=reportAvailable()?snapshotReport():null;
  const accepted=await askToConfirm(
   hasDifference?l(scopeLabel+' · 전산과 다른 내역은 아직 해결되지 않았어요.',scopeLabel+' · Discrepancies remain open.'):scopeLabel,
   {
    title:hasDifference?l('실물 확인을 마칠까요?','Confirm the physical count?'):l('검수를 완료할까요?','Finish this inspection?'),
    accept:hasDifference?l('실물 확인 완료','Confirm physical count'):l('검수 완료','Finish inspection'),
    ...(report?{print:isOpen=>printReport(report,isOpen)}:{}),
   },
  );
  if(!accepted||!matchesSelection(s)||s.clearGeneration!==persistence.generation()||$('cartonFinish').disabled)return;
  if(last!==work.latest(s.mode,s.group,s.box)||scanCount!==work.scanCount(s.mode,s.group,s.box))return;
  const current=rowList();
  if(current.length!==rows.length||current.some((row,i)=>row.actual!==rows[i].actual||row.expected!==rows[i].expected||row.conflict!==rows[i].conflict))return;
  const correcting=reinspection.active();
  const saved=correcting?await reinspection.finish(s):await persistence.finish(s,hasDifference,rows);
  if(!saved||!inspectionActive()||!matchesSelection(s))return;
  const completion={
   scope:s.box??s.group.id,
   quantity:$('cartonInspectionCount').textContent,matched:!hasDifference,
   label:hasDifference?l('실물 확인 완료 · 차이 있음','Physical count confirmed · discrepancies remain'):l('검수 완료','Inspection complete'),
  };
  const reportAfter=reportAvailable()?snapshotReport():null;
  const canNext=!correcting&&s.mode==='outbound';
  if(openCompleted(s.mode,$('cartonScanForm').querySelector('[data-launch-anchor]'),{
   ...completion,
   print:reportAfter?()=>void printReport(reportAfter):null,
   next:canNext?()=>{if(inspectionActive()&&matchesSelection(s))nextCarton.open(s);}:null,
  }))return;
  const feedback=showInspectionCompletion($('cartonPrimaryActions'),completion);
  if(canNext){
   await feedback;
   if(inspectionActive()&&matchesSelection(s)&&!document.querySelector('dialog[open]'))nextCarton.open(s);
  }
 };
 $('cartonFilter').onchange=()=>{page=0;render();};
 $('cartonPrev').onclick=()=>{page--;render();};$('cartonNext').onclick=()=>{page++;render();};
 $('inventoryReinspect').onclick=async()=>{
  if(await reinspection.start()){$('outboundScopeClose').click();focusStage('cartonScan');}
 };
 function snapshotReport(){
  const s=selection();
  return {s,last:work.latest(mode,group,box),scanCount:work.scanCount(mode,group,box),
   revision:persistence.selectedCompletion()?.revision};
 }
 function reportStillCurrent({s,last,scanCount,revision}){
  return matchesSelection(s)&&reportAvailable()&&s.clearGeneration===persistence.generation()&&
   last===work.latest(mode,group,box)&&scanCount===work.scanCount(mode,group,box)&&
   revision===persistence.selectedCompletion()?.revision;
 }
 const share=bindInspectionShareMenu({
  trigger:$('cartonReport'),pane:$('cartonShareDialog'),closeButton:$('cartonShareClose'),
  action:$('cartonSharePrint'),extraAction:$('cartonScanXlsx'),onExtraAction:exportScanHistory,scopeLabel:$('cartonShareScope'),isCurrent:reportStillCurrent,onAction:printReport,
  capture(){
   if(!reportAvailable())return null;
   const target=snapshotReport(),{s}=target;
   return {...target,label:s.group.id+' · '+(s.box??l('전체 로케이션','Whole location'))};
  },
  onStale:staleReport,
 });
 async function readHistoryActions(target,current){
  const {s,revision}=target;let actions,evidence,managedInventory;
   if(s.mode==='outbound'){
    if(revision){
     if(!await reinspection.printFresh(s,revision)||!current())return null;
     const record=persistence.selectedCompletion(),summary=persistence.savedFor(s.source,s.group).find(e=>e.box===s.box&&e.revision===revision);
     evidence=record?.evidence;
     if(evidence){
      if(!summary)throw Error('Missing completion summary');
      const source=createInspectionHistory(workspaceId);
      actions=[];
      for(let page=0;page<Math.ceil(evidence.count/actionsPerPage);page++){
       const result=await source.readActions(summary,evidence,page);
       if(!current())return null;
       if(result.status!=='ready')throw Error('Missing action history page');
       actions.push(...result.actions);
      }
      if(!validateActionCoverage(actions,evidence,record.events))throw Error('Invalid action history');
     }
    }else{
     const capture=work.outboundActionCapture(s.group,s.box);
     evidence=capture?.manifest;actions=capture?.tail(0);
    }
   }
  if(s.mode==='inventory')managedInventory=revision?persistence.selectedCompletion()?.managedInventory:work.inventoryCheckpoint(s.group,s.box)?.()?.managedInventory;
  return {actions,evidence,managedInventory};
 }
 sourceTable=attachInspectionTable({
  entryProfile,
  entrySession(){
   const s=selection(),allowed=()=>matchesSelection(s)&&!locked()&&!persistence.checking()&&!persistence.saving()&&
    !reinspection.active()&&!completionConflict()&&!looseHold()&&!pendingCase&&!$('cartonScan').disabled;
   if(!allowed())return null;
   const events=work.activityEvents(mode,group,box),length=events.length,last=events.at(-1);
   return {events,async commit(updates,profile){
    const valid=()=>allowed()&&events===work.activityEvents(mode,group,box)&&events.length===length&&events.at(-1)===last&&
     entryProfile().profile===profile.profile;
    const store=s.mode==='inventory'?inventoryDrafts:drafts;
    await store.flush();
    if(!valid()||store.unsaved())return false;
    const commit=checkpoint(s.group,s.box,updates);
    if(!commit||!await commit()||!valid())return false;
    for(const event of events)if(updates.has(event.id)){
     const {entries,grade}=updates.get(event.id);
     if(entries)event.entries=entries;
     if(grade!==undefined)event.grade=grade;
    }
    return true;
   }};
  },
  root:$('cartonInspection'),identity:()=>$('cartonInspection').querySelector('.inspection-party-head'),
  docks:()=>[$('cartonScanForm'),$('cartonPrimaryActions')],scanner:()=>$('cartonScan'),l,
  capture(){
   if(!inspectionActive()||persistence.checking()||persistence.detailEvicted(selection())||completionConflict())return null;
   const target=snapshotReport();
   if(reinspection.active())target.revision=undefined;
   return {key:scopeKey(),draftKey:JSON.stringify([workspaceId,mode,group.id,box]),source:target.s.source,token:JSON.stringify([target.last?.id,target.last?.qty,target.scanCount,target.revision,!!(work.effectiveInventoryReference(group,box)||work.effectiveOutboundReference(group,box)),work.scopeProgress(mode,group,box)]),target};
  },
  async project({target},stillCurrent){
   const {s,last,scanCount,revision}=target;
   const current=()=>stillCurrent()&&matchesSelection(s)&&s.clearGeneration===persistence.generation()&&
    last===work.latest(s.mode,s.group,s.box)&&scanCount===work.scanCount(s.mode,s.group,s.box)&&
    (!revision||revision===persistence.selectedCompletion()?.revision);
   if(!current())return null;
   const events=work.activityEvents(s.mode,s.group,s.box).slice();
   let recorded;
   try{recorded=await readHistoryActions(target,current);}catch{recorded={};}
   if(!current())return null;
   // Scoped reclassification deliberately does not retain workbook cells.
   // Never join effective observations to stale literal cells in the old RAW.
   const effective=s.mode==='inventory'?work.effectiveInventoryReference(s.group,s.box):work.effectiveOutboundReference(s.group,s.box);
   const raw=effective?effective.rows.map(row=>({...row,group:s.group.id,box:s.box})):
    cartonSource(s.source.index).filter(line=>line.group===s.group.id&&(s.box===null||line.box===s.box));
   const eventBoxes=new Map(events.map(e=>[e.id,e.box]));
   const history=cartonScanHistory({events,scope:s.group.id,mode:s.mode,...recorded});
   return inspectionTableProjection(history,raw,row=>JSON.stringify([row.group,s.box===null?row.box:s.box]),
    event=>JSON.stringify([s.group.id,s.box===null?eventBoxes.get(event.id):s.box]),{l});
  }
 });
 async function exportScanHistory(target){
  const {s,revision}=target,current=()=>reportStillCurrent(target);
  if(!current())return;
  const events=work.activityEvents(s.mode,s.group,s.box).slice();
  let actions,evidence,managedInventory;
  try{
   const recorded=await readHistoryActions(target,current);
   if(!recorded||!current()){staleReport(target);return;}
   ({actions,evidence,managedInventory}=recorded);
   const {downloadScanHistory}=await import('../../export/scan-history-xlsx.js');
   const saved=await downloadScanHistory({host:root,scope:s.group.id+'-'+(s.box??'location'),english:isEnglish(),isCurrent:current,
    project:()=>cartonScanHistory({events,scope:s.group.id+' · '+(s.box??l('전체 로케이션','Whole location')),actions,evidence,managedInventory,mode:s.mode})});
   if(!saved)staleReport(target);
  }catch{if(current())warn(l('스캔 이력을 저장하지 못했어요.','Could not download scan history.'));}
 }
 function staleReport({s}){
  if(matchesSelection(s))warn(l('검수 기록이 바뀌었어요. 공유를 다시 열고 출력해 주세요.','The inspection changed. Reopen Share before printing.'));
 }
 async function printReport(target,isOpen=()=>true){
  const {s,revision}=target;
  const current=()=>isOpen()&&reportStillCurrent(target);
  if(!isOpen())return;
  if(!current()){staleReport(target);return;}
  const context=inspectionContext();
  if(revision){
   await document.fonts?.ready;
   if(!isOpen())return;
   if(!current()){staleReport(target);return;}
   if(!await reinspection.printFresh(s,revision)||!current()){
    if(!isOpen())return;
    if(matchesSelection(s))warn(l('저장된 검수 기록이 바뀌었어요. 화면을 다시 열고 출력해 주세요.','The saved result changed. Reopen the inspection before printing.'));
    return;
   }
  }
  openReport(context,current,revision?{defer:false}:undefined);
 }
 $('cartonLabelTrigger').onclick=e=>openLabels(e.currentTarget);
 $('cartonActivityExpand').onclick=e=>{
  if(!inspectionActive()||persistence.checking()||persistence.detailEvicted(selection()))return;
  const events=work.activityEvents(mode,group,box);
  const caption=[group.external||group.id,box].filter(Boolean).join(' · ');
  openScanHistory(e.currentTarget,{scope:caption,total:events.length,
   entries:(first,last)=>events.slice(first,last).map(event=>cartonActivityEntry(productReadout(event),l)),
  });
 };
 async function savedRecoveryInput(){
  if(loading||loadingDemand||persistence.saving()||reinspection.busy()||pendingCase)return false;
  await Promise.all([drafts.flush(),inventoryDrafts.flush(),reinspection.flush()]);
  return !drafts.unsaved()&&!inventoryDrafts.unsaved()&&!reinspection.unsaved()&&!reinspection.hasEdits();
 }
 const recovery=createCartonRecovery({completions,drafts,workspaceId,allowed:localRecovery,archiveRecoveryBinding,correctionRecoveryAuthority,l,canReplace:savedRecoveryInput,
  work,persistence,referenceIdentity,reinspection,version:()=>selectionVersion,askToConfirm,
  readReference(kind,file){
   const productCatalog=getProductCatalog(),canonical=organizationCartonProfile();
   return referenceImporter.read(file,{target:kind,productCatalog,packs:catalogCasePacks(productCatalog),
    rememberedMapping:canonical?.mappings[kind]??cartonProfile(workspaceId).mappings[kind],canonical:!!canonical,
    readRecoveryCatalog:canonical?.readRecoveryCatalog,
    includeDemand:false,signal:new AbortController().signal}).then(result=>({...result,admission:canonical?.admission}));
  },
  applyInventory(target,scope,revision,candidate,index){
   if(candidate&&work.hasManagedWork('inventory'))return false;
   if(candidate)connect('inventory',candidate.file,candidate.index,candidate.admission);
   else if(index){
    work.connect('inventory',l('저장한 실사 기준','Saved inventory reference'),index);
    work.reference('inventory').recoveryOnly=true;
    persistence.associateRecovered(work.reference('inventory'),scope);
   }
   invalidateSelection();
   group=target;box=scope.box;reopening={scope,revision};
   verifySelection();showInspection();
   return true;
  },
  applyOutbound(target,entry,candidate,index){
   if(candidate&&work.hasManagedWork())return false;
   if(candidate)connect('outbound',candidate.file,candidate.index,candidate.admission);
   else if(index){
    work.connect('outbound',l('저장한 출고 기준','Saved outbound reference'),index,true);
    work.reference('outbound').recoveryOnly=true;
   }
   if(!work.outboundActionCapture(target,entry.box)&&!work.restoreDraft(target,entry.box,entry))return false;
   drafts.claim(entry);
   invalidateSelection();group=target;box=entry.box;
   verifySelection();showInspection(entry.scanUnit==='case'&&cartonCaseOptions(target,entry.box).editable?'case':'each');
   if(entry.historyRecovered)notice(l('실물 수량을 복구했어요. 확인 가능한 작업 이력만 유지돼요.',
    'Your counts were restored. Only verified action history was kept.'),'warning');
   return true;
  },
  applyCorrection(target,scope,revision,candidate){
   if(candidate)connect(scope.workflow,candidate.file,candidate.index,candidate.admission);
   return select(target,scope.box,null,{scope,correctionRevision:revision});
  }});
 window.addEventListener('beforeunload',e=>{if(inventoryDrafts.unsaved()||drafts.unsaved()||reinspection.unsaved()){e.preventDefault();e.returnValue='';}});
 return {
  input:{
   root,visible:()=>!root.hidden,field:()=>$('cartonScan'),scope:scopeKey,
   protectsEditable:field=>inspectionActive()&&field?.matches('.case-edit-input')&&history.contains(field),
   rejectedEditableScan:field=>{
    if(field===$('cartonScan')){flashScanFormat(field,true);warn(l('스캔 입력란에서 다시 찍어 주세요.','Scan again in the barcode field.'));return;}
    field.dispatchEvent(new Event('beam-interrupted-edit-scan'));
   },
   canScan:()=>inspectionActive()&&!$('cartonScan').disabled,
   back:()=>{if(markers.dismiss())return true;if(loading)return false;back();return true;},
   scan:add,
   rejectedScan:()=>{
    flashScanFormat($('cartonScan'),true);warn(l('스캔 입력란에서 다시 찍어 주세요.','Scan again in the barcode field.'));
   },
  },
  reconnectState(){
   if(loading||loadingDemand)return 'busy';
   if(drafts.unsaved()||work.hasUnfinishedWork())return 'carton';
   return combinedReference||outboundDemand.length||work.reference('outbound')||work.reference('inventory')?'reference':'ready';
  },
  listRecovery:recovery.list,
  restoreRecoveryCopy:recovery.restoreCopy,
  canQuickLeave:()=>root.hidden||!(loading||loadingDemand||pendingCase||persistence.saving()||reinspection.busy()||looseUI.busy()),
  launcherResults(kind,value,boxLabel,completion){
   const index=work.reference(kind)?.index;
   if(!index)return null;
   if(completion)return persistence.isSaved(kind,completion.group,completion.box);
   if(kind==='outbound')return {index,result:outboundCandidates(index,value)};
   const exact=exactInventoryScope(index,value,boxLabel);
   const location=exact.kind==='match'&&exact.box===null?exact.group.id:null;
   const searchValue=exact.kind==='match'&&(boxLabel||location)?exact.group.id:value;
   return {index,location,result:inventoryCandidates(index,searchValue,boxLabel)};
  },
  resolveQuickScope(kind,value,boxLabel){
   const index=work.reference(kind)?.index;
   if(!index)return {kind:'no-reference'};
   if(kind!=='outbound')return exactInventoryScope(index,value,boxLabel);
   const match=exactOutboundCarton(index,value);
   if(match.kind!=='match')return match;
   const search=outboundCandidates(index,value);
   return search.exact===match.group&&search.carton===match.box?match:{kind:'ambiguous'};
  },
  openQuickScope(kind,target,show){
   if(!root.hidden&&mode===kind&&inspectionActive()&&group===target.group&&box===target.box){
    focusStage(matchMedia('(pointer:fine)').matches&&!$('cartonScan').disabled?'cartonScan':'cartonInspectionTitle');
    return true;
   }
   if(show()===false||searchIndex()?.groups.get(target.group.id)!==target.group)return false;
   return select(target.group,target.box);
  },
  recentWork:()=>[...recentScopes.values()].filter(row=>row.source&&row.source===work.reference(row.kind)),
  openRecent(row,show){
   const source=work.reference(row.kind);
   if(!source||row.source!==source)return false;
   const target=source.index.groups.get(row.group);
   if(!target||row.box!==null&&!target.boxes.has(row.box))return false;
   return this.openQuickScope(row.kind,{group:target,box:row.box},show);
  },
  flushInventoryReference:()=>inventoryDrafts.flush(),
  canEditDemand:previous=>outboundDemand===previous&&!work.hasManagedWork()&&!loadingDemand,
  canEditReference(kind,previous){
   const source=work.reference(kind);
   return source&&source===previous&&!source.recoveryOnly&&!source.organizationAdmission&&
    !work.hasManagedWork(kind)&&!work.hasScans(kind)&&!reinspection.hasEdits(kind)&&
    (kind!=='inventory'||!inventoryDrafts.unsaved());
  },
  connectionContext:()=>['outbound','inventory'].map(kind=>work.reference(kind)),
  applyCombined({file,results,packs,productCatalog,outboundDemand:demand,admission},previous){
   combinedReference={file,packs,productCatalog};
   if(demand?.length&&!work.hasManagedWork()){
    outboundDemand=demand;
    const source=work.reference('outbound');
    if(source)applyOutboundDemand(source.index,outboundDemand);
   }
   const retained=[];
   for(const [kind,result] of Object.entries(results)){
    if(previous&&work.reference(kind)!==previous[kind==='outbound'?0:1]){retained.push(kind);continue;}
    combinedStatus.set(kind,result.status);
    if(result.status!=='ready'){if(work.reference(kind))retained.push(kind);continue;}
    // A new combined workbook never implicitly discards this workflow's scans.
    if(work.hasManagedWork(kind)||reinspection.hasEdits(kind)||(kind==='inventory'&&inventoryDrafts.unsaved())||(admission&&work.hasScans(kind))){combinedStatus.set(kind,'preserved');retained.push(kind);continue;}
    installReference(kind,file,result.index,admission);
   }
   if(!root.hidden)render();
   return retained;
  },
  open(newMode){flushDrafts();invalidateSelection();mode=newMode;group=null;box=null;page=0;stage='search';warn('');clearInventoryLookup();$('cartonQuery').value='';receiptPicker.update(searchIndex(),'',null,{reset:true,mode:newMode});root.hidden=false;root.inert=false;render();
   if(mode==='outbound'){
    if(!view()&&!combinedReference)notice(l('기준 데이터 연결이 필요해요','Connect reference data'));
    void drafts.load();
   }
   if(mode==='outbound'&&matchMedia('(any-pointer: fine)').matches)focusStage('cartonQuery');
   else root.focus({preventScroll:true});
  },
  hide(){
   flushDrafts();
   rememberRecentScope();
   referenceRequest?.abort();referenceRequest=null;loading=false;
   demandRequest?.dispose();demandRequest=null;loadingDemand=false;
   invalidateSelection();markers.dismiss();showOutboundOverage();refreshOutboundScopeInfo(document,'');root.hidden=true;root.inert=true;$('outboundReferenceFiles').hidden=true;syncLocation();},
  async startNewRun(){
   if(reinspection.hasEdits()||work.hasManagedWork()||work.hasManagedWork('inventory'))return false;
   const source=view(),kind=mode,version=selectionVersion;
   const current=()=>version===selectionVersion&&source===view()&&kind===mode&&!root.hidden;
   if(!source||source.recoveryOnly||!current())return false;
   if(kind==='outbound'){await drafts.flush();if(drafts.unsaved())return false;}
   else {await inventoryDrafts.flush();if(inventoryDrafts.unsaved())return false;}
   if(!current())return false;
   if(!await persistence.advancedRun(kind,source,current))return false;
   invalidateSelection();work.reset(kind);
   group=null;box=null;receiptPicker.refreshCompletionMarks();showStage('search');
   if(kind==='outbound')void drafts.load({refresh:true});
   return true;
  },
  locationMode,
  toggleLocation(){if(locationMode()===null)return false;if(mode==='inventory')inventoryLocationOn=!inventoryLocationOn;else outboundLocationOn=!outboundLocationOn;render();return true;},
  refresh(){if(!root.hidden)render();},
  printContext(){
   if(inspectionActive())return reportAvailable()&&!persistence.selectedCompletion()?{report:inspectionContext()}:null;
   return !root.hidden&&mode==='outbound'&&group?{dispatch:dispatchContext()}:null;
  },
  labelContext(){return !root.hidden&&mode==='outbound'&&stage==='inspection'&&!completionConflict()&&!persistence.detailEvicted(selection())&&!(locked()&&persistence.checking())&&group&&box!==null?{key:scopeKey(),external:group.external,carton:box,rows:rowList()}:null;}
 };
}
