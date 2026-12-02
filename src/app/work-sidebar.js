export function attachWorkSidebar({
 $,document,window,getStorage,getState,isImportBusy,isDirty,beamKnownJobs,beamKnownAsns,workLabel,
 navigation,receiptDisplay,beamIcon,beamL,closeFileMenu,closeOrderInfo,beamNewSearch,beamView,
 switchWorkTab,switchOrderTab,notice,focusBeamInput,
}){
function beamDrawJobs(){
 const state=getState(),jobs=$('beamJobs');
 jobs.replaceChildren(...beamKnownJobs().filter(w=>w.receipt||w.store||w.scans?.length||w.pending?.length||w.audit?.length).map(w=>{
  const group=document.createElement('div');group.className='beam-job';
  const item=document.createElement('button');item.type='button';item.className='beam-job-btn';item.dataset.work=w.currentBatch;
  const title=document.createElement('span');title.className='beam-job-name';title.textContent=workLabel(w);item.title=title.textContent;
  const mode=document.createElement('span');mode.className='beam-job-mode';mode.textContent=w.searchMode==='b2c'?'B2C':'B2B';
  item.append(title,mode);
  if(w===state&&navigation.isInspection())item.setAttribute('aria-current','true');
  group.append(item);
  for(const id of beamKnownAsns(w)){
   const b=document.createElement('button');b.type='button';b.className='beam-job-asn';b.dataset.work=w.currentBatch;b.dataset.asn=id;
   const complete=w.confirmations?.some(c=>c.receipt===id&&c.batch===w.currentBatch);
   b.textContent=receiptDisplay(id)||id;
   if(complete){b.insertAdjacentHTML('beforeend',beamIcon('check'));b.setAttribute('aria-label',b.textContent+' · '+beamL('검수 완료','Inspection complete'));}
   if(w===state&&id===state.receipt&&navigation.isInspection())b.setAttribute('aria-current','true');
   group.append(b);
  }
  return group;
 }));
 if(!jobs.children.length){const p=document.createElement('p');p.textContent=beamL('시작한 작업이 아직 없어요.','No work started yet.');jobs.append(p);}
}
const beamRailKey='beam:work-sidebar:v1';
let onHome=true,wantsSidebar=false;
function paintSidebar(){
 const open=!onHome&&wantsSidebar;
 const pane=$('beamSidebar'),toggle=$('workSidebarToggle');
 pane.hidden=pane.inert=!open;
 toggle.hidden=onHome;
 document.body.dataset.beamRailOpen=String(open);toggle.setAttribute('aria-expanded',String(open));
 if(open)beamDrawJobs();
}
function beamSetSidebar(open){
 if(onHome)return;
 wantsSidebar=open;paintSidebar();
 try{getStorage().setItem(beamRailKey,open?'open':'closed');}catch{}
}
try{wantsSidebar=getStorage().getItem(beamRailKey)==='open';}catch{}
navigation.watchView(view=>{onHome=view==='home';paintSidebar();});
$('workSidebarToggle').onclick=()=>{closeFileMenu();closeOrderInfo();beamSetSidebar($('beamSidebar').hidden);if(!$('beamSidebar').hidden)$('beamSidebarClose').focus({preventScroll:true});else $('fileMenuButton').focus({preventScroll:true});};
$('beamSidebarClose').onclick=()=>{beamSetSidebar(false);$('fileMenuButton').focus({preventScroll:true});};
$('beamNewWork').onclick=()=>beamNewSearch(true);

$('beamJobs').onclick=e=>{
 const b=e.target.closest('[data-work]');if(!b||isImportBusy())return;
 beamView(false);
 if(getState().currentBatch!==b.dataset.work&&!switchWorkTab(b.dataset.work)){beamView(true);return;}
 if(b.dataset.asn&&b.dataset.asn!==getState().receipt&&!switchOrderTab(b.dataset.asn)){notice(beamL('검수 대상 고정을 먼저 해제해 주세요.','Unlock the current order first.'),'warning');return;}
 focusBeamInput('barcode');
};
$('beamSaveHint').onclick=async()=>{
 const b=$('beamSaveHint');b.disabled=true;try{await $('save').onclick();}finally{b.disabled=false;beamSaveState();if(b.hidden){($('sheetWorkspace').hidden?$('fileMenuButton'):$('barcode')).focus({preventScroll:true});}}
};
function beamSaveState(){
 const b=$('beamSaveHint'), label=beamL('변경사항 저장','Save changes');b.setAttribute('aria-label',label);b.title=label;
 b.hidden=!isDirty()||/다운로드 요청됨|download requested/i.test($('saved').textContent);
}
new window.MutationObserver(beamSaveState).observe($('saved'),{childList:true,subtree:true,characterData:true});
 return { drawJobs:beamDrawJobs, updateSave:beamSaveState };
}
