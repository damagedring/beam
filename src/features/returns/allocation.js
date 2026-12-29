import { paintInspectionIdentity } from '../../components/inspection-console/status-summary.js';
import {validReturnBoxCollections} from './box-collection-record.js';
import {inspectionEntryKey} from '../../domain/reconcile.js';
import {createReturnBoxCollection} from './box-collection.js';
import {returnsSheetScope,savedReturnConfirmation} from './work-session.js';

export function attachReturnsAllocation({ $, document, Engine, audit, beamL, candidateReceipts, changed, completionMark, draw,
 entryOutcome, esc, excessEntrySet, focusBeamInput, inspectEntry, inspectionCompletion,
 inspectionReportState, isB2C, getLanguage, setLastBarcode, lastKey, makeId, modeAllowsReceipt,
 notice, openUtilityDialog, readScanIndex, receiptDisplay, reconcileView, referenceFingerprintState,
 refreshReportDialog, getReadCache, startNewWork, getState, setState, storeReceiptCandidates,
 tr, uiIndex, workReceiptGate, returnReadOnly, collectionDecision, collectionFlash }) {
var allocationEventId='',allocationSnapshot='',allocationReturnFocus=null;
const uniqueAutoRoute='혼입 유일 후보 자동 배정', temporarySheet=' · 임시 시트';
function asnStoreKey(id){return Engine.getIndex(getState().data).receiptStoreKey.get(id)||'';}
function sameStoreAsns(key){const ids=key?(Engine.getIndex(getState().data).storeReceipts.get(key)||[]):[];const allow=workReceiptGate(),b=isB2C();return ids.filter(id=>allow(id)&&(!b||id===getState().receipt));}
$('newWork').onclick=()=>openUtilityDialog('newWorkDialog','newWork','newWorkClose');
$('saveBeforeNewWork').onclick=()=>$('save').onclick();
$('startNewWork').onclick=startNewWork;

function workAsnNavigation(){
 const key=selectedWorkStoreKey();if(!key)return [];
 const list=sameStoreAsns(key).map(id=>({id,matches:0,fit:0,evidence:[]}));
 const byId=new Map(list.map(item=>[item.id,item]));
 const exceptions=(getState().pending||[]).filter(e=>e.batch===getState().currentBatch&&e.holdForStore===key);
 const groups=new Map();
 for(const event of exceptions){
  const signature=JSON.stringify([event.receipt,event.kind,Engine.eventCode(event),Engine.units(event)]);
  const previous=groups.get(signature);if(previous)previous.count++;else groups.set(signature,{event,count:1});
 }
 for(const {event,count} of groups.values()){
  for(const option of allocationOptions(event)){
   const entry=byId.get(option.id);if(!entry)continue;
   entry.matches+=count;
   if(option.fits){
    entry.fit+=count;
    const {row}=inspectEntry(getState().data,option.id,getState().scans,event);
    const evidence=(row?.name||Engine.eventCode(event))+' ['+Engine.eventCode(event)+'] · '+tr('잔여')+' '+option.remaining+' EA';
    if(entry.evidence.length<5&&!entry.evidence.includes(evidence))entry.evidence.push(evidence);
   }
  }
 }
 return list.sort((a,b)=>b.fit-a.fit||b.matches-a.matches||asnOrderCollator().compare(a.id,b.id));
}
function asnOrderCollator(){return (asnOrderCollator.value??=new Intl.Collator('en',{numeric:true}));}
function drawAsnNavigation(){const list=workAsnNavigation(),index=list.findIndex(o=>o.id===getState().receipt);
 $('asnPosition').textContent=(index<0?'—':String(index+1))+' / '+list.length+' ASN';
 const o=list[index],reason=$('asnNavigationReason');reason.textContent=o?.evidence.length?(getLanguage()==='en'?'Assignable here: ':'현재 ASN 배정 가능: ')+o.evidence.join(' / '):'';reason.hidden=!reason.textContent;
}
function navigateWorkAsn(direction){
 if(getState().receiptLocked||document.querySelector?.('dialog[open]'))return false;
 const list=workAsnNavigation(),index=list.findIndex(o=>o.id===getState().receipt),next=index<0?(direction>0?0:-1):index+direction;if(next<0||next>=list.length)return false;
 // Viewing another ASN must never allocate or move pending/scanned entries.
 getState().receipt=list[next].id;getState().assignment='선택됨';getState().autoPaused=true;setLastBarcode('');changed();draw();return true;
}
$('overviewStatus').onkeydown=e=>{if(e.target!==$('overviewStatus')||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();navigateWorkAsn(e.key==='ArrowRight'?1:-1);}};
function selectedWorkStoreKey(){
 if(getState().receipt)return asnStoreKey(getState().receipt);
 if(!getState().store?.trim())return '';
 const keys=[...new Set(storeReceiptCandidates().map(asnStoreKey).filter(Boolean))];return keys.length===1?keys[0]:'';
}
function storeUnregistered(event,key=selectedWorkStoreKey()){
 if(!key)return false;
 const origin=event.receipt||event.holdOrigin;
 if((origin?asnStoreKey(origin):event.holdForStore||event.workStoreKey)!==key)return false;
 if(Engine.masterInfo(getState().data,event).conflict)return false;
 return ![...candidateReceipts(getState().data,event,{allowMasterSku:true})].some(id=>modeAllowsReceipt(id)&&asnStoreKey(id)===key);
}
function wmsUnverifiedEntries(){
 if(getReadCache()?.has('wms-entries'))return getReadCache().get('wms-entries');
 const key=selectedWorkStoreKey(),batch=getState().currentBatch,seen=new Set(),items=[],assignedIds=readScanIndex(getState().scans).ids;
 const add=(e,held=false)=>{const token=e.id||e;if(seen.has(token))return;seen.add(token);const master=Engine.masterInfo(getState().data,e);items.push({event:e,qty:Engine.units(e),name:master.name||e.name||'상품 정보 없음',brand:master.brand,sku:master.sku||e.sku||'',barcode:Engine.eventCode(e),receipt:e.receipt||'',held,outsideStore:storeUnregistered(e,key)});};
 // Union, never addition of two overlapping counters. Selected ASN includes saved history.
 if(getState().receipt){
  const outside=new Set(reconcileView(getState().data,getState().receipt,getState().scans).filter(row=>row.unregistered&&!row.matchedInAsn).map(row=>row.key));
  if(outside.size)for(const event of readScanIndex(getState().scans).byReceipt.get(getState().receipt)||[]){
   if(outside.has((event.kind==='sku'?'M:':'X:')+Engine.eventCode(event)))add(event);
  }
 }
 // Other assigned orders belong to their own sheets, not this counter.
 for(const e of getState().pending||[]){if(!eventInCurrentMode(e)||getState().receipt&&e.holdOrigin!==getState().receipt)continue;const unassignedUnknown=!e.holdForStore&&(!e.workStoreKey||e.workStoreKey===key)&&![...candidateReceipts(getState().data,e)].some(id=>modeAllowsReceipt(id)&&asnStoreKey(id)===key);if(batch&&e.batch===batch&&key&&(e.holdForStore===key||unassignedUnknown)&&(!e.id||!assignedIds.has(e.id)))add(e,true);}
 const result=items.filter(x=>!hasOtherAsnCandidate(x.event));getReadCache()?.set('wms-entries',result);return result;
}
function currentOrderComparison(rows=reconcileView(getState().data,getState().receipt,getState().scans)){
 if(!getState().receipt)return rows;
 // Older sessions can contain a no-candidate scan held against this ASN.
 // Show it in this order only, without turning pending input into an assigned scan.
 const pending=new Map(),unknown=new Set(),key=selectedWorkStoreKey();
 if(!key)return rows;
 for(const {event:e,qty,name,brand,sku,barcode,held,outsideStore} of wmsUnverifiedEntries()){
  const id=(e.kind==='sku'?'M:':'X:')+Engine.eventCode(e);
  if(outsideStore)unknown.add(id);
  if(!held||e.holdOrigin!==getState().receipt)continue;
  const prior=pending.get(id);
  if(prior)prior.actual+=qty;
  else pending.set(id,{key:id,barcode:e.kind==='sku'?'':barcode,sku,name,brand,expected:0,actual:qty,missing:0,excess:0,unregistered:true,heldDisplay:true,status:'예정 외'});
 }
 if(!pending.size&&!unknown.size)return rows;
 const present=new Set();
 const signal=r=>r.unregistered&&unknown.has(r.key)?{...r,outsideStore:true}:r;
 return [...rows.map(r=>{const held=pending.get(r.key);if(!r.unregistered||!held)return signal(r);present.add(r.key);return signal({...r,actual:r.actual+held.actual,heldDisplay:true});}),...[...pending.values()].filter(x=>!present.has(x.key)).map(signal)];
}

function routeUniqueOrder(id){
 if(getState().receiptLocked||returnReadOnly())return false;
 const all=[...getState().scans,...(getState().pending||[])];if(all.filter(e=>e.id===id).length!==1)return false;
 const e=allocationEvent(id);if(!e||e.receipt||e.batch!==getState().currentBatch)return false;
 const candidates=allocationOptions(e),fits=candidates.filter(o=>o.fits);
 if(fits.length!==1||candidates.some(o=>o.closed))return false;
 const target=fits[0].id,origin=e.receipt||e.holdOrigin||getState().receipt;
 const {holdForStore,holdOrigin,...original}=e,routed={...original,receipt:target,scanOutcome:entryOutcome(getState().data,target,getState().scans,e),allocationConfirmed:true};
 const tabs=Array.isArray(getState().orderTabs)?getState().orderTabs:[];
 const next={...getState(),receipt:target,assignment:'자동 연결',autoPaused:true,orderTabs:[...new Set([...tabs,origin,target].filter(Boolean))],scans:[...getState().scans.filter(x=>x.id!==id),routed],pending:(getState().pending||[]).filter(x=>x.id!==id)};
 const temporary=origin&&origin!==target&&!tabs.includes(target);
 next.audit=[...(getState().audit||[]),{id:makeId(),at:new Date().toISOString(),action:uniqueAutoRoute,events:[{...e}],receipt:target,
  note:origin+' → '+target+(temporary?temporarySheet:'')}];
 // The target came from the current validated reference and this move conserves quantities.
 setState(next);setLastBarcode(lastKey(routed));return true;
}
function eventInCurrentMode(e){const origin=e.receipt||e.holdOrigin;return origin?modeAllowsReceipt(origin):!isB2C();}
function orderTabViewGate(){
 const allowsReceipt=workReceiptGate();
 const {allowsOrder,allowsHeldView}=returnsSheetScope(getState(),asnStoreKey,'store',selectedWorkStoreKey);
 return id=>(allowsReceipt(id)&&allowsOrder(id))||(modeAllowsReceipt(id)&&allowsHeldView(id));
}
function drawOrderWorkspace(){
 const known=Engine.getIndex(getState().data).rawByReceipt;
 const saved=Array.isArray(getState().orderTabs)?getState().orderTabs.filter(id=>typeof id==='string'&&known.has(id)):[];
 const touched=getState().scans.filter(e=>e.batch===getState().currentBatch).map(e=>e.receipt);
 const origins=(getState().pending||[]).filter(e=>e.batch===getState().currentBatch).map(e=>e.holdOrigin).filter(Boolean);
 getState().orderTabs=[...new Set([...saved,...[getState().receipt].filter(id=>known.has(id)),...touched,...origins])];
 const ids=getState().orderTabs.filter(orderTabViewGate());
 $('orderWorkspaceHint').textContent='';
 const heading=$('beamWorkName'),partyRow=known.get(getState().receipt)?.[0],partyEntry=getState().receipt?uiIndex().orderSearch.get(getState().receipt):null;
 const party=isB2C()?partyEntry?.names?.join(' / ')||partyRow?.seller:partyRow?.seller||partyRow?.company||getState().store;
 heading.textContent=party||(getState().receipt?receiptDisplay(getState().receipt)||getState().receipt:'');heading.hidden=!getState().receipt;
 paintInspectionIdentity($('returnInspectorIdentity'),heading.textContent,receiptDisplay(getState().receipt)||getState().receipt);
 const launcher=$('receiptToggle'),canBrowseStore=!isB2C()&&!!asnStoreKey(getState().receipt);
 const label=canBrowseStore?beamL('매장 영수증 보기','View store receipts'):beamL('주문 정보 보기','View order information');
 launcher.hidden=heading.hidden;launcher.title=label;launcher.setAttribute('aria-label',label);
 launcher.setAttribute('aria-haspopup','dialog');launcher.setAttribute('aria-controls','beamFolderReceiptDialog');
 launcher.removeAttribute('aria-expanded');
 const active=$('activeOrderSheet');active.dataset.orderPeek=getState().receipt;
 active.classList.toggle('is-order-active',!!getState().receipt);
 active.setAttribute('aria-label',(getLanguage()==='en'?'Selected order: ':'선택 오더: ')+(receiptDisplay(getState().receipt)||getState().receipt||'External order ID'));
 const rail=$('orderTabs');
 $('activeOrderInfo').dataset.resultsReceipt=getState().receipt;
 const tabs=ids.map(id=>{
  const label=esc(receiptDisplay(id)||id),selected=id===getState().receipt;
  if(selected)return '<div class="return-active-sheet"><div class="return-scope-progress"><span id="returnActiveAsn" class="order-tab-link inspection-sheet-tab" data-order-tab="'+esc(id)+'" title="'+label+'" aria-current="true"><span class="order-key">'+label+'</span><span class="sheet-progress-percent" aria-hidden="true"></span>'+completionMark(id)+'</span></div></div>';
  return '<button type="button" class="order-tab-link inspection-sheet-tab" data-order-tab="'+esc(id)+'" title="'+label+'" aria-controls="orderInspectionPanel"'+(getState().receiptLocked?' disabled':'')+'><span class="order-key">'+label+'</span>'+completionMark(id)+'</button>';
 }).join('');
 if(rail.beamMarkup!==tabs){
  const tools=$('returnSheetTools'),coverage=$('orderCoverage'),results=$('activeOrderInfo');
  // Move stable controls with the active scope; the toolbar stays mounted.
  $('returnSheetRail').append(coverage,results);
  rail.beamMarkup=tabs;rail.innerHTML=tabs;
  const selected=rail.querySelector('.return-active-sheet');tools.hidden=!selected;
  results.hidden=!selected;
  results.setAttribute('aria-describedby',selected?'returnActiveAsn returnInspectionCount':'returnInspectionCount');
  if(selected)selected.querySelector('.return-scope-progress').append(coverage,results);
  if(selected&&rail.clientWidth&&rail.scrollWidth>rail.clientWidth){
   const r=rail.getBoundingClientRect(),tab=selected.getBoundingClientRect();
   if(tab.left<r.left)rail.scrollLeft+=tab.left-r.left-6;
   else if(tab.right>r.right)rail.scrollLeft+=tab.right-r.right+6;
  }
 }
 $('orderInspectionPanel').removeAttribute('aria-labelledby');$('orderInspectionPanel').setAttribute('aria-label',(getLanguage()==='en'?'Selected order inspection: ':'선택 오더 검수: ')+(receiptDisplay(getState().receipt)||getState().receipt||'—'));
}
function closeUndoneAutomaticSheet(work, origin){
 const target=work.receipt;
 if(!target||target===origin)return;
 const touches=event=>event.receipt===target||event.holdOrigin===target;
 if(['scans','pending','archivedScans','archivedPending','confirmations','confirmationCommitments']
    .some(field=>work[field]?.some(touches)))return;
 const note=origin+' → '+target+temporarySheet,undone=new Set();
 for(let i=(work.audit?.length||0)-1;i>=0;i--){
  const item=work.audit[i];
  if(item.receipt!==target)continue;
  if(['ASN 수동 연결','보류 입력 ASN 배정','초과 입력 ASN 재배정'].includes(item.action))return;
  if(item.action==='오더 최근 입력 취소'){
   for(const event of item.events||[])if(event.id)undone.add(event.id);
  }
  if(item.action===uniqueAutoRoute&&item.note===note){
   if(item.events?.some(event=>undone.has(event.id)))work.orderTabs=(work.orderTabs||[]).filter(id=>id!==target);
   return;
  }
 }
}

function switchOrderTab(id){
 if(getState().receiptLocked&&id!==getState().receipt)return false;
 if(!orderTabViewGate()(id))return false;
 // Viewing a sheet is never authority to allocate held input or copy scan events.
 closeUndoneAutomaticSheet(getState(),id);
 getState().receipt=id;getState().assignment='선택됨';getState().autoPaused=true;setLastBarcode('');changed();draw();focusBeamInput('barcode');return true;
}
function hasOtherAsnCandidate(e){return allocationOptions(e).some(o=>(o.fits||o.closed)&&o.id!==(e.receipt||e.holdOrigin||getState().receipt));}
function drawWorkUnverified(){
 const entries=wmsUnverifiedEntries(),value=entries.reduce((n,x)=>n+x.qty,0);
 $('unregistered').textContent=value.toLocaleString();$('unregistered').classList.toggle('quiet',value===0);$('unverifiedScope').textContent='';
 const info=(getLanguage()==='en'?'Unverified barcode':'미확인 바코드')+' '+value+' EA · '+(getLanguage()==='en'?'No assignable order found; entries counted once.':'배정 가능한 오더를 찾지 못한 입력 · 같은 입력은 한 번만 집계');
 $('outsideDetails').toggleAttribute('data-store-unregistered',entries.some(entry=>entry.outsideStore));
 $('outsideDetails').setAttribute('aria-label',info);
 return value;
}

function stageOutsideScans(newEntry=null){
 const key=asnStoreKey(getState().receipt);if(!getState().currentBatch||getState().receiptLocked||(Engine.getIndex(getState().data).storeReceipts.get(key)?.length||0)<2||returnReadOnly())return;
 const rows=reconcileView(getState().data,getState().receipt,getState().scans);
 const outsideKeys=new Set(rows.filter(r=>r.unregistered&&!r.matchedInAsn).map(r=>r.key));
 const outside=(newEntry?[newEntry]:(readScanIndex(getState().scans).byReceipt.get(getState().receipt)||[])).filter(e=>{
  if(e.receipt!==getState().receipt||e.batch!==getState().currentBatch||e.allocationConfirmed||!outsideKeys.has((e.kind==='sku'?'M:':'X:')+Engine.eventCode(e)))return false;
  const {receipt,...entry}=e;
  return hasOtherAsnCandidate({...entry,holdForStore:key,holdOrigin:receipt});
 });
 if(!outside.length)return;
 getState().scans=getState().scans.filter(e=>!outside.includes(e));getState().pending=[...(getState().pending||[]),...outside.map(({receipt,...e})=>({...e,holdForStore:key,holdOrigin:receipt}))];audit('ASN 밖 입력 보류',outside,getState().receipt);
}
// Only whole latest input events entirely within a verified excess may be reassigned.
function excessAllocationSource(event){
 if(!event?.id||!event.receipt||event.batch!==getState().currentBatch||asnStoreKey(event.receipt)!==selectedWorkStoreKey())return false;
 const cacheKey='allocation-excess';
 let eligible=getReadCache()?.get(cacheKey);
 if(!eligible){
  const key=selectedWorkStoreKey();
  eligible=excessEntrySet(getState().data,getState().scans,getState().currentBatch,id=>asnStoreKey(id)===key);
  getReadCache()?.set(cacheKey,eligible);
 }
 return eligible.has(event.id);
}
function allocationEvent(id){return [...(getState().pending||[]),...getState().scans].find(e=>e.id===id);}
function allocationOptions(event){
 const origin=event?.receipt||event?.holdOrigin;
 if(!event?.id||event.batch!==getState().currentBatch||(origin?!modeAllowsReceipt(origin):isB2C()))return [];
 const excess=event.receipt&&excessAllocationSource(event),store=excess?asnStoreKey(event.receipt):event.holdForStore;
 if(!store||store!==selectedWorkStoreKey()||(!excess&&event.receipt))return [];
 const optionsKey='allocation-options';
 let cache=getReadCache()?.get(optionsKey);
 if(!cache&&getReadCache()){cache=new Map();getReadCache().set(optionsKey,cache);}
 const signature=JSON.stringify([event.receipt,event.kind,Engine.eventCode(event),Engine.units(event)]);
 if(cache?.has(signature))return cache.get(signature);
 const options=[];
 if(!Engine.masterInfo(getState().data,event).conflict){
  const allow=workReceiptGate();
  for(const id of candidateReceipts(getState().data,event)){
   if(id===event.receipt||asnStoreKey(id)!==store||!allow(id)||(isB2C()&&id!==getState().receipt))continue;
   const work=getState();
   const active=returnReadOnly(id)||(readScanIndex(work.scans).byReceipt.get(id)||[]).length>0;
   const prior=!active&&(work.workSheets||[]).reduce((latest,sheet)=>savedReturnConfirmation(sheet,id)&&
    (!latest||sheet.workNumber>latest.workNumber)?sheet:latest,null);
   const closed=returnReadOnly(id)||!!prior;
   const {row,actual}=inspectEntry(work.data,id,prior?.scans||work.scans,event);
   if(!row||row.unresolved||row.conflict)continue;
   const remaining=Math.max(0,row.expected-actual);
   options.push({id,expected:row.expected,actual,remaining,closed,
     fits:remaining>=Engine.units(event)&&!closed,productKey:row.key,productCode:row.sku||row.barcode||Engine.eventCode(event)});
  }
 }
 options.sort((a,b)=>Number(b.fits)-Number(a.fits)||a.remaining-b.remaining||a.id.localeCompare(b.id));
 cache?.set(signature,options);
 return options;
}
function readOnlyMixEntries(){
 const receipt=getState().receipt;
 const pending=(getState().pending||[]).filter(event=>event.holdOrigin===receipt||
  event.receipt===receipt);
 return pending.filter(event=>allocationOptions(event).some(item=>item.closed));
}
function allocationReviewEntries(){if(getReadCache()?.has('allocation-entries'))return getReadCache().get('allocation-entries');const result=(getState().pending||[]).filter(e=>allocationOptions(e).some(o=>o.fits)).sort((a,b)=>(a.sequence||0)-(b.sequence||0)||Date.parse(a.at)-Date.parse(b.at));getReadCache()?.set('allocation-entries',result);return result;}
// Allocation dialogs are transient: bind to the immutable reference revision, not a persisted digest.
function allocationFingerprint(){return JSON.stringify([referenceFingerprintState().revision,getState().scans,getState().pending,getState().receipt,getState().currentBatch,getState().receiptLocked]);}
function otherAsnReviewOptions(event,receipt){
 return allocationOptions(event).filter(option=>(option.fits||option.closed)&&option.id!==receipt);
}
function returnMixCovers(event){
 return !$('returnMixNotice').hidden&&event.receipt===getState().receipt&&
  excessAllocationSource(event)&&otherAsnReviewOptions(event,event.receipt).length>0;
}
function otherAsnMix(receipt,rows){
 const cacheKey='other-asn-mix:'+receipt,cache=getReadCache();
 if(cache?.has(cacheKey))return cache.get(cacheKey);
 const pending=[...new Set([...allocationReviewEntries(),...readOnlyMixEntries()])].filter(event=>event.holdOrigin===receipt);
 const assigned=rows.some(row=>!row.unregistered&&row.excess>0)
  ?(readScanIndex(getState().scans).byReceipt.get(receipt)||[]):[];
 const plans=new Map(),optionsBySignature=new Map(),seen=new Set(),collectible=[];
 let units=0,pendingUnits=0;
 // Share candidate lookups, not scan counts: repeated scans are still separate events.
 for(const events of [pending,assigned])for(let i=events.length-1;i>=0;i--){
  const event=events[i];
  if(event.scanOutcome==='accepted'||event.receipt&&!excessAllocationSource(event))continue;
  const signature=JSON.stringify([event.receipt,event.kind,Engine.eventCode(event),Engine.units(event)]);
  const token=event.id||event;
  if(seen.has(token))continue;
  seen.add(token);
  if(!optionsBySignature.has(signature))optionsBySignature.set(signature,otherAsnReviewOptions(event,receipt));
  const options=optionsBySignature.get(signature);
  if(options.length){
   units+=Engine.units(event);
   if(events===pending)pendingUnits+=Engine.units(event);
   if(event.receipt===receipt)collectible.push(event);
  }
  for(const option of options){
   const key=JSON.stringify([option.id,option.productKey||option.productCode]);
   if(!plans.has(key))plans.set(key,{...option,evidence:[]});
   plans.get(key).evidence.push(event);
  }
 }
 const result={plans:[...plans.values()],units,pendingUnits,collectible};
 cache?.set(cacheKey,result);return result;
}
function collectionProjection(rows){
 const {data,receipt,scans,currentBatch,boxCollections=[]}=getState();
 if(!receipt||!currentBatch||returnReadOnly(receipt))return {products:[],plans:[]};
 const projected=rows??reconcileView(data,receipt,scans);
 const {collectible,plans}=otherAsnMix(receipt,projected);
 if(!collectible.length)return {products:[],plans};
 const keyFor=event=>inspectionEntryKey(data,receipt,event);
 const eligible=new Set(collectible.map(keyFor)),groups=new Map();
 for(const event of readScanIndex(scans).byReceipt.get(receipt)??[]){
  if(event.batch!==currentBatch)continue;
  const key=keyFor(event);
  if(!eligible.has(key))continue;
  if(!groups.has(key))groups.set(key,{total:0,events:[]});
  const group=groups.get(key);
  group.total+=Engine.units(event);group.events.push([event.id,Engine.units(event)]);
 }
 const acknowledgedEvents=new Set();
 const products=projected.flatMap(row=>{
  const group=groups.get(row.key);
  // All physically counted units must belong to this work, not another visit.
  if(!group||row.unregistered||row.unresolved||row.conflict||row.excess<=0||group.total!==row.actual)return [];
  const codes=new Set([row.sku,row.barcode].filter(value=>value&&
   inspectEntry(data,receipt,scans,{kind:'code',barcode:value}).row?.key===row.key));
  if(!codes.size)return [];
  const key=JSON.stringify([currentBatch,receipt,row.key]);
  const eventIds=new Set(group.events.map(([id])=>id));
  const relatedPlans=plans.filter(plan=>plan.evidence.some(event=>eventIds.has(event.id)))
   .map(plan=>[plan.id,plan.productKey,plan.expected,plan.actual,plan.closed]).sort();
  const record={batch:currentBatch,receipt,product:row.key,expected:row.expected,events:group.events,plans:relatedPlans};
  if(!validReturnBoxCollections([record],currentBatch))return [];
  const evidence=entry=>JSON.stringify([entry.expected,entry.events,entry.plans]);
  const version=evidence(record);
  if(boxCollections.some(entry=>entry.batch===currentBatch&&entry.receipt===receipt&&
   entry.product===row.key&&evidence(entry)===version)){
   for(const id of eventIds)acknowledgedEvents.add(id);
   return [];
  }
  return [{key,version,record,name:row.name,brand:row.brand,sku:row.sku,barcode:row.barcode,actual:row.actual,codes,eventIds}];
 });
 return {products,plans:plans.filter(plan=>plan.evidence.some(event=>!acknowledgedEvents.has(event.id)))};
}
const collection=createReturnBoxCollection({$,document,l:beamL,choices:()=>collectionProjection().products,decision:collectionDecision,
 acknowledge(product){
  const state=getState(),{data,receipt,scans,boxCollections=[]}=state;
  const {record}=product;
  state.boxCollections=[...boxCollections.filter(entry=>entry.receipt!==record.receipt||entry.product!==record.product),record];
  changed();
  drawReturnMixHint(reconcileView(data,receipt,scans));
 },focus:()=>{const field=$('barcode');if(!field.disabled)field.focus({preventScroll:true});},flash:collectionFlash});
function drawReturnMixHint(rows){
 const notice=$('returnMixNotice'),face=$('returnMixHint'),receipt=getState().receipt;
 const visible=receipt&&!returnReadOnly(receipt),{plans,products}=collectionProjection(rows);
 const outside=visible&&wmsUnverifiedEntries().filter(entry=>entry.outsideStore).reduce((total,entry)=>total+entry.qty,0);
 const mix=plans.length>0;
 notice.hidden=!(outside||mix);notice.dataset.tone=mix?'warning':'neutral';
 const locale=getLanguage()==='en'?'en':'ko';
 const summary=plans.slice(0,3).map(({id,expected,actual,closed,productCode})=>{
  const label=receiptDisplay(id)||id,qty=expected.toLocaleString(locale),seen=actual.toLocaleString(locale);
  const evidence=beamL(productCode+' · '+label+' 입고 예정 '+qty+' EA · 실물 '+seen+' EA',
   productCode+' · '+label+': '+qty+' EA expected · '+seen+' EA counted');
  return closed?evidence+beamL(' · 완료 기록',' · completed record'):evidence;
 });
 if(plans.length>3)summary.push(beamL('외 '+(plans.length-3).toLocaleString(locale)+'건','+'+(plans.length-3).toLocaleString(locale)+' more'));
 const message=[
  outside?beamL('선택 매장 전체 ASN에 미등록 · '+outside+' EA','Not on any ASN for this store · '+outside+' EA'):'',
  mix?beamL('다른 ASN에 포함된 제품이 섞였을 수 있어요.','An item may belong to another ASN.'):'',
  ...summary,
 ].filter(Boolean).join(' · ');
 if(face.textContent!==message)face.textContent=message;
 $('reviewMixAsns').hidden=!mix;
 collection.sync(products);
}
function openMixPreview(){
 const receipt=getState().receipt;
 if(!receipt||returnReadOnly(receipt))return;
 const {plans}=collectionProjection();
 if(!plans.length)return;
 $('mixAsnRows').replaceChildren(...plans.map(({id,productCode,expected,actual,closed})=>{
  const row=document.createElement('li');
  row.textContent=[receiptDisplay(id)||id,productCode,
   beamL('예정 '+expected+' EA · 실물 '+actual+' EA',expected+' EA expected · '+actual+' EA counted'),
   ...(closed?[beamL('완료 기록 (읽기 전용)','Saved completion (read only)')]:[])].join(' · ');
  return row;
 }));
 openUtilityDialog('mixAsnDialog','reviewMixAsns','mixAsnClose');
}
$('reviewMixAsns').onclick=openMixPreview;
function openAllocation(id,origin=null){if(collection.active())return;const e=allocationEvent(id),options=allocationOptions(e);if(!options.some(o=>o.fits)||getState().receiptLocked||returnReadOnly(e?.receipt||e?.holdOrigin))return;
 const excess=!!e.receipt;
 $('allocationTitle').textContent=excess?beamL('초과분 옮기기','Move excess units'):beamL('입력 ASN 배정','Assign entry to ASN');
 $('allocationReport').textContent=beamL('검수 Report','Inspection Report');
 $('allocationReport').hidden=excess||inspectionReportState().mode!=='report';$('allocationKeep').hidden=!excess;
 $('allocationKeep').textContent=beamL('현재 ASN에 그대로 두기','Keep on current ASN');
 allocationEventId=id;allocationReturnFocus=origin;allocationSnapshot=allocationFingerprint();
 $('allocationProduct').textContent=Engine.eventCode(e)+' · '+Engine.units(e)+' EA'+(excess?' · '+(receiptDisplay(e.receipt)||e.receipt):'');
 $('allocationCandidates').innerHTML=options.map(o=>{
  const label=receiptDisplay(o.id)||o.id,move=excess&&o.fits?beamL('이 ASN으로 옮기기','Move to this ASN')+' · ':'';
  return '<button type="button" data-allocate-asn="'+esc(o.id)+'"'+(!o.fits?' disabled':'')+'>'+esc(move+label)+'<small>'+esc(tr('상품 예정')+' '+o.expected+' EA · '+tr('잔여')+' '+o.remaining+' EA')+'</small></button>';
 }).join('');
 $('allocationError').textContent='';
 $('allocationGuidance').textContent=excess
  ?beamL('같은 SKU가 있다는 것만으로 혼입은 아니에요. 혼입이 확인된 경우에만 옮겨 주세요.','A matching SKU is not proof of a mix-up. Move units only after checking the correct ASN.')
  :beamL('잔여 수량을 확인하고 배정할 ASN을 선택하세요.','Check remaining quantities before choosing an ASN.');
 openUtilityDialog('allocationDialog','activityExpand','allocationClose');
}
$('allocationKeep').onclick=()=>$('allocationDialog').close();
function assignHeldEvent(id,target){try{
 if(getState().receiptLocked)throw Error(tr('검수 대상 고정을 먼저 해제해 주세요.'));
 if(allocationSnapshot!==allocationFingerprint())throw Error(tr('검수 데이터가 바뀌었습니다. 창을 닫고 다시 검토하세요.'));
 const e=allocationEvent(id),option=allocationOptions(e).find(o=>o.id===target);
 if(!e||!option?.fits||returnReadOnly(target)||returnReadOnly(e.receipt||e.holdOrigin)||[...getState().scans,...(getState().pending||[])].filter(s=>s.id===id).length!==1)throw Error(tr('배정 후보와 잔여 수량을 다시 확인하세요.'));
 const {holdForStore,holdOrigin,...originalEvent}=e;
 const next={...getState(),receipt:target,assignment:'수동 연결',autoPaused:true,scans:[...getState().scans.filter(s=>s.id!==id),{...originalEvent,receipt:target,scanOutcome:entryOutcome(getState().data,target,getState().scans,e),allocationConfirmed:true}],pending:(getState().pending||[]).filter(s=>s.id!==id)};
 next.audit=[...(getState().audit||[]),{id:makeId(),at:new Date().toISOString(),action:e.receipt?'초과 입력 ASN 재배정':'보류 입력 ASN 배정',events:[{...e}],receipt:target,note:target}];Engine.validateSession(next);setState(next);setLastBarcode(lastKey(getState().scans.find(s=>s.id===id)));changed();draw();allocationReturnFocus=$('overviewStatus');$('allocationDialog').close();$('overviewStatus').focus();return true;
 }catch(err){$('allocationError').textContent=err.message;return false;}}
$('allocationReport').onclick=()=>{const result=refreshReportDialog();if(result.blocked||result.mode!=='report'){notice(result.message,'warning');return;}$('allocationDialog').close();openUtilityDialog('reportDialog','confirmInspection','confirmationText');};
$('allocationCandidates').onclick=e=>{const b=e.target.closest?.('[data-allocate-asn]');if(b&&!b.disabled)assignHeldEvent(allocationEventId,b.dataset.allocateAsn);};
$('allocationDialog').onclose=()=>{if(allocationReturnFocus?.isConnected&&!allocationReturnFocus.disabled)allocationReturnFocus.focus();else $($('activityDialog').open?'activityClose':'activityExpand').focus();};
for(const id of ['scanActivitySection','activityHistory'])$(id).onclick=e=>{const b=e.target.closest?.('[data-assign-event]');if(b&&!b.disabled)openAllocation(b.dataset.assignEvent,b);};


return {collection, allocationEvent, allocationOptions, allocationReviewEntries, asnStoreKey, currentOrderComparison,
 drawAsnNavigation, drawOrderWorkspace, drawReturnMixHint, drawWorkUnverified, eventInCurrentMode, returnMixCovers,
 excessAllocationSource, openAllocation, otherAsnMix, routeUniqueOrder, selectedWorkStoreKey,
 stageOutsideScans, storeUnregistered, switchOrderTab, wmsUnverifiedEntries};
}
