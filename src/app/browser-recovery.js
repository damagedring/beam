import { createReturnReinspectionStorage } from '../features/returns/reinspection-storage.js';
import { createBrowserRecovery, createReturnsRecoveryScope, hasRecoveryRecords, localReturnsRecoveryKey, offerRecoveryDraft } from '../features/returns/recovery.js';

export function attachReturnsRecovery({
 $,document,window,beamL,isEnglish,getState,noticeStrips,store,workspaceId,WorkDelta,validateSession,index,
 finishBrowserRecovery,resumeCorrection,afterRestore,uiConfirm,makeId,openUtilityDialog,
 recoveryWorkspace=()=>workspaceId,
}){
function hasBrowserRecoveryWork(){return hasRecoveryRecords(getState());}
let lastRecoveryNotice='';
function paintBrowserRecovery({kind,draft}){
 const panel=$('beamRecoveryPanel'),message=$('beamRecoveryStatus'),restore=$('beamRecoverDraft'),keep=$('beamKeepDraft'),discard=$('beamDiscardDraft'),connect=$('beamRecoveryConnect'),saved=$('beamRecoverySaved');
 const time=draft&&Number.isFinite(Date.parse(draft.savedAt))?new Date(draft.savedAt).toLocaleString(isEnglish()?'en':'ko'):'';
 const notes={
  'needs-raw':beamL('이 브라우저에 복구본이 있어요. 저장할 때 쓴 기준 자료를 연결하세요.','Recovery available. Connect the reference data used to save it.'),
  offer:beamL('복구 가능한 작업','Recoverable work')+(time?' · '+time:''),
  other:beamL('현재 기준 자료와 일치하는 복구본이 없어요. 다른 기준 자료의 복구본은 그대로 남아 있어요.','No recovery matches this reference data. Other recovery records are unchanged.'),
  restored:beamL('이 브라우저의 작업을 복구했어요.','Recovered work from this browser.'),
  discarded:beamL('이 브라우저의 복구본을 폐기했어요.','Discarded the browser recovery copy.'),
  invalid:beamL('복구본 형식을 확인할 수 없어요.','The recovery format could not be verified.'),
  conflict:beamL('다른 창에서 복구본이 바뀌었어요. 이 창에서는 변경하지 않았어요.','Another tab changed this recovery. This tab did not modify it.'),
  unavailable:beamL('브라우저 자동 저장을 사용할 수 없어요. 별도로 작업파일을 저장해 주세요.','Browser autosave is unavailable. Save a separate work file.'),
  'restore-error':beamL('이 복구본을 적용할 수 없어요. 현재 작업은 그대로예요.','This recovery could not be applied. Your current work is unchanged.'),
  'discard-error':beamL('복구본을 폐기하지 못했어요. 다시 시도해 주세요.','The recovery copy could not be discarded. Try again.'),
 };
 const text=notes[kind]||'',needsRaw=kind==='needs-raw'||(kind==='discard-error'&&!getState().data.raw.length&&draft?.key!==localReturnsRecoveryKey);
 const canRecover=!!draft&&!needsRaw&&['offer','restore-error','discard-error'].includes(kind);
 const canDiscard=!draft?.correction&&typeof draft?.revision==='string';
 const persistent=needsRaw||canDiscard||canRecover;
 const result=!persistent&&text&&lastRecoveryNotice!==kind?{text,tone:kind==='discarded'||kind==='restored'?'info':'warning'}:null;
 noticeStrips.syncRecovery(panel,persistent,result);
 const turning=panel.classList.contains('is-handing-off');
 if(!turning&&message.textContent!==(persistent?text:''))message.textContent=persistent?text:'';
 if(!turning){connect.hidden=!needsRaw;restore.hidden=!canRecover;keep.hidden=!!draft?.correction||!canRecover||!hasBrowserRecoveryWork();discard.hidden=!canDiscard;}
 connect.textContent=beamL('기준 자료 연결','Connect reference data');
 restore.textContent=beamL('작업 복구','Recover work');
 keep.textContent=beamL('현재 작업으로 대체','Replace with current work');
 discard.textContent=beamL('복구본 폐기','Discard recovery');
 lastRecoveryNotice=kind;
 const announce=kind==='saved'?beamL('이 브라우저에 검수 기록 자동 저장됨','Inspection records autosaved in this browser.'):'';
 if(saved.textContent!==announce)saved.textContent=announce;
}
if(typeof window.ResizeObserver==='function'){
 const recoveryPanel=$('beamRecoveryPanel');
 new window.ResizeObserver(([entry])=>{
  if(entry.contentRect.height)recoveryPanel.style.setProperty('--notice-depth',entry.contentRect.height/2+'px');
 }).observe(recoveryPanel);
}
function confirmBrowserRecoveryDiscard(){
 const dialog=$('beamDiscardRecoveryDialog');
 if(dialog.open||typeof dialog.showModal!=='function')return Promise.resolve(false);
 return new Promise(resolve=>{
  const settle=()=>resolve(dialog.returnValue==='discard');
  dialog.returnValue='';
  dialog.addEventListener('close',settle,{once:true});
  try{dialog.showModal();}
  catch{dialog.removeEventListener('close',settle);resolve(false);}
 });
}

let selectedScope,selectedStore;
function scopedFor(context){
 const owner=context?.owner??recoveryWorkspace();
 if(!owner)return null;
 if(selectedScope?.owner!==owner)selectedScope={owner,api:createReturnsRecoveryScope({
  state:getState,workspaceId:owner,preparePayload:WorkDelta.preparePayload,validateEnvelope:WorkDelta.validateEnvelope,
  validateSession,index,finish:next=>finishBrowserRecovery(next,false),
 })};
 return selectedScope.api;
}
const browserRecovery=createBrowserRecovery({
 get store(){
  const selected=store();
  if(selectedStore?.source!==selected){
   selectedStore={source:selected,api:{...selected,write:createReturnReinspectionStorage(selected).writePublishedCheckpoint}};
  }
  return selectedStore.api;
 },
 enabled:()=>!!recoveryWorkspace(),
 context:()=>{
  const {data,customerNames}=getState();
  return {reference:data,names:customerNames,owner:recoveryWorkspace()};
 },
 scopedFor,
 reference:WorkDelta.recoveryReference,
 hasWork:hasBrowserRecoveryWork,shouldOffer:offerRecoveryDraft,
 prepare:scans=>WorkDelta.prepareSave({compact:true,scans}),
 prepareRestore:WorkDelta.prepareRestore,
 confirmRestore:()=>!hasBrowserRecoveryWork()||uiConfirm(beamL('복구본으로 현재 검수 기록을 바꿀까요? 기준 자료는 유지됩니다.','Replace the current inspection records with this recovery? Reference data is kept.')),
 confirmDiscard:confirmBrowserRecoveryDiscard,
 confirmReplace:()=>uiConfirm(beamL('이 기준 자료의 이전 복구본을 현재 검수 기록으로 바꿀까요?','Replace the previous recovery for this reference data with the current inspection records?')),
 finishRestore:plan=>finishBrowserRecovery(WorkDelta.finalizeRestore(plan)),
 resumeCorrection,afterRestore,
 id:makeId,now:()=>new Date().toISOString(),paint:paintBrowserRecovery,
});
$('beamRecoverDraft').onclick=()=>browserRecovery.recover();
$('beamKeepDraft').onclick=()=>browserRecovery.replace();
$('beamRecoveryConnect').onclick=()=>openUtilityDialog('dataDialog','beamRecoveryConnect','openWorkbook');
$('beamDiscardDraft').onclick=async()=>{
 if(await browserRecovery.discard()&&($('beamRecoveryPanel').hidden||$('beamRecoveryPanel').inert)){
  const toggle=$('workSidebarToggle');
  (toggle.hidden?$('beamHome'):toggle).focus({preventScroll:true});
 }
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)void browserRecovery.flush();});
window.addEventListener('pagehide',()=>{void browserRecovery.flush();});
void browserRecovery.flush();
 return browserRecovery;
}

export async function listUnfinishedReturns(browserRecovery, {after, limit}, l, reconnect) {
 const page=await browserRecovery.listRecovery({after,limit});
 return {
  next:page.next,
  entries:page.rows.map(row=>({
   id:row.key, label:row.summary?.receipt||l('반품 검수 기록','Returns checkpoint'), savedAt:row.savedAt,
   detail:row.correction?l('재검수 진행 중','Correction in progress'):'',
   progress:row.summary?[
    row.summary.quantity?row.summary.quantity.toLocaleString()+' EA':'',
    row.summary.pending?row.summary.pending.toLocaleString()+l('건 배정 필요',' awaiting assignment'):'',
   ].filter(Boolean).join(' · '):'',
   state:row.damaged?'damaged':row.reconnect?'reconnect':'saved',
   resume:still=>row.reconnect?reconnect(row,still):browserRecovery.recoverSelection(row,still),
  })),
 };
}
