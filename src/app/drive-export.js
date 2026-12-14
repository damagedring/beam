import { beginServerSync, driveSessionAvailable } from './drive-session-client.js';
import { renderLastSync } from './cloud-sync-status.js';

function validReferenceFile(file){
 const {name,bytes}=file??{};
 return typeof name==='string'&&name.length<=255&&!(/[\\/\x00-\x1f]/).test(name)&&/\.(xlsx|xlsm|json)$/i.test(name)&&
  bytes instanceof ArrayBuffer&&bytes.byteLength>0&&bytes.byteLength<=(/\.json$/i.test(name)?2_000_000:30*1024*1024);
}

/* Export is a separate trusted HTTPS origin; only a one-use MessagePort
   crosses the boundary per connection. The main app never loads GIS or contacts Drive. */
export function attachDriveExport({ $, getState, beamL, closeFileMenu, prepareSave, importReference, delivery, personal=()=>true, onAuthorityChange=()=>{}, environment = globalThis }) {
 const {window, location, crypto, MessageChannel, setTimeout, clearTimeout, setInterval, clearInterval} = environment;
 const trigger=$('beamDriveExport'),status=$('beamDriveExportStatus'),link=$('beamDriveResult');
 let origin='';
 try{
  const value=trigger.dataset.exportOrigin,url=new URL(value);
  if(url.origin===value&&url.protocol==='https:'&&url.origin!==location.origin&&location.protocol==='https:')origin=url.origin;
 }catch{}
 const serverSync=driveSessionAvailable&&trigger.dataset.driveSession==='1'&&location.protocol==='https:';
 if(serverSync)origin=location.origin;
 const cloud=$('beamCloudGoogle'),cloudSync=$('beamCloudGoogleSync');
 if(origin){cloud.hidden=false;$('beamCloudDriveSettings').hidden=false;}
 const report=(ko,en)=>{status.textContent=beamL(ko,en);status.parentElement.hidden=false;};
 const queued=['Drive 자동 쓰기는 보류 중이에요. 새 검수 완료 기록은 이 브라우저의 대기열에 남아요.',
  'Automatic Drive writes are on hold. New inspection completions stay queued in this browser.'];
 const reportReady=()=>report(...queued);
 const sync=$('beamDriveAutosave'),syncNote=$('beamDriveSyncNote');
 const importDrive=$('beamDriveImport');
 const canSync=!!origin&&trigger.dataset.autosave==='1';
 let session=null;
 const setSession=value=>{
  const previous=session?.authority;session=value;
  if(previous!==session?.authority)onAuthorityChange();
 };
 const consent=$('beamDriveConsent'),dismiss=$('beamDriveDismiss'),proceed=$('beamDriveProceed'),connect=$('beamDriveConnect');
 const setup=$('beamDriveSetupStatus'),target=$('beamDriveTarget'),historyLink=$('beamDriveHistoryLink');
 const syncOptions=$('beamDriveSyncOptions'),manualNote=$('beamDriveManualNote');
 function label(button,ko,en){
  button.textContent=beamL(ko,en);
  if(button.dataset){button.dataset.ko=ko;button.dataset.en=en;}
 }
 function syncControls(){
  if(!origin)return;
  renderLastSync(cloudSync,session?.lastSavedAt,beamL);
  if(!canSync)return;
  const active=session,authorized=!!active?.authorized,live=!!active?.auto&&authorized;
  if(importDrive){
   importDrive.hidden=!authorized||!active.referenceImport;
   importDrive.disabled=!!active?.referenceJob;
  }
  syncOptions.hidden=!authorized;manualNote.hidden=true;
  const firstConnect=!active;
  const action=$('beamDriveExportAction');
  action.hidden=!firstConnect;
  trigger.classList.toggle('beam-drive-enable',firstConnect);
  action.textContent=beamL('자동 동기화 켜기','Enable auto-sync');
  $('beamDriveExportGear').toggleAttribute('hidden',firstConnect);
  const triggerLabel=firstConnect?beamL('Google Drive 자동 동기화 켜기','Enable Google Drive auto-sync'):beamL('Google Drive 설정','Google Drive settings');
  trigger.setAttribute('aria-label',triggerLabel);
  trigger.title=triggerLabel;
  if(firstConnect&&!serverSync){trigger.removeAttribute('aria-haspopup');trigger.removeAttribute('aria-controls');}
  else{trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls','beamDriveConsent');}
  proceed.hidden=!authorized;
  sync.disabled=!authorized;
  sync.setAttribute('aria-checked',String(live));
  $('beamDriveAutosaveState').textContent=live?'ON':'OFF';
  proceed.disabled=!authorized||!!active.job;
  connect.disabled=!!active&&!authorized&&!serverSync;
  label(proceed,'지금 동기화','Sync now');
  if(authorized)label(connect,'연결 끊기','Disconnect');
  else if(serverSync&&active)label(connect,'연결 취소','Cancel connection');
  else label(connect,'자동 동기화 켜기','Enable auto-sync');
  if(authorized)setup.textContent=beamL('접근 허용 완료','Access granted');
  else if(active)setup.textContent=serverSync?beamL('Google 로그인을 마쳐 연결을 확인해 주세요.','Finish signing in to verify the connection.'):beamL('별도 창에서 Google 계정과 저장 위치를 선택해 주세요.','Choose your Google account and destination in the other window.');
  else setup.textContent=(serverSync?beamL('Beam 서버를 거쳐 내 드라이브의 검수 이력을 확인할 수 있어요.','Beam can check inspection history in My Drive through its server.')+' ':'')+beamL(...queued);
  target.hidden=!authorized;historyLink.hidden=!authorized||!active?.id;
  if(authorized){
   target.textContent=(active.folder||beamL('내 드라이브','My Drive'))+' / '+active.name;
   if(active.id)historyLink.href='https://drive.google.com/open?id='+encodeURIComponent(active.id);
  }
  syncNote.textContent=active?.notice??(authorized?beamL(...queued):'');
  renderLastSync($('beamDriveLastSaved'),active?.lastSavedAt,beamL);
 }
 dismiss.onclick=()=>consent.close();
 consent.addEventListener('close',()=>($('dataDialog').open?trigger:$('fileMenuButton')).focus({preventScroll:true}));
 trigger.onclick=()=>{
  closeFileMenu(false);if(trigger.disabled)return;
  if(canSync){if(!session&&!serverSync){launch(false,true);return;}syncControls();}
  else{
   connect.disabled=!origin;proceed.disabled=!origin||!getState().data.raw.length;
   setup.textContent=!origin?beamL('이 버전에는 Google 연결이 설정되어 있지 않아요.','Google Drive is not configured in this build.'):
    !getState().data.raw.length?beamL('계정은 연결할 수 있어요. 수동 저장은 기준 자료 연결 후 가능해요.','Manual save needs connected reference data.'):'';
  }
  consent.showModal();dismiss.focus({preventScroll:true});
 };
 if(importDrive)importDrive.onclick=()=>{
  const active=session;
  if(!active?.authorized||!active.referenceImport||active.referenceJob||!importReference)return;
  const job=crypto.randomUUID().replaceAll('-','');
  const work=getState();
  active.referenceJob={job,data:work.data,batch:work.currentBatch};syncControls();
  try{
   active.port.postMessage({type:'beam-drive/reference-start',nonce:active.nonce,job,maxFiles:2});
   active.referenceDeadline=setTimeout(()=>{
    active.referenceJob=null;syncControls();
    try{active.port.postMessage({type:'beam-drive/reference-abort',nonce:active.nonce,job});}catch{}
    report('파일 선택 시간이 지났어요. 다시 시도해 주세요.','File selection timed out. Try again.');
   },120_000);
   try{active.focusExporter?.();}catch{}
   report('Google Drive 탭에서 불러올 파일을 골라 주세요.','Choose the files in the Google Drive tab.');
  }catch{active.referenceJob=null;syncControls();report('Drive 탭을 열 수 없어요. 다시 연결해 주세요.','Cannot reach the Drive tab. Reconnect and try again.');}
 };
 sync.onclick=()=>{
  if(!session?.authorized)return;
  session.auto=!session.auto;
  if(!session.auto)session.manual=false;
  else{session.paused=false;void pump(session);}
  syncControls();
 };
 connect.onclick=()=>{
  if(!canSync){launch(true);return;}
  if(session){session.stop(true);return;}
  launch(false,true);
 };
 proceed.onclick=()=>{
  if(!canSync){launch(false);return;}
  if(!session?.authorized||session.job)return;
  session.paused=false;session.manual=true;
  void pump(session,true);
 };
 function syncNotice(active,ko,en,show=true){
  active.notice=beamL(ko,en);
  syncControls();
  if(show)report(ko,en);
 }
 function transmit(active,next,entry=null){
  active.job=next.job;active.entry=entry;
  syncNotice(active,'동기화 중…','Syncing…',false);
  try{active.port.postMessage(next);active.deadline=setTimeout(()=>active.stop(true),120_000);}catch{active.stop(true);}
 }
 const canSend=active=>session===active&&active?.authority&&!active.job&&!active.paused&&personal();
 async function pump(active,check=false){
  if(!canSend(active))return;
  if(active.reading){active.wake=check?2:active.wake||1;return;}
  active.reading=true;
  try{
   const entry=await delivery.next(active.authority,active.manual);
   if(!canSend(active))return;
   if(entry&&(active.auto||active.manual)){
    const job=entry.owner.revision.replaceAll('-','');
    transmit(active,{type:'beam-drive/log',nonce:active.nonce,job,text:entry.text},entry);
   }else if(entry)syncNotice(active,'동기화 대기 중인 검수 이력이 있어요.','Inspection history is waiting to sync.',false);
   else if(check)transmit(active,{type:'beam-drive/history-check',nonce:active.nonce,job:crypto.randomUUID().replaceAll('-','')});
   else active.manual=false;
  }catch{
   if(session===active)syncNotice(active,'동기화 대기열을 읽을 수 없어요.','Could not read inspections waiting to sync.');
  }finally{
   active.reading=false;
   if(active.wake){const checkAgain=active.wake===2;active.wake=0;void pump(active,checkAgain);}
  }
 }
 function authorize(active,destination){
  if(session!==active||!/^[a-f0-9]{64}$/.test(destination))return false;
  active.authority=Object.freeze({provider:'google',destination:JSON.stringify([origin,destination]),generation:active.nonce});
  active.authorized=true;onAuthorityChange();
  return true;
 }
 function pause(active,reason){
  clearTimeout(active.deadline);active.job=null;active.entry=null;active.paused=true;active.manual=false;
  const messages={
   'history-writer':['이 파일은 처음 연결한 브라우저에서만 업데이트할 수 있어요.','Update this file from the browser that first connected it.'],
   'history-conflict':['기존 이력 파일을 확인해 주세요. 내용을 덮어쓰지 않았어요.','Check the existing history file. It was not overwritten.'],
   'history-creation-unavailable':['Drive에서 이력 파일 하나를 안전하게 만들 수 있는지 확인할 때까지 새 완료 기록이 대기 중이에요.','New completions are pending until a single Drive history file can be created safely.'],
   'history-replacement-unavailable':['기존 Drive 이력은 안전하게 갱신할 수 없어 새 완료 기록이 대기 중이에요.','New completions are pending because this Drive history cannot be safely updated.'],
   'history-size':['검수 이력 파일이 너무 커요. 다른 폴더를 선택해 주세요.','The history file is too large. Choose another folder.'],
   'local-lock-unavailable':['이 브라우저는 안전한 동기화를 지원하지 않아요.','This browser does not support safe synchronization.'],
  };
  syncNotice(active,...(Object.hasOwn(messages,reason)?messages[reason]:['동기화를 확인하지 못했어요. 연결을 확인하고 ‘지금 동기화’를 눌러 주세요.','Could not confirm sync. Check your connection and select Sync now.']));
 }
 async function saved(active,id){
  if(active.acknowledging)return;
  const completed=active.entry;
  clearTimeout(active.deadline);
  if(completed){
   active.acknowledging=true;
   try{if(!id)throw Error('unconfirmed');await delivery.acknowledge(completed);}
   catch{if(session===active)pause(active,'retry');return;}
   finally{active.acknowledging=false;}
  }
  if(session!==active)return;
  active.job=null;active.entry=null;active.id=id;
  if(id){link.href='https://drive.google.com/open?id='+encodeURIComponent(id);link.hidden=false;}
  if(id&&completed){active.lastSavedAt=Date.now();syncNotice(active,'동기화 완료','Sync complete');}
  else if(id)syncNotice(active,'Drive에서 저장된 이력을 확인했어요.','Verified saved history in Drive.');
  else syncNotice(active,'동기화할 새 검수 이력이 없어요.','No new inspection history to sync.');
  void pump(active);
 }
 function launch(connectOnly,automatic=false){
  if(serverSync){
   consent.close();
   if(automatic)beginServerSync({window,crypto,setTimeout,clearTimeout,report,reportReady,syncControls,authorize,pause,saved,getSession:()=>session,setSession});
   return;
  }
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
  const active=automatic?{nonce,authorized:false,auto:true,manual:false,paused:false,job:null,id:null,port:null,deadline:null,stop:shouldCancel=>{
  if(shouldCancel){
   try{port?.postMessage({type:'beam-drive/cancel',nonce});}catch{}
   report('Google Drive 연결을 끊었어요. 대기 중인 이력은 같은 저장 위치에서 다시 시도할 수 있어요.','Google Drive disconnected. Pending inspections can be retried for the same destination.');
  }
  stop();
  if(!port)try{popup.close();}catch{}
 }}:null;
 if(active)setSession(active);syncControls();
 const stop=()=>{
   if(ended)return;ended=true;
   window.removeEventListener('message',accept);
   window.removeEventListener('pagehide',unload);
   clearTimeout(timer);clearInterval(watch);
   port?.close();trigger.disabled=false;if(active){clearTimeout(active.deadline);clearTimeout(active.referenceDeadline);setSession(null);}syncControls();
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
     if(type==='beam-drive/sync-ready'&&!active.authorized&&typeof message.name==='string'&&message.name.length<=125&&
       (message.folder===null||(typeof message.folder==='string'&&message.folder.length<=4096))&&authorize(active,message.destination)){
      active.name=message.name;active.folder=message.folder;active.referenceImport=message.referenceImport===true;clearTimeout(timer);syncControls();
      reportReady();
     }else if(active.referenceJob&&active.referenceJob.job===message.job&&['beam-drive/reference-file','beam-drive/reference-files','beam-drive/reference-cancel','beam-drive/reference-failed'].includes(type)){
      const pending=active.referenceJob;active.referenceJob=null;clearTimeout(active.referenceDeadline);syncControls();
      if(type==='beam-drive/reference-cancel'){report('파일 선택을 취소했어요.','File selection cancelled.');return;}
      const files=type==='beam-drive/reference-files'?message.files:type==='beam-drive/reference-file'?[message]:null;
      const work=getState();
      const safe=Array.isArray(files)&&files.length>0&&files.length<=2&&files.every(validReferenceFile);
      if(safe&&pending.data===work.data&&pending.batch===work.currentBatch)void importReference(files.map(({name,bytes})=>new File([bytes],name)),{origin:'drive'});
      else report('기준 데이터를 불러오지 못했어요. 파일을 다시 선택해 주세요.','Could not import the reference data. Select the file again.');
     }else if(type==='beam-drive/log-saved'&&active.job&&active.job===message.job&&(id===null||typeof id==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(id))){
      void saved(active,id);
     }else if(type==='beam-drive/sync-paused'&&active.job&&active.job===message.job){
      pause(active,message.reason);
     }else if(['beam-drive/sync-expired','beam-drive/cancel','beam-drive/failed','beam-drive/uncertain'].includes(type)){
      report('Google Drive 연결이 종료됐어요. 대기 중인 이력은 같은 저장 위치에서 다시 시도할 수 있어요.','Drive disconnected. Pending inspections can be retried for the same destination.');stop();
     }
     return;
    }
    if(type==='beam-drive/connected'&&connectOnly&&!sent){
     report('접근 허용 완료. 아직 동기화하지 않았어요.','Google Drive access verified. No work data was sent.');stop();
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
    if(active)active.focusExporter=()=>popup.focus();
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
 syncControls();
 return {authority:()=>session?.authority??null,flush:()=>void pump(session)};
}
