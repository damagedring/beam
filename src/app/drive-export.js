/* Export is a separate trusted HTTPS origin; only a one-use MessagePort
   crosses the boundary per connection. The main app never loads GIS or contacts Drive. */
export function attachDriveExport({ $, getState, beamL, closeFileMenu, prepareSave, environment = globalThis }) {
 const {window, location, crypto, MessageChannel, setTimeout, clearTimeout, setInterval, clearInterval} = environment;
 const trigger=$('beamDriveExport'),status=$('beamDriveExportStatus'),link=$('beamDriveResult');
 let origin='';
 try{
  const value=trigger.dataset.exportOrigin,url=new URL(value);
  if(url.origin===value&&url.protocol==='https:'&&url.origin!==location.origin&&location.protocol==='https:')origin=url.origin;
 }catch{}
 const report=(ko,en)=>{status.textContent=beamL(ko,en);status.parentElement.hidden=false;};
 const sync=$('beamDriveAutosave'),syncNote=$('beamDriveSyncNote');
 const canSync=!!origin&&trigger.dataset.autosave==='1';
 let session=null;
 function syncControls(){
  sync.disabled=!canSync||(!session&&trigger.disabled);sync.setAttribute?.('aria-checked',String(!!session?.authorized));
  $('beamDriveAutosaveState').textContent=session?.authorized?'ON':'OFF';
  syncNote.textContent=!canSync?beamL('이 버전에서는 작업 이력 자동 저장을 사용할 수 없어요.','Auto-save is unavailable in this build.'):
   session&&!session.authorized?beamL('별도 창에서 Google 계정을 선택해 주세요.','Choose your Google account in the separate window.'):
   session?.authorized?beamL('연결된 동안 새로 완료한 검수만 자동 저장해요.','While connected, new completed inspections are saved automatically.'):
   beamL('이 창을 사용하는 동안 새로 완료한 검수만 저장해요. 새로고침하거나 Google 권한이 만료되면 다시 연결해야 해요.','Saves new completed inspections while this tab is open. Reconnect after refreshing or when Google access expires.');
 }
 const consent=$('beamDriveConsent'),dismiss=$('beamDriveDismiss'),proceed=$('beamDriveProceed'),connect=$('beamDriveConnect');
 dismiss.onclick=()=>consent.close();
 consent.addEventListener('close',()=>$('fileMenuButton').focus({preventScroll:true}));
 trigger.onclick=()=>{
  closeFileMenu(true);if(trigger.disabled)return;
  connect.disabled=!origin||!!session;proceed.disabled=!origin||!!session||!getState().data.raw.length;syncControls();
  $('beamDriveSetupStatus').textContent=!origin?beamL('이 버전에는 Google 연결이 설정되어 있지 않아요.','Google Drive connection is not configured in this build.'):
   !getState().data.raw.length?beamL('계정 연결은 확인할 수 있어요. 수동 저장은 기준 자료 연결 후 가능해요.','You can check the account connection. Manual save needs connected reference data.'):'';
  consent.showModal();dismiss.focus({preventScroll:true});
 };
 sync.onclick=()=>{
  if(session){session.stop(true);return;}
  if(canSync&&!trigger.disabled)launch(false,true);
 };
 connect.onclick=()=>launch(true);
 proceed.onclick=()=>launch(false);
 function pump(active){
  if(session!==active||!active.authorized||active.job||!active.queue.length)return;
  const next=active.queue.shift();
  active.job=next.job;
  try{active.port.postMessage(next);active.deadline=setTimeout(()=>active.stop(true),120_000);}catch{active.stop(true);}
 }
 function queueCompletion(makeLog){
  const active=session;if(!active?.authorized)return;
  try{
   if(active.queue.length>=8)throw Error('queue-full');
   const text=JSON.stringify(makeLog());if(text.length>50_000_000)throw Error('log-too-large');
   const job=crypto.randomUUID().replaceAll('-','');
   active.queue.push({type:'beam-drive/log',nonce:active.nonce,job,text});pump(active);
  }catch{
   active.stop(true);
   report('Drive 자동 저장을 멈췄어요. 브라우저 작업 기록은 그대로예요.','Drive auto-save stopped. Browser records are unchanged.');
  }
 }
 function launch(connectOnly,automatic=false){
  consent.close();if(!origin||trigger.disabled||(!automatic&&!connectOnly&&!getState().data.raw.length))return;
  link.hidden=true;link.removeAttribute('href');
  if(!crypto?.getRandomValues||typeof MessageChannel!=='function'){
   report('이 브라우저에서 분리된 저장 창을 연결할 수 없어요.','This browser cannot connect to the isolated export window.');return;
  }
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  const popup=window.open(origin+'/#nonce='+nonce,'beam-drive-'+nonce,'popup,width=540,height=660');
  if(!popup){
   report('저장 창이 차단됐어요. 팝업을 허용하고 다시 시도하세요.','The export window was blocked. Allow popups and try again.');return;
  }
  let port=null,used=false,ended=false,sent=false;
  trigger.disabled=!automatic;
  report('분리된 Google Drive 저장 창을 기다리는 중…','Waiting for the separate Google Drive window…');
  const active=automatic?{nonce,queue:[],authorized:false,job:null,port:null,deadline:null,stop:shouldCancel=>{
  if(shouldCancel){
   try{port?.postMessage({type:'beam-drive/cancel',nonce});}catch{}
   report(active.job?'자동 저장을 껐어요. 마지막 파일은 Drive에서 확인해 주세요.':'자동 저장을 껐어요.',active.job?'Auto-save is off. Check Drive for the last upload.':'Auto-save is off.');
  }
  stop();
  if(!port)try{popup.close();}catch{}
 }}:null;
 if(active)session=active;syncControls();
 const stop=()=>{
   if(ended)return;ended=true;
   window.removeEventListener('message',accept);
   window.removeEventListener('pagehide',unload);
   clearTimeout(timer);clearInterval(watch);
   port?.close();trigger.disabled=false;if(active){clearTimeout(active.deadline);active.queue.length=0;session=null;}syncControls();
  };
  function unload(){if(active){active.stop(true);return;}if(!sent)port?.postMessage({type:'beam-drive/cancel',nonce});stop();}
  async function accept(event){
   if(ended||used||event.origin!==origin||event.source!==popup||event.data?.type!=='beam-drive/ready'||event.data.nonce!==nonce)return;
   used=true;window.removeEventListener('message',accept);
   const channel=new MessageChannel();port=channel.port1;
   port.onmessage=e=>{
    const message=e.data;if(ended||message?.nonce!==nonce)return;
    const {type,id}=message;
    if(active){
     if(type==='beam-drive/sync-ready'&&!active.authorized){
      active.authorized=true;clearTimeout(timer);syncControls();
      report('자동 저장이 켜졌어요. 새 검수 완료부터 저장해요.','Auto-save is on for newly completed inspections.');
     }else if(type==='beam-drive/log-saved'&&active.job&&active.job===message.job&&typeof id==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(id)){
      link.href='https://drive.google.com/open?id='+encodeURIComponent(id);link.hidden=false;
      clearTimeout(active.deadline);active.job=null;report('검수 이력을 Google Drive에 자동 저장했어요.','Inspection history was saved to Google Drive.');pump(active);
     }else if(['beam-drive/sync-expired','beam-drive/cancel','beam-drive/failed','beam-drive/uncertain'].includes(type)){
      report(active.job?'자동 저장이 멈췄어요. 마지막 파일은 Drive에서 확인해 주세요.':'자동 저장 연결이 끝났어요. 설정에서 다시 연결할 수 있어요.',active.job?'Auto-save stopped. Check Drive for the last upload.':'Auto-save disconnected. Reconnect in settings.');stop();
     }
     return;
    }
    if(type==='beam-drive/connected'&&connectOnly&&!sent){
     report('Google Drive 접근을 확인했어요. 작업 데이터는 전송하지 않았어요.','Google Drive access verified. No work data was sent.');stop();
    }else if(type==='beam-drive/complete'&&!connectOnly&&sent&&typeof id==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(id)){
     link.href='https://drive.google.com/open?id='+encodeURIComponent(id);link.hidden=false;
     report('검수 기록을 Google Drive에 저장했어요.','Inspection records saved to Google Drive.');stop();
    }else if(type==='beam-drive/uncertain'){
     report('저장 결과를 확인하지 못했어요. 다시 저장하기 전에 Google Drive를 먼저 확인하세요.','Could not verify the save. Check Google Drive before trying again.');stop();
    }else if(type==='beam-drive/failed'||type==='beam-drive/cancel'){
     report(type==='beam-drive/cancel'?'Google Drive 저장을 취소했어요.':'Google Drive에 저장하지 못했어요. 저장 창을 확인해 주세요.',type==='beam-drive/cancel'?'Google Drive export was cancelled.':'Could not save to Google Drive. Check the export window.');stop();
    }
   };
   port.start();
   try{
    popup.postMessage({type:'beam-drive/handoff',nonce},origin,[channel.port2]);
    if(active){active.port=port;port.postMessage({type:'beam-drive/sync',nonce});return;}
    if(connectOnly){
     port.postMessage({type:'beam-drive/connect',nonce});
     report('별도 창에서 Google 계정을 선택하세요.','Choose your Google account in the separate window.');return;
    }
    const prepared=await prepareSave({compact:true});
    if(ended)return;
    prepared.assertCurrent();
    const name='Beam-work-'+new Date().toISOString().replace(/\.\d+Z$/,'Z').replaceAll(':','-')+'.json';
    port.postMessage({type:'beam-drive/payload',nonce,name,text:prepared.text});sent=true;
    report('저장 창에서 저장할 Google 계정을 선택하세요.','Choose the Google account in the export window.');
   }catch{
    if(ended)return;
    port.postMessage({type:'beam-drive/cancel',nonce});
    report('이 작업의 검수 기록을 준비하지 못했어요. 기준 자료 연결과 작업 상태를 확인해 주세요.','Could not prepare these records. Check the reference connection and work status.');stop();
   }
  }
  const timeout=()=>{
   if(active){active.stop(true);return;}
   if(!sent)port?.postMessage({type:'beam-drive/cancel',nonce});
   report(sent?'저장 창과 연결이 끝났어요. 다시 저장하기 전에 Google Drive를 확인하세요.':'저장 창 연결이 종료됐어요. 다시 시도해 주세요.',sent?'The export window disconnected. Check Google Drive before retrying.':'The export connection closed. Try again.');stop();
  };
  const timer=setTimeout(timeout,8*60_000),watch=setInterval(()=>{if(popup.closed)timeout();},700);
  window.addEventListener('message',accept);
  window.addEventListener('pagehide',unload,{once:true});
 };
 return {queueCompletion};
}
