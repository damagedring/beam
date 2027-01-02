import {applyReturnWorkSplit, planReturnWorkSplit} from './work-split.js';
import {validWorkDetails} from './work-details.js';

// Includes the active sheet. Keep creation and backup validation in sync.
export const MAX_RETURN_WORK_SHEETS = 500;
export const returnWorkCapacityMessage = (limit, english) => english
 ? `The ${limit}-work limit was reached. Open an existing work.`
 : `작업 ${limit}개 한도에 도달했어요. 기존 작업을 열어 주세요.`;

export const savedReturnConfirmation = (work, receipt) => receipt
  ? (work.confirmations || []).findLast(item => item.receipt === receipt && item.batch === (work.currentBatch || '')) || null
  : null;

export const workFields=['workName','workWaybill','workNumber','currentBatch','searchMode','receipt','store','storeSelection','receiptLocked','assignment','autoPaused','scans','pending','audit','orderTabs','archivedScans','archivedPending','confirmations','confirmationCommitments','boxCollections'];

// A display scope, not a storage filter. Search still finds work in other stores.
export function returnsSheetScope(work, asnStoreKey, scope='store', legacyStoreKey=()=> ''){
 const isCustomer=work.searchMode==='b2c';
 const keyFor=w=>asnStoreKey(w.receipt)||(
  !w.receipt&&w.storeSelection?.name?JSON.stringify([w.storeSelection.name,w.storeSelection.company||'',w.storeSelection.address||'']):'');
 const store=keyFor(work)||(!isCustomer&&!work.receipt?legacyStoreKey():''),all=scope==='all';
 const allowsHeldView=id=>{
  if(isCustomer||!work.currentBatch)return false;
  const targetStore=asnStoreKey(id);
  if(!targetStore||!work.pending?.some(event=>event.batch===work.currentBatch&&
   event.holdOrigin===id&&event.holdForStore===targetStore))return false;
  // A minimized reference omits the address, and an untyped legacy row also
  // omits the seller and company. Confirm the work's store against the held
  // event's full store key before opening that ASN for viewing.
  const [name,company,address]=JSON.parse(targetStore);
  const selection=work.storeSelection;
  if(selection&&targetStore!==JSON.stringify([selection.name,selection.company||'',selection.address||'']))return false;
  if(!store)return Boolean(selection||work.store?.trim()===name);
  return Boolean(address&&store===JSON.stringify([name,company,'']));
 };
 return {
  allowsOrder:id=>all||isCustomer||id===work.receipt||Boolean(store&&asnStoreKey(id)===store),
  allowsHeldView,
  allowsSheet:sheet=>all||sheet===work||(isCustomer?sheet.searchMode==='b2c':sheet.searchMode!=='b2c'&&Boolean(store&&keyFor(sheet)===store)),
 };
}

export function createWorkSession({
 $, document, requestAnimationFrame, getState, setState, getLanguage, isImportBusy,
 isB2C, selectedWorkStoreKey, modeAllowsReceipt, asnStoreKey, notice,
 receiptDisplay, rawRows, makeId, closeStoreList, closeReceiptList,
 resolvedStoreName, resetWorkView, changed, draw, canSplit, splitScopeAllowed, splitBusy, validateSplit,
}) {
function workHasEntries(){
 if(getState().scans.length||getState().pending?.length||getState().confirmations?.some(c=>c.batch===getState().currentBatch))return true;
 const audit=getState().audit||[];for(let i=audit.length-1;i>=0;i--){if(audit[i].action==='새 작업 시작')break;if(audit[i].events?.length)return true;}
 return false;
}
function workReceiptGate(){
 const b2c=isB2C(),bound=workHasEntries();
 const customer=b2c&&bound?(getState().scans.find(e=>e.receipt)?.receipt||getState().receipt||(getState().audit||[]).findLast(a=>a.events?.length&&a.receipt)?.receipt):'';
 const key=!b2c&&(bound||getState().storeSelection||getState().store?.trim())?selectedWorkStoreKey():'';
 return id=>modeAllowsReceipt(id)&&(b2c?(!customer||id===customer):(!key||asnStoreKey(id)===key));
}
function workAllowsReceipt(id){return workReceiptGate()(id);}
function workContextWarning(){
 notice(getLanguage()==='en'?'Use + New work to change the store, customer, or mode after scanning.':'스캔 후 매장·고객·모드를 바꾸려면 + 새 작업을 열어 주세요.','warning');
 return false;
}
function workSnapshot(s){return Object.fromEntries(workFields.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]]));}
function saveWorkDetails(batch,details){
 if(isImportBusy()||!validWorkDetails(details))return false;
 const state=getState(),active=state.currentBatch===batch;
 const sheets=state.workSheets||[],work=active?state:sheets.find(w=>w.currentBatch===batch);
 if(!work)return false;
 const {workName,workWaybill}=details;
 if((work.workName||'')===workName&&(work.workWaybill||'')===workWaybill)return true;
 const next={...work,workName,workWaybill};
 setState(active?next:{...state,workSheets:sheets.map(w=>w===work?next:w)});
 changed();draw();return true;
}
function splitWork(batch, asn='', apply=false){
 if(isImportBusy()||!canSplit())return {reason:'scope'};
 const state=getState(),sheets=state.workSheets||[],active=state.currentBatch===batch;
 const work=active?workSnapshot(state):sheets.find(w=>w.currentBatch===batch);
 if(!work||work.searchMode==='b2c')return {reason:'scope'};
 const storeFor=id=>{
  const key=asnStoreKey(id);
  if(!key||!splitScopeAllowed(id))return null;
  const [name,company,address]=JSON.parse(key);
  return {key,selection:{name,company,address}};
 };
 if(!asn){
  const rows=new Map();
  for(const event of work.scans||[]){
   if(!rows.has(event.receipt))rows.set(event.receipt,{id:event.receipt,qty:0});
   rows.get(event.receipt).qty+=event.qty??1;
  }
  const stores=new Map([...rows.keys()].map(id=>[id,storeFor(id)]));
  if(new Set([...stores.values()].filter(Boolean).map(s=>s.key)).size<2)return {orders:[]};
  return {orders:[...rows.values()].map(row=>({...row,label:receiptDisplay(row.id)||row.id,store:stores.get(row.id)?.selection?.name||''}))};
 }
 if(sheets.length+1>=MAX_RETURN_WORK_SHEETS)return {reason:'capacity'};
 const plan=planReturnWorkSplit(work,asn,storeFor);
 if(plan.reason||!apply)return plan;
 if(splitBusy(batch,asn))return {reason:'evidence'};
 const moving=new Set(plan.moved.map(e=>e.id));
 const others=[...sheets,state].filter(w=>w.currentBatch!==batch);
 if(others.some(w=>['scans','pending','archivedScans','archivedPending'].some(k=>w[k]?.some(e=>moving.has(e.id))))||
    work.archivedScans?.some(e=>moving.has(e.id)))return {reason:'evidence'};
 const nextBatch=makeId(),nextNumber=1+Math.max(state.workNumber||1,...sheets.map(w=>w.workNumber));
 const {parent,child}=applyReturnWorkSplit(work,asn,plan,nextBatch,nextNumber);
 const next=active?{...state,...parent,workSheets:[...sheets,child]}
  :{...state,workSheets:[...sheets.map(w=>w===work?parent:w),child]};
 try{validateSplit(next);}catch{return {reason:'evidence'};}
 setState(next);
 if(active){
  $('store').value=parent.store;$('customerQuery').value='';resetWorkView();
 }
 changed();draw();return {batch:nextBatch,number:nextNumber};
}
function workLabel(w){
 if(w.workName)return w.workName;
 const base=(getLanguage()==='en'?'Work ':'작업 ')+(w.workNumber||1);
 const target=w.searchMode==='b2c'?(w.receipt?getState().customerNames?.[w.receipt]?.[0]||receiptDisplay(w.receipt)||w.receipt:''):w.storeSelection?.name||w.store||rawRows(w.receipt)[0]?.seller||'';
 return base+(target?' · '+target:'');
}
function normalizedActiveWork(w){
 if(!w.currentBatch)w.currentBatch=makeId();
 w.workNumber??=1;
 const normalize=(events)=>{const current=[],older=[];for(const event of events||[]){if(event.batch&&event.batch!==w.currentBatch)older.push(event);else current.push(event.batch?event:{...event,batch:w.currentBatch});}return [current,older];};
 for(const [key,archived] of [['scans','archivedScans'],['pending','archivedPending']]){
  const [current,older]=normalize(w[key]);w[key]=current;if(older.length)w[archived]=[...(w[archived]||[]),...older];
 }
 return w;
}
function drawWorkTabs(){
 getState().currentBatch??=makeId();getState().workNumber??=1;
 const tabs=[...(getState().workSheets||[]),getState()].sort((a,b)=>a.workNumber-b.workNumber);
 const label=getLanguage()==='en'?'Return work sheets':'반품 작업 시트';$('workDeck').setAttribute('aria-label',label);
 $('beamNewWorkLabel').textContent=getLanguage()==='en'?'New work':'새 작업';$('newWorkTab').disabled=!!isImportBusy()||tabs.length>=MAX_RETURN_WORK_SHEETS;
 const visible=tabs.filter(returnsSheetScope(getState(),asnStoreKey,'store',selectedWorkStoreKey).allowsSheet);
 const shown=workLabel(getState()),key=JSON.stringify([getLanguage(),shown,visible.map(w=>[w.currentBatch,workLabel(w),w===getState()])]);if($('workTabs').dataset.renderKey!==key){
  const strip=$('workTabs'),active=document.activeElement?.dataset?.workTab;
  strip.dataset.renderKey=key;strip.replaceChildren(...visible.map(w=>{const b=document.createElement('button');b.type='button';b.className='work-tab';b.dataset.workTab=w.currentBatch;b.textContent=workLabel(w);b.title=b.textContent;b.setAttribute('aria-pressed',String(w===getState()));if(w===getState())b.setAttribute('aria-current','true');b.setAttribute('aria-controls','orderInspectionPanel');return b;}));if(active)[...strip.children].find(b=>b.dataset.workTab===active)?.focus({preventScroll:true});
 }
 const strip=$('workTabs'),current=[...strip.children].find(b=>b.dataset.workTab===getState().currentBatch);
 const visibleKey=JSON.stringify([getState().currentBatch,shown,strip.clientWidth]);
 if(current&&strip.dataset.visibleWork!==visibleKey){
  strip.dataset.visibleWork=visibleKey;
  const bounds=strip.getBoundingClientRect(),rect=current.getBoundingClientRect();
  if(rect.left<bounds.left)strip.scrollLeft-=bounds.left-rect.left;
  else if(rect.right>bounds.right)strip.scrollLeft+=rect.right-bounds.right;
 }
 $('workScopeBar').setAttribute('aria-label',shown);
}
let requestedBatch;
function switchWorkTab(id,create=false){
 if(isImportBusy())return false;
 const current=workSnapshot(getState()),sheets=getState().workSheets||[];
 if(!create&&id===current.currentBatch)return true;
 if(create&&sheets.length+1>=MAX_RETURN_WORK_SHEETS){
  notice(returnWorkCapacityMessage(MAX_RETURN_WORK_SHEETS,getLanguage()==='en'),'warning');
  return false;
 }
 const other=create?{currentBatch:makeId(),workNumber:1+Math.max(getState().workNumber||1,...sheets.map(s=>s.workNumber)),searchMode:getState().searchMode||'b2b',receipt:'',store:'',assignment:'',autoPaused:false,receiptLocked:false,scans:[],pending:[],audit:[],orderTabs:[],confirmations:[]}:sheets.find(w=>w.currentBatch===id);
 if(!other)return false;
 requestedBatch=create?other.currentBatch:null;
 closeStoreList();closeReceiptList();
 for(const field of workFields)delete getState()[field];
 setState({...getState(),...other,workSheets:[...sheets.filter(w=>w!==other),current]});
 $('store').value=getState().store||resolvedStoreName();$('customerQuery').value='';$('barcode').value='';resetWorkView();
 changed();draw();notice('');
 if(create)(isB2C()?$('customerQuery'):$('store')).focus();else [...$('workTabs').children].find(b=>b.dataset.workTab===id)?.focus({preventScroll:true});
 return true;
}
function startNewWork(){
 if(!switchWorkTab('',true))return;
 $('newWorkDialog').close();
 requestAnimationFrame(()=> (isB2C()?$('customerQuery'):$('store')).focus());
 notice(getLanguage()==='en'?'New work sheet opened. The previous sheet is unchanged.':'새 작업 시트를 열었어요. 이전 시트의 기록은 그대로예요.');
}
function activeWorkAudit(){
 const audit=getState().audit||[];let start=0;
 for(let i=audit.length-1;i>=0;i--)if(audit[i].action==='새 작업 시작'){start=i+1;break;}
 return audit.slice(start);
}

 return {splitWork,saveWorkDetails,workHasEntries, workReceiptGate, workAllowsReceipt, workContextWarning, workSnapshot,
  workLabel, normalizedActiveWork, drawWorkTabs, switchWorkTab, startNewWork, activeWorkAudit,
  requestedWork:batch=>!!batch&&batch===requestedBatch,consumeRequest:()=>{requestedBatch=null;}};
}
