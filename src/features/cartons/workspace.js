import { bindOutboundScopeInfo,drawOutboundShipment,refreshOutboundScopeInfo } from './scope-info.js';
import { filterComparisonRows } from '../../components/inspection-console/ledger-deck.js';
import { updateInspectionContext } from '../../app/inspection-context.js';
import { flashScanFormat } from '../../platform/inspection-input.js';
import { attachMobileCamera } from '../../platform/camera-scan.js';
import { createWorkbookSource } from '../../import/workbook.js';
import { createCartonReferenceImporter } from './reference-import.js';
import { applyOutboundDemand, readOutboundDemand } from './reference.js';
import { createCartonCompletionController } from './completion-controller.js';
import { savedInventoryMethod } from '../../platform/inspection-completion-record.js';
import { attachProgressMarkers, coverageReadout, paintInspectionCapsule } from '../../components/inspection-progress/view.js';
import { createScannerBurst, inspectScanShape,isInnerBoxCommand } from '../../domain/scanner-input.js';
import { inspectionCoverage } from '../../domain/reconcile.js';
import { createCartonProductReadout, createCartonWork } from './model.js';
import { createOutboundDrafts, draftCarton, matchingDraftCarton } from './drafts.js';
import { createOutboundReceipts } from './outbound-receipts.js';
import { paintScanCodes, productIdentityMarkup } from '../../components/product-identity/view.js';
import { compareProductNames, scannedProductLabel } from '../../domain/product-identity.js';
import { catalogCasePacks, codeKey, inventoryCandidates, matchCartonScan, cartonCaseOptions, cartonCaseUnitCount, cartonVerificationPlan, outboundCandidates, outboundDispatch, outboundSearchScope } from '../../domain/carton-verification.js';

// The planned Map is stable for a given reference and scope. Scan counts are not.
const inventoryDisplayOrder=new WeakMap();
function inventoryResultPage(rows,planned,start,end){
 if(!planned)return rows.slice(start,end);
 let order=inventoryDisplayOrder.get(planned);
 if(!order){
  order=rows.slice(0,planned.size).map((row,i)=>({i,name:scannedProductLabel(row.name,row.conflict?null:row.brand).name}))
   .sort((a,b)=>Number(!a.name)-Number(!b.name)||compareProductNames(a.name,b.name)).map(({i})=>i);
  inventoryDisplayOrder.set(planned,order);
 }
 const page=order.slice(start,end).map(i=>rows[i]);
 return page.concat(rows.slice(Math.max(start,planned.size),Math.max(end,planned.size)));
}

export function attachCartonWorkspace({clearScanner,readWorkbook,engine,isEnglish,openLabels,openReport,openDispatch,dispatchProfile,cartonProfile,organizationCartonProfile=()=>null,saveCartonMapping,showHome,notice,renderActivity,quantityLabel,audio,unlockAudio,locationFor,syncLocation,progressIcon,completions,referenceIdentity,workspaceId,getProductCatalog,draftRepository,delivery}){
 const $=id=>document.getElementById(id), root=$('cartonWorkspace'), l=(ko,en)=>isEnglish()?en:ko;
 const work=createCartonWork(),combinedStatus=new Map();bindOutboundScopeInfo(document);
 const drafts=createOutboundDrafts(workspaceId,{
  store:draftRepository,
  disposition:d=>completions.outboundDraftDisposition(workspaceId,d),
  onCleaned:d=>completions.acknowledgeDraftCleanup(workspaceId,d),
  onError:kind=>notice(kind==='conflict'?
  l('다른 창의 미완료 검수는 덮어쓰지 않았어요.','Unfinished work in the other tab was not overwritten.'):
  l('미완료 검수를 이 브라우저에 저장하지 못했어요.','Could not save the unfinished inspection in this browser.'),'warning')});
 let draftLoad;
 // Only offer automatic recovery from the opening snapshot, not from work
 // another tab starts after this one has already entered Outbound.
 function loadDrafts(){return draftLoad??=drafts.load();}
 function checkpoint(g=group,b=box){
  if(mode!=='outbound'||!g||!b)return;
  const run=hasLiveCarton(g,b)?persistence.run(view()):null;
  drafts.queue(g,b,work.draftCheckpoint(g,b),
   run?{referenceId:run.referenceId,runId:run.runId}:undefined);

 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)void drafts.flush();});
 window.addEventListener('pagehide',()=>void drafts.flush());
 const markers=attachProgressMarkers(document,isEnglish,progressIcon,{track:'cartonScopeCapsule',markers:'cartonProgressMarkers',note:'cartonProgressNote',capsule:true});
 function writeQuantity(element,value){
  if(element.textContent===value.quantity&&!!element.firstElementChild===!!value.quantityBadge)return;
  if(!value.quantityBadge){element.textContent=value.quantity;return;}
  const {before,text,after}=value.quantityBadge,badge=document.createElement('span');
  badge.className='carton-excess-badge';badge.textContent=text;
  element.replaceChildren(before,badge,after);
 }
 function writeCoverage(ids,p,options){
  const [quantity,percent,meter,details,mirror]=ids.map($),value=coverageReadout(p,isEnglish(),{...options,inlineExcess:true});
  writeQuantity(quantity,value);
  if(mirror)writeQuantity(mirror,value);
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
  const expected=group.qty,remaining=Math.max(0,expected-covered),actual=covered+excess;
  const order={expected,covered,excess,remaining,phase:unverified?'warning':'progress',
   percent:expected?(actual>expected?Math.max(101,Math.floor(actual/expected*100)):Math.floor(covered/expected*100)):null};
  writeCoverage(['outboundOrderQuantity','outboundOrderPercent','outboundOrderMeter','outboundOrderDetails'],order,{unverified});
  const unknown=rows.reduce((total,r)=>total+(r.unregistered||r.conflict?r.actual:0),0);
  writeCoverage(['cartonCount','cartonPercent','cartonMeter','cartonCoverageDetails','cartonResultsCount'],boxCoverage,{unverified:unknown,locked:locked()});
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
  completions,referenceIdentity,workspaceId,work,drafts,l,delivery,
  matchesSelection:s=>matchesSelection(s),warn:value=>warn(value),
  onSummaries:()=>receiptPicker.refreshCompletionMarks(),onChange:()=>render(),
  onRun(kind,source,run){
   if(kind!=='outbound')return;
   for(const {order,box:b} of work.outboundDrafts()){
    const target=matchingDraftCarton(source.index,order.id,b,order);
    if(!target||!work.latest(kind,target,b))continue;
    const prior=drafts.get(order.id,b)?.run;
    if(prior?.referenceId===run.referenceId&&prior.runId===run.runId)continue;
    drafts.queue(target,b,work.draftCheckpoint(target,b),{referenceId:run.referenceId,runId:run.runId});
   }
  },
  onRead(){
   render();
   if(!$('cartonScan').disabled&&matchMedia('(pointer:fine)').matches&&[document.body,$('cartonGroupTitle'),$('cartonInspectionTitle')].includes(document.activeElement))focusStage('cartonScan');
  },
 });
 let selectionVersion=0;
 function connect(kind,file,index,admission){
  if(kind==='outbound')applyOutboundDemand(index,outboundDemand);
  work.connect(kind,file.name,index,kind==='outbound');
  work.reference(kind).organizationAdmission=admission;
  if(kind==='outbound')for(const {order,box:b,state} of [...work.outboundDrafts()]){
   const target=matchingDraftCarton(index,order.id,b,order);
   if(target&&work.moveDraft(order,target,b,state))drafts.queue(target,b,work.draftCheckpoint(target,b));
  }
  persistence.associate(kind,file,work.reference(kind));
 }
 function invalidateSelection(){
  pendingCase=null;
  selectionVersion++;
  persistence.invalidate();
 }
 function selection(){return {version:selectionVersion,clearGeneration:persistence.generation(),mode,group,box,source:view()};}
 const matchesSelection=s=>s.version===selectionVersion&&s.mode===mode&&s.group===group&&s.box===box&&s.source===view()&&inspectionActive();
 let combinedReference=null,outboundDemand=[],loadingDemand=false;
 const receiptPicker=createOutboundReceipts($('outboundReceiptHost'),{l,onChoose:select,onDispatch:printDispatch,isComplete:(g,key)=>persistence.isSaved('outbound',g,key)});
 let mode=null,group=null,box=null,loading=false,page=0,stage='search',outboundLocationOn=true,outboundKind='single',scanUnit='each',pendingCase=null;
 const locationMode=()=>!root.hidden&&mode==='outbound'?outboundLocationOn:null;
 const view=()=>work.reference(mode);
 const searchIndex=()=>mode==='outbound'?outboundSearchScope(view()?.index,outboundKind):view()?.index;
 const rowList=()=>group?work.rows(mode,group,box):[], productReadout=createCartonProductReadout(getProductCatalog);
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
 const completionConflict=()=>persistence.issue()==='completion-conflict';
 const savedMethod=()=>mode==='inventory'?savedInventoryMethod(persistence.savedFor(view(),group)):null;
 const scopeAllowed=()=>{const method=savedMethod();return (!method||method===(box===null?'whole':'box'))&&work.canScan(mode,group,box);};
 function reportAvailable(){
  if(!inspectionActive()||completionConflict())return false;
  if(mode==='outbound')return true;
  return !persistence.checking()&&!persistence.saving()&&scopeAllowed()&&
   !['invalid','stale','legacy-interpretation'].includes(persistence.issue());
 }
 const warn=value=>{$('cartonFeedback').textContent=value;};
 function localize(){
  const inventory=mode==='inventory';
  $('cartonTitle').textContent=inventory?l('재고 검색','Inventory search'):l('출고','Outbound');
  $('cartonLocationLabel').hidden=$('cartonBoxField').hidden=!inventory;
  const modes=$('outboundSearchModes');
  modes.hidden=inventory||stage!=='search';
  for(const b of modes.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.outboundKind===outboundKind));
  $('cartonQuery').placeholder=inventory?'Location':outboundKind==='das'?l('DAS·주문·박스','DAS · Order · Carton'):l('주문·박스·매장','Order · Carton · Store');
  if(inventory)$('cartonQuery').removeAttribute('aria-label');
  else $('cartonQuery').setAttribute('aria-label',outboundKind==='das'?l('DAS 식별자 · 주문 식별자 · 박스 라벨','DAS ID, order ID or carton label'):l('주문 식별자 · 박스 라벨 · 매장명','Order ID, carton label or store'));
  $('cartonBoxQuery').placeholder=l('박스 라벨 (선택)','Carton label (optional)');
  $('cartonComparisonContext').textContent=inventory?l('실사 대조','Stock count comparison'):l('현재 박스 대조','Carton comparison');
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
  $('cartonSource').textContent=[reason,previous].filter(Boolean).join(' · ')||(!connected&&inventory?l('기준 파일을 연결하면 검색할 수 있어요.','Connect a workbook to search.'):'');
  $('cartonMapButton').hidden=stage!=='search'||!combinedReference||!status||status==='ready';
  $('cartonMapButton').disabled=loading;
  $('cartonFileButton').hidden=!inventory||stage!=='search';
  $('outboundReferenceFiles').hidden=inventory||stage!=='search'||root.hidden;
  $('outboundDemandButton').disabled=loading||loadingDemand;
  $('outboundPickingButton').disabled=loading||loadingDemand;
  $('cartonFileButton').textContent=l('기준 파일 연결','Connect workbook');
  $('cartonFileButton').disabled=loading;
 }
 function make(tag,value,attrs={}){
  const {dataset,...props}=attrs,el=document.createElement(tag);Object.assign(el,props);if(dataset)Object.assign(el.dataset,dataset);if(value!==null)el.textContent=value;return el;
 }
 const referenceImporter=createCartonReferenceImporter({$,l,make,readWorkbook,engine,isEnglish});
 let referenceRequest=null,demandRequest=null;
 async function load(file,references){
  if(loading||!file)return;
  if(mode!=='outbound'&&work.hasJobs(mode)&&!window.confirm(l('이 업무의 기존 검수 기록이 바뀝니다. 새 자료를 연결할까요?','Loading a new reference replaces this mode’s inspection history. Continue?')))return;
  const target=mode,previous=view(),version=selectionVersion,prefs=cartonProfile(workspaceId);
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
    includeDemand:!references,signal:controller.signal,onProgress:p=>{
     if(p.phase==='sheet'&&version===selectionVersion)$('cartonSource').textContent=l('읽는 중 · ','Reading · ')+p.rowsProcessed.toLocaleString();
    },
   });
   if(!index.groups.size)throw Error(l('검수할 예정 수량이 없습니다.','There are no positive expected quantities.'));
   if(version!==selectionVersion||target!==mode||previous!==view()||root.hidden)return;
   if(demand.length)outboundDemand=demand;
   if(canonical&&canonical.admission.generation!==organizationCartonProfile()?.admission?.generation)return;
   installReference(target,file,index,canonical?.admission);combinedStatus.set(target,'ready');render();
   if(savedMapping)saveCartonMapping(prefs.id,target,savedMapping,workspaceId);
   notice(l('검수 기준 연결 완료','Inspection reference connected'));
  }catch(e){if(!controller.signal.aborted&&e.name!=='AbortError')notice(e.message,'error');}
  finally{
   if(referenceRequest===controller){referenceRequest=null;loading=false;if(!root.hidden)localize();}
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
 function showInspection(){
  stage='inspection';page=0;$('cartonFilter').value='all';scanUnit='each';warn('');clearScanner();$('cartonScan').value='';render();window.scrollTo(0,0);
  focusStage(matchMedia('(pointer:fine)').matches&&!$('cartonScan').disabled?'cartonScan':'cartonInspectionTitle');
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const panel=$('cartonInspection');panel.classList.remove('beam-entering');void panel.offsetWidth;panel.classList.add('beam-entering');
  }
 }
 const hasLiveCarton=(g,b)=>!!view()?.name&&view()?.index.groups.get(g.id)===g&&g.boxes.has(b);
 function verifySelection(){
  if(mode==='outbound'&&!hasLiveCarton(group,box))return;
  void persistence.verify(selection());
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
   if(scanUnit==='case'&&!cartonCaseOptions(group,box).editable)scanUnit='each';
   verifySelection();return;
  }
  group=null;box=null;stage='search';$('cartonBoxQuery').value=$('cartonQuery').value='';
 }
 async function select(g,boxMatch){
  if(mode==='outbound'&&(!boxMatch||!g.boxes.has(boxMatch)))return;
  invalidateSelection();
  const version=selectionVersion;
  if(mode==='outbound'){
   const source=view();
   const current=()=>version===selectionVersion&&!root.hidden&&mode==='outbound'&&stage==='search'&&view()===source;
   if(!work.latest('outbound',g,boxMatch)){
    try{
     await loadDrafts();
     if(!current())return;
     const saved=await drafts.resolve(g.id,boxMatch);
     if(!current())return;
     if(saved&&matchingDraftCarton(source?.index,g.id,boxMatch,{external:saved.rows[0]?.external})===g){
      if(!work.restoreDraft(g,boxMatch,saved)){
       notice(l('미완료 검수를 읽을 수 없어요.','The unfinished inspection could not be read.'),'warning');return;
      }
      drafts.claim(saved);
     }
    }catch{
     if(current())notice(l('미완료 기록의 상태를 확인할 수 없어요.','The unfinished inspection could not be verified.'),'warning');
     return;
    }
   }
   if(!current())return;
   $('outboundOrderCoverage').open=false;
   $('cartonHistoryPanel').open=true;
  }
  group=g;box=boxMatch??null;
  verifySelection();
  showInspection();
 }
 function back(){
  if(stage==='inspection'){
   const previousGroup=group,previousBox=box;
   invalidateSelection();group=null;box=null;stage='search';page=0;clearScanner();warn('');$('cartonScan').value='';render();
   if(mode==='outbound'&&hasLiveCarton(previousGroup,previousBox))receiptPicker.openCartons(previousGroup,{focus:false});
   window.scrollTo(0,0);
   receiptPicker.resume();
   if(mode==='inventory'&&!$('outboundReceiptHost').contains(document.activeElement))
    focusStage(matchMedia('(pointer:fine)').matches?'cartonQuery':'cartonTitle');
   return;
  }
  if(receiptPicker.back())return;
  showHome();
 }
 function renderSearch(){
  const value=$('cartonQuery').value.trim(),i=searchIndex(),outbound=mode==='outbound',das=outbound&&outboundKind==='das';
  const note=$('cartonSearchNote'),label=outbound?'':codeKey($('cartonBoxQuery').value);
  const result=i?(outbound?outboundCandidates(i,value):value||label?inventoryCandidates(i,value,label):null):null;
  const key=label?JSON.stringify([value,label]):value;
  note.hidden=!i||(outbound?!!result?.groups.length||(das&&!value?i.groups.size>0:!key):!label&&(!value||!!result?.groups.length));
  receiptPicker.update(i,key,result,{mode,das});
  if(outbound){
   note.textContent=!i?'':das?(i.groups.size?l('일치하는 DAS 주문이 없어요.','No matching DAS orders.'):l('연결한 자료에 DAS가 할당된 주문이 없어요.','No orders in the connected data are assigned to DAS.')):
    !value?l('매장 파일을 열거나 주문·박스 라벨을 검색하세요.','Open a store folder or search for an order or carton label.'):
    result.groups.length?l('파일을 열어 출고 주문을 선택하세요.','Open the folder and choose an outbound order.'):l('일치하는 출고 주문이 없어요.','No matching outbound orders.');
  }else{
   const matches=label&&result?[...result.cartons.values()].reduce((total,boxes)=>total+boxes.length,0):0;
   note.textContent=matches?l(`일치하는 박스 ${matches}개`,`${matches} matching ${matches===1?'carton':'cartons'}`):
    label?l('일치하는 박스가 없어요. Location과 박스 라벨을 확인하세요.','No matching cartons. Check the location and carton label.'):
    l('일치하는 Location이 없어요.','No matching locations.');
  }
 }
 function render(){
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
  updateInspectionContext(document,{view:'carton',key:ready?JSON.stringify([mode,group.id,box]):'',label:outbound?(group?.external||group?.id||''):l('Location 정보','Location details'),title:group?.id,outbound,rows:outbound?[]:[[l('검수 범위','Inspection scope'),box??l('Location 전체','Whole location')]]});
  drawOutboundShipment(document,ready&&outbound?group:null,box,l);
  if(!ready||!outbound){showOutboundOverage();refreshOutboundScopeInfo(document,'');}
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
  if(!ready)return;
  const rows=rowList(),p=inspectionCoverage(rows);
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
   $('cartonResultsCount').textContent=coveredText;
   $('cartonCoverageDetails').textContent=report;
   const meter=$('cartonMeter');meter.max=p.expected||1;meter.value=p.covered;meter.dataset.phase=p.phase;
   meter.setAttribute('aria-valuetext',[coveredText,report].filter(Boolean).join(' · '));
  }
  $('cartonCurrent').textContent=box??l('Location 전체','Whole location');
  paintInspectionCapsule($('cartonScopeCapsule'),coverageReadout(p,isEnglish()),p.phase);
  $('cartonInspectionTitle').textContent=outbound?([...group.stores].filter(Boolean).join(' / ')||group.external||group.id):group.id;
  const verificationPlan=$('cartonVerificationPlan'),plan=outbound?cartonVerificationPlan(group,box):null;
  verificationPlan.hidden=!plan||!(plan.eachUnits||plan.caseCount);
  if(!verificationPlan.hidden)verificationPlan.textContent=l('자료상 검수 단위','Planned verification unit')+' · '+[
   plan.eachUnits?l('낱개 '+plan.eachUnits+' EA','Each '+plan.eachUnits+' EA'):'',
   plan.caseCount?l('제품 박스 '+plan.caseCount+'개 ('+plan.caseUnits+' EA)',plan.caseCount+' product cases ('+plan.caseUnits+' EA)'):'',
   plan.unspecifiedUnits?l('미지정 '+plan.unspecifiedUnits+' EA','Unspecified '+plan.unspecifiedUnits+' EA'):'',
  ].filter(Boolean).join(' · ');

  if(outbound)refreshOutboundScopeInfo(document,scopeKey());
  const last=productReadout(work.latest(mode,group,box)),readout=$('cartonLastItem');
  const item=scannedProductLabel(last?.name,last?.brand),badge=$('cartonLastBrand');
  readout.hidden=!last;readout.dataset.result=last?.result||'';
  badge.hidden=!item.brand;badge.textContent=item.brand;
  $('cartonLast').textContent=last?(item.name||last.value):'';
  paintScanCodes({sku:$('cartonLastSku'),barcode:$('cartonLastBarcode')},last,l('상품 바코드','Barcode'));
  const location=$('cartonLastLocation');
  location.hidden=!last||locationMode()!==true;
  if(!location.hidden){
   const locations=locationFor(last);
   location.toggleAttribute('data-location-known',locations.length>0);
   $('cartonLastLocationValue').textContent=locations.join(' · ')||l('확인된 피킹 위치 없음','No verified picking location');
  }
  const progress=$('cartonLastProgress'),bar=$('cartonLastMeter'),valid=!!last?.expected;
  progress.hidden=!valid;
  $('cartonLastWarning').hidden=last?.result!=='unexpected';
  if(valid){
   const label=quantityLabel(last.count,last.expected,isEnglish());
   progress.dataset.phase=last.count===last.expected?'complete':last.count>last.expected?'excess':'progress';
   $('cartonLastQuantity').textContent=label.quantity;
   $('cartonLastPercent').textContent=Math.floor(last.count/last.expected*100)+'%';
   const detail=last.unit==='case'?'FULL +'+last.qty.toLocaleString()+' EA · '+label.detail:label.detail;
   $('cartonLastDetail').textContent=detail;
   bar.value=Math.min(100,last.count/last.expected*100);
   bar.setAttribute('aria-valuetext',label.quantity+' · '+detail);
  }
  const method=savedMethod(),allowed=scopeAllowed(),saving=persistence.saving();
  const issue=persistence.issue();
  root.dataset.persistence=verifying?'reading':saving?'saving':issue||'idle';
  for(const id of ['cartonScan','cartonAdd'])$(id).disabled=!allowed||locked()||verifying||saving;
  $('cartonUndo').disabled=!allowed||locked()||!last||!!pendingCase||verifying||saving;
  $('cartonFinish').disabled=!allowed||locked()||!last||!!pendingCase||(outbound&&!!work.innerBoxCounts(group,box).open)||verifying||saving||(issue==='stale'||issue==='completion-conflict'||issue==='legacy-interpretation')||(outbound&&!hasLiveCarton(group,box));
  renderScanMode(outbound);

  $('cartonLabelTrigger').hidden=!outbound;
  $('cartonLabelTrigger').disabled=issue==='completion-conflict';
  $('cartonReport').disabled=!reportAvailable();
  if(method==='conflict')warn(l('저장된 실사 방식이 충돌합니다. 이 Location의 기록은 읽기 전용입니다.','Saved counting methods conflict. This Location is read-only.'));
  else if(!allowed)warn(method?l('이 Location은 이미 다른 실사 방식으로 완료했어요.','This Location was completed using the other counting method.'):
   l('중복 집계를 막기 위해 먼저 시작한 실사 방식에서만 입력할 수 있어요. 그 스캔을 모두 취소하면 방식을 바꿀 수 있어요.','To prevent double counting, use the counting method already started. Undo its scans to switch methods.'));
  else if(locked())warn(persistence.isSaved(mode,group,box)?l('검수를 완료했어요.','Inspection complete.'):l('현재 탭의 검수 기록을 표시하고 있어요.','Showing inspection scans from this tab.'));
  else if(issue==='completion-conflict')warn(l('다른 창의 완료 기록과 현재 입력이 달라요. 현재 입력은 미완료로 유지됩니다.','The saved completion differs from these inputs. Your inputs remain unfinished.'));
  else if(issue==='legacy-interpretation')warn(l('이전 완료 기록의 FULL 해석을 확인할 수 없어요. 새 검수 회차를 시작하면 이전 기록은 보존됩니다.','The earlier FULL interpretation could not be verified. Start a new run to keep the earlier record.'));
  else if(issue==='invalid')warn(l('저장된 완료 기록을 확인할 수 없어요.','The saved completion could not be verified.'));
  else if(issue==='stale')warn(l('다른 창에서 검수 회차를 변경했어요. 다시 연결하면 현재 회차를 열 수 있어요.','The inspection run changed in another tab. Reconnect to open the active run.'));
  else if(issue==='unavailable')warn(l('완료 상태 저장소에 연결할 수 없어요.','Completion storage is unavailable.'));
  const body=$('cartonRows');body.replaceChildren();
  const recent=work.recent(mode,group,box).slice(0,5).reverse().map(productReadout).map(e=>({
   ...e,scope:'carton',qty:e.qty,at:new Date(e.at).toISOString(),code:e.value,
   name:e.name||l('미확인 바코드','Unverified barcode'),
   barcode:e.barcode||(!e.sku?e.value:''),scanOutcome:e.result==='unexpected'?'unknown':e.result,
   status:e.result==='unexpected'?'예정 외':e.result==='excess'?'초과':'정상',
  }));
  renderCartonHistory(recent);
  const filter=$('cartonFilter').value,planned=outbound?null:box===null?group.totals:group.boxes.get(box);
  // View-only filter: progress, completion, labels and reports use the unfiltered rows.
  const shown=filter==='all'?rows:filterComparisonRows(inventoryResultPage(rows,planned,0,rows.length),filter,
   row=>!row.unregistered&&!row.conflict&&row.actual===row.expected);
  const pages=Math.max(1,Math.ceil(shown.length/60));
  page=Math.min(page,pages-1);
  $('cartonPager').hidden=pages===1;
  $('cartonPage').textContent=(page+1)+' / '+pages;
  $('cartonPrev').disabled=page===0;$('cartonNext').disabled=page+1>=pages;
  const start=page*60,end=start+60;
  const resultPage=filter==='all'?inventoryResultPage(rows,planned,start,end):shown.slice(start,end);
  if(!resultPage.length){
   const row=make('tr');row.append(make('td',l('조건에 맞는 상품이 없어요.','No products match this filter.'),{colSpan:6,className:'sheet-empty'}));body.append(row);
  }
  for(const sourceRow of resultPage){
   const r=productReadout(sourceRow),tr=make('tr'), state=r.unregistered||r.conflict?'warning':r.actual>r.expected?'excess':r.actual===r.expected?'ok':'progress';
   const status=make('td',l(...({ok:['일치','Match'],excess:['초과','Excess'],warning:r.conflict?['정보 충돌','Conflict']:r.sku?(box?['현재 박스에 없음','Not in this carton']:['현재 로케이션에 없음','Not at this location']):['미확인','Unknown'],progress:['부족','Short']}[state])));
   status.className='carton-row-status';
   const identifiers=make('td',null,{className:'sheet-code activity-code-pair'});
   for(const [code,cls] of [[r.barcode,'primary-code'],[r.sku,'secondary-code']])if(code)identifiers.append(make('span',code,{className:cls}));
   const product=make('td',null);product.innerHTML=productIdentityMarkup(r.name,r.conflict?null:r.brand,{fallback:l('미확인 바코드','Unverified barcode'),identifiers:{sku:r.sku,barcode:r.barcode,barcodeLabel:l('상품 바코드','Barcode')}});
   if(locationMode()===true){
    const locations=locationFor(r.unregistered?{...r,value:r.barcode}:r);
    if(locations.length)product.append(make('div','Location · '+locations.join(' · '),{className:'carton-row-location'}));
   }
   const delta=r.actual-r.expected;
   tr.append(identifiers,product,...[r.expected,r.actual,delta>0?'+'+delta:delta].map((v,i)=>{
    const cell=make('td',i===2?null:String(v),{className:'sheet-qty',dataset:{comparisonLabel:l(...[['예정','Expected'],['실물','Counted'],['차이','Delta']][i])}});
    if(i===2)cell.append(make('span',String(v),{className:'results-delta'}));
    return cell;
   }),status);
   tr.dataset.state=state;
   if(state==='excess'||state==='progress')tr.dataset.resultsDelta=state==='excess'?'over':'short';
   body.append(tr);
  }
 }
 function renderCartonHistory(recent){
  const history=$('cartonHistory');
  history.innerHTML=renderActivity(recent);
  if(mode!=='outbound')return;
  const rows=history.querySelectorAll('tbody tr.sheet-row');
  for(const [i,event] of recent.entries()){
   if(event.innerBox!==undefined)rows[i]?.querySelector('.sheet-name')?.append(make('small',l('작은 박스 ','Inner box ')+innerNumber(event.innerBox),{className:'original-input'}));
   if(event.unit!=='case'||$('cartonScan').disabled)continue;
   const cell=rows[i]?.querySelector('.sheet-qty');
   if(!cell)continue;
   const button=make('button',l('수정','Edit'),{type:'button',className:'case-edit',ariaLabel:l('박스당 수량 수정','Edit units per case')+' · '+event.sku});
   button.onclick=()=>editCaseHistory(cell,event);
   cell.append(button);
  }
  if(pendingCase&&!$('cartonScan').disabled){
   const row=make('tr',null,{className:'case-pending'});
   const label=make('td',pendingCase.item.name+' · '+(pendingCase.item.sku||pendingCase.value),{colSpan:2});
   const cell=make('td',null,{colSpan:3});
   row.append(label,cell);history.querySelector('tbody').prepend(row);
   editCaseHistory(cell,null);
  }
 }
 function editCaseHistory(cell,event){
  const input=make('input',null,{type:'text',inputMode:'numeric',enterKeyHint:'done',autocomplete:'off',className:'case-edit-input',ariaLabel:l('박스당 수량','Units per case')});
  const pending=pendingCase,selectionAtOpen=selection(),burst=createScannerBurst();
  const cancel=event?null:make('button',l('취소','Cancel'),{type:'button',className:'case-edit'});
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
    work.scan('outbound',group,box,pending.value,pending.at,'case',quantity);
   if(!result||['wrong-unit','conflict','case-size'].includes(result)){
    warn(l('수량을 변경하지 못했어요. 검수 수량은 그대로예요.','Could not change the quantity. Counts are unchanged.'));return;
   }
   checkpoint();warn('');close(focus);
  }
  input.oninput=()=>input.removeAttribute('aria-invalid');
  input.onkeydown=e=>{
   if(e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.repeat){burst.clear();return;}
   const scanned=burst.consume(e.key==='Tab'?'Enter':e.key,performance.now());
   if((e.key==='Enter'||e.key==='Tab')&&scanned){
    e.preventDefault();input.value=event?String(event.qty):'';
    warn(l('수정란에는 수량만 입력하세요.','Enter the quantity here, not a barcode.'));return;
   }
   if(e.key==='Escape'){e.preventDefault();close(true);}
   if(e.key==='Enter'){e.preventDefault();save(true);}
  };
  input.onblur=()=>{if(done||!input.isConnected||!event)return;if(input.value!==String(event.qty))save(false);else close(false);};
  cell.replaceChildren(input);
  if(cancel){cancel.onclick=()=>close(true);cell.append(cancel);}
  $('cartonHistoryPanel').open=true;input.focus();input.select();
 }
 const innerNumber=number=>String(number).padStart(2,'0');
 function renderScanMode(outbound){
  const {editable}=outbound?cartonCaseOptions(group,box):{editable:false};
  const last=outbound?work.latest(mode,group,box):null,lastUnits=scanUnit==='case'&&last?.unit==='case'?last.qty:null;
  const scanner=$('cartonScan'),inner=outbound?work.innerBoxCounts(group,box):{open:0,full:0,grouped:0};
  const total=inner.full+inner.grouped;
  const innerCount=$('cartonInnerBoxCount');innerCount.hidden=!outbound||!(total||inner.open);
  innerCount.textContent=outbound&&(!innerCount.hidden)?(l('작은 박스 '+total+'개 · FULL '+inner.full+' + 낱개 묶음 '+inner.grouped,'Inner boxes '+total+' · Full '+inner.full+' + grouped '+inner.grouped)+(inner.open?l(' · '+innerNumber(inner.open)+' 열림 · ]로 닫기',' · '+innerNumber(inner.open)+' open · scan ] to close'):'')):'';
  $('cartonScanModes').hidden=!outbound;
  $('cartonScanEach').disabled=scanner.disabled||!!pendingCase;
  $('cartonScanCase').disabled=scanner.disabled||!editable||!!pendingCase||!!inner.open;
  $('cartonScanEach').setAttribute('aria-pressed',String(scanUnit==='each'));
  $('cartonScanCase').setAttribute('aria-pressed',String(scanUnit==='case'));
  const units=$('cartonScanUnitNote');
  units.hidden=!lastUnits;
  units.textContent=lastUnits?l('박스당 수량 · '+lastUnits+' EA','Units per case · '+lastUnits+' EA'):'';
  scanner.placeholder=scanUnit==='case'?l('박스·상품 바코드 / SKU','Case or item barcode / SKU'):l('바코드 또는 SKU','Barcode or SKU');
  scanner.setAttribute('aria-label',scanner.placeholder);
 }
 function add(value){
  const field=$('cartonScan');
  if(!inspectionActive()||field.disabled)return;
  const shape=inspectScanShape(value,200),code=codeKey(value);
  if(shape==='invalid'){
   flashScanFormat(field,true);
   warn(l('바코드 또는 SKU 형식을 확인해 주세요.','Check the barcode or SKU format.'));return;
  }
  if(!code)return;
  if(isInnerBoxCommand(code)&&mode!=='outbound'){field.value='';return;}
  if(pendingCase){warn(l('최근 입력에서 대기 중인 스캔의 수량을 먼저 입력하세요.','Enter the pending scan quantity in Recent inputs first.'));return;}
  if(isInnerBoxCommand(code)){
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
  const result=work.scan(mode,group,box,value,undefined,scanUnit);
  if(scanUnit==='case'&&(result==='case-size'||result==='wrong-unit')){
   const item=matchCartonScan(group,box,code,0,'case',1);
   if(item.key){
    pendingCase={value:code,item,at:Date.now()};$('cartonScan').value='';$('cartonHistoryPanel').open=true;render();
    warn(l('최근 입력에서 박스당 수량을 입력하면 기록돼요.','Enter the units per case in Recent inputs to record this scan.'));
    return;
   }
  }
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
  checkpoint();$('cartonScan').value='';render();
  warn(result==='unexpected'?l('이 범위에 예정되지 않은 상품이에요.','Not expected in this scope.'):result==='excess'&&mode!=='outbound'?l('예정 수량 초과','Over expected quantity'):'');
  return true;
 }
 $('cartonSearchForm').onsubmit=e=>{
  e.preventDefault();
  const query=$('cartonQuery').value,index=searchIndex();
  if(!index||stage!=='search')return;
  if(mode==='outbound'){
   const result=outboundCandidates(index,query);
   if(result.exact&&result.carton)select(result.exact,result.carton);
   else if(result.openOrder)receiptPicker.openCartons(result.exact,{expand:true});
   else if(result.groups.length||!query.trim()) receiptPicker.focus();
   else renderSearch();
   return;
  }
  const {selection:scope,groups}=inventoryCandidates(index,query,$('cartonBoxQuery').value);
  if(scope)select(scope.group,scope.box);
  else if(groups.length||!codeKey(query)&&!codeKey($('cartonBoxQuery').value))receiptPicker.focus();
 };
 $('outboundSearchModes').onclick=e=>{
  const kind=e.target.closest('button[data-outbound-kind]')?.dataset.outboundKind;
  if(mode!=='outbound'||stage!=='search'||!kind||kind===outboundKind)return;
  invalidateSelection();outboundKind=kind;$('cartonQuery').value='';render();
 };
 $('cartonBack').onclick=back;
 $('cartonDispatch').onclick=()=>{if(mode==='outbound'&&group)printDispatch(group);};
 $('cartonSearchForm').onkeydown=e=>{
  if(mode==='inventory'&&e.key==='Enter'&&(e.repeat||e.isComposing||e.keyCode===229)){e.preventDefault();return;}
  if(e.key==='ArrowDown'&&!e.isComposing&&e.keyCode!==229&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();receiptPicker.focus();}
 };
 $('cartonBoxQuery').oninput=$('cartonQuery').oninput=renderSearch;
 for(const [id,unit] of [['cartonScanEach','each'],['cartonScanCase','case']]){
  $(id).onclick=()=>{
   if($(id).disabled||!inspectionActive()||scanUnit===unit)return;
   scanUnit=unit;clearScanner();$('cartonScan').value='';warn('');render();
   if(matchMedia('(pointer:fine)').matches)focusStage('cartonScan');
  };
 }
 $('cartonScanForm').onsubmit=e=>{e.preventDefault();add($('cartonScan').value);};
 attachMobileCamera({field:$('cartonScan'),l,unlockAudio,focusFrame:()=>inspection.classList.contains('carton-scan-first'),scope:()=>inspectionActive()&&!pendingCase?JSON.stringify([selectionVersion,mode,group?.id,box]):null,submit:add});
 $('cartonFileButton').onclick=$('outboundPickingButton').onclick=()=>$('cartonFile').click();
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
 $('cartonUndo').onclick=()=>{if(group&&!$('cartonUndo').disabled&&work.undo(mode,group,box)){checkpoint();warn('');render();}};
 $('cartonFinish').onclick=async()=>{
  if($('cartonFinish').disabled||!inspectionActive())return;
  const s=selection(),rows=rowList(),hasDifference=rows.some(r=>r.conflict||r.expected!==r.actual);
  if(hasDifference&&!window.confirm(l('차이가 남아 있습니다. 이 범위의 검수를 완료할까요?','Differences remain. Finish inspection for this scope?')))return;
  await persistence.finish(s,hasDifference);
 };
 $('cartonFilter').onchange=()=>{page=0;render();};
 $('cartonPrev').onclick=()=>{page--;render();};$('cartonNext').onclick=()=>{page++;render();};
 $('cartonReport').onclick=()=>{
  if(!reportAvailable())return;
  const s=selection(),last=work.latest(mode,group,box),context=inspectionContext();
  openReport(context,()=>matchesSelection(s)&&reportAvailable()&&
   (s.mode==='outbound'||(s.clearGeneration===persistence.generation()&&last===work.latest(mode,group,box))));
 };
 $('cartonLabelTrigger').onclick=e=>openLabels(e.currentTarget);
 window.addEventListener('beforeunload',e=>{if(work.hasScans('inventory')||drafts.unsaved()){e.preventDefault();e.returnValue='';}});
 return {
  input:{
   root,visible:()=>!root.hidden,
   canScan:()=>inspectionActive()&&!$('cartonScan').disabled,
   back:()=>{if(markers.dismiss())return true;if(loading)return false;back();return true;},
   scan:add,
  },
  reconnectState(){
   if(loading||loadingDemand)return 'busy';
   if(drafts.unsaved()||work.hasUnfinishedWork())return 'carton';
   return combinedReference||outboundDemand.length||work.reference('outbound')||work.reference('inventory')?'reference':'ready';
  },
  connectionContext:()=>['outbound','inventory'].map(kind=>work.reference(kind)),
  applyCombined({file,results,packs,productCatalog,outboundDemand:demand,admission},previous){
   combinedReference={file,packs,productCatalog};
   if(demand?.length){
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
    if((kind!=='outbound'&&work.hasJobs(kind))||(admission&&work.hasScans(kind))){combinedStatus.set(kind,'preserved');retained.push(kind);continue;}
    installReference(kind,file,result.index,admission);
   }
   if(!root.hidden)render();
   return retained;
  },
  open(newMode){invalidateSelection();mode=newMode;outboundKind='single';group=null;box=null;page=0;stage='search';warn('');$('cartonBoxQuery').value=$('cartonQuery').value='';receiptPicker.update(searchIndex(),'',null,{reset:true,mode:newMode});root.hidden=false;root.inert=false;render();
   if(mode==='outbound'){
    if(!view()&&!combinedReference)notice(l('기준 데이터 연결이 필요해요','Connect reference data'));
    void loadDrafts();
   }
   if(mode==='outbound'&&matchMedia('(any-pointer: fine)').matches)focusStage('cartonQuery');
   else root.focus({preventScroll:true});
  },
  hide(){
   referenceRequest?.abort();referenceRequest=null;loading=false;
   demandRequest?.dispose();demandRequest=null;loadingDemand=false;
   invalidateSelection();markers.dismiss();showOutboundOverage();refreshOutboundScopeInfo(document,'');root.hidden=true;root.inert=true;$('outboundReferenceFiles').hidden=true;syncLocation();},
  async startNewRun(){
   const source=view(),kind=mode,version=selectionVersion;
   const current=()=>version===selectionVersion&&source===view()&&kind===mode&&!root.hidden;
   if(!source||!current())return false;
   if(kind==='outbound')await drafts.flush();
   if(!current())return false;
   if(!await persistence.advancedRun(kind,source,current))return false;
   invalidateSelection();work.reset(kind);
   group=null;box=null;receiptPicker.refreshCompletionMarks();showStage('search');
   if(kind==='outbound')draftLoad=drafts.load();
   return true;
  },
  locationMode,
  toggleLocation(){if(locationMode()===null)return false;outboundLocationOn=!outboundLocationOn;render();return true;},
  refresh(){if(!root.hidden)render();},
  printContext(){
   if(inspectionActive())return reportAvailable()?{report:inspectionContext()}:null;
   return !root.hidden&&mode==='outbound'&&group?{dispatch:dispatchContext()}:null;
  },
  labelContext(){return !root.hidden&&mode==='outbound'&&stage==='inspection'&&!completionConflict()&&group&&box!==null?{key:scopeKey(),external:group.external,carton:box,rows:rowList()}:null;}
 };
}
