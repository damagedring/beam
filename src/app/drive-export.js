/* Export is a separate trusted HTTPS origin; only a one-use MessagePort
   crosses the boundary per connection. The main app never loads GIS or contacts Drive. */
export function attachDriveExport({ $, getState, beamL, closeFileMenu, prepareSave, importReference, environment = globalThis }) {
 const {window, location, crypto, MessageChannel, setTimeout, clearTimeout, setInterval, clearInterval} = environment;
 const trigger=$('beamDriveExport'),status=$('beamDriveExportStatus'),link=$('beamDriveResult');
 let origin='';
 try{
  const value=trigger.dataset.exportOrigin,url=new URL(value);
  if(url.origin===value&&url.protocol==='https:'&&url.origin!==location.origin&&location.protocol==='https:')origin=url.origin;
 }catch{}
 const cloud=$('beamCloudGoogle'),cloudConnection=$('beamCloudGoogleConnection'),cloudSync=$('beamCloudGoogleSync');
 if(origin){cloud.hidden=false;$('beamCloudDriveSettings').hidden=false;}
 const report=(ko,en)=>{status.textContent=beamL(ko,en);status.parentElement.hidden=false;};
 const sync=$('beamDriveAutosave'),syncNote=$('beamDriveSyncNote');
 const importDrive=$('beamDriveImport');
 const canSync=!!origin&&trigger.dataset.autosave==='1';
 let session=null;
 const consent=$('beamDriveConsent'),dismiss=$('beamDriveDismiss'),proceed=$('beamDriveProceed'),connect=$('beamDriveConnect');
 const setup=$('beamDriveSetupStatus'),target=$('beamDriveTarget'),historyLink=$('beamDriveHistoryLink');
 const syncOptions=$('beamDriveSyncOptions'),manualNote=$('beamDriveManualNote');
 function label(button,ko,en){
  button.textContent=beamL(ko,en);
  if(button.dataset){button.dataset.ko=ko;button.dataset.en=en;}
 }
 function syncControls(){
  if(!origin)return;
  cloudConnection.textContent=session?.authorized?beamL('연결됨','Connected'):session?beamL('연결 중…','Connecting…'):canSync?beamL('완료한 검수 이력을 파일 하나에 자동 저장해요.','Automatically save completed inspections in one file.'):beamL('수동 저장만 지원','Manual export only');
  cloudSync.hidden=!session?.authorized;
  cloudSync.textContent=session?.authorized?(session.notice??beamL('아직 동기화하지 않았어요.','Not synced yet.')):'';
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
  if(firstConnect){trigger.removeAttribute('aria-haspopup');trigger.removeAttribute('aria-controls');}
  else{trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls','beamDriveConsent');}
  proceed.hidden=!authorized;
  sync.disabled=!authorized;
  sync.setAttribute('aria-checked',String(live));
  $('beamDriveAutosaveState').textContent=live?'ON':'OFF';
  proceed.disabled=!authorized||!!active.job;
  connect.disabled=!!active&&!authorized;
  label(proceed,'지금 동기화','Sync now');
  if(authorized)label(connect,'연결 끊기','Disconnect');
  else label(connect,'자동 동기화 켜기','Enable auto-sync');
  setup.textContent=authorized?beamL('접근 허용 완료','Access granted'):active?beamL('별도 창에서 Google 계정과 저장 위치를 선택해 주세요.','Choose your Google account and destination in the other window.'):beamL('Google Drive를 연결하면 검수 이력을 파일 하나에 모을 수 있어요.','Connect Drive to keep completed inspections in one file.');
  target.hidden=!authorized;historyLink.hidden=!authorized||!active?.id;
  if(authorized){
   target.textContent=(active.folder||beamL('내 드라이브','My Drive'))+' / '+active.name;
   if(active.id)historyLink.href='https://drive.google.com/open?id='+encodeURIComponent(active.id);
  }
  syncNote.textContent=active?.notice??(authorized?beamL('다음 검수 완료부터 저장돼요.','Starts with your next completed inspection.'):'');
  const last=$('beamDriveLastSaved');
  last.hidden=!authorized||!active?.lastSavedAt;
  if(!last.hidden){
   const date=new Date(active.lastSavedAt);
   last.dateTime=date.toISOString();
   last.textContent=beamL('마지막 저장 ','Last saved ')+date.toLocaleTimeString(beamL('ko','en'),{hour:'numeric',minute:'2-digit'});
  }
 }
 dismiss.onclick=()=>consent.close();
 consent.addEventListener('close',()=>($('dataDialog').open?trigger:$('fileMenuButton')).focus({preventScroll:true}));
 trigger.onclick=()=>{
  closeFileMenu(false);if(trigger.disabled)return;
  if(canSync){if(!session){launch(false,true);return;}syncControls();}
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
   active.port.postMessage({type:'beam-drive/reference-start',nonce:active.nonce,job});
   active.referenceDeadline=setTimeout(()=>{
    active.referenceJob=null;syncControls();
    try{active.port.postMessage({type:'beam-drive/reference-abort',nonce:active.nonce,job});}catch{}
    report('파일 선택 시간이 지났어요. 다시 시도해 주세요.','File selection timed out. Try again.');
   },120_000);
   try{active.focusExporter?.();}catch{}
   report('Google Drive 탭에서 불러올 파일을 골라 주세요.','Choose a file in the Google Drive tab.');
  }catch{active.referenceJob=null;syncControls();report('Drive 탭을 열 수 없어요. 다시 연결해 주세요.','Cannot reach the Drive tab. Reconnect and try again.');}
 };
 sync.onclick=()=>{
  if(!session?.authorized)return;
  session.auto=!session.auto;
  if(!session.auto)session.manual=false;
  else{session.paused=false;pump(session);}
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
  if(session.queue.length)pump(session);
  else transmit(session,{type:'beam-drive/history-check',nonce:session.nonce,job:crypto.randomUUID().replaceAll('-','')});
 };
 function syncNotice(active,ko,en,show=true){
  active.notice=beamL(ko,en);
  syncControls();
  if(show)report(ko,en);
 }
 function transmit(active,next){
  active.job=next.job;
  syncNotice(active,'동기화 중…','Syncing…',false);
  try{active.port.postMessage(next);active.deadline=setTimeout(()=>active.stop(true),120_000);}catch{active.stop(true);}
 }
 function pump(active){
  if(session!==active||!active.authorized||active.job||active.paused||!active.queue.length||(!active.auto&&!active.manual))return;
  transmit(active,active.queue[0]);
 }
 function queueCompletion(makeLog){
  const active=session;if(!active?.authorized)return;
  try{
   const text=JSON.stringify(makeLog());
   if(active.queue.length>=100||active.bytes+text.length>50_000_000)throw Error('queue-full');
   const job=crypto.randomUUID().replaceAll('-','');
   active.queue.push({type:'beam-drive/log',nonce:active.nonce,job,text});active.bytes+=text.length;
   if(!active.job&&!active.paused&&!active.auto)syncNotice(active,'동기화 대기 중인 검수 이력이 있어요.','Inspection history is waiting to sync.',false);
   pump(active);
  }catch{syncNotice(active,'새 검수 이력을 동기화 대기열에 추가하지 못했어요. 브라우저의 검수 기록은 그대로예요.','Could not queue this inspection. Browser records are unchanged.');}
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
  const active=automatic?{nonce,queue:[],bytes:0,authorized:false,auto:true,manual:false,paused:false,job:null,id:null,port:null,deadline:null,stop:shouldCancel=>{
  if(shouldCancel){
   try{port?.postMessage({type:'beam-drive/cancel',nonce});}catch{}
   report(active.queue.length?'연결을 끊었어요. 동기화가 끝나지 않은 이력은 Drive에 없을 수 있어요.':'Google Drive 연결을 끊었어요.',active.queue.length?'Disconnected. Pending inspections may not be in Drive.':'Google Drive disconnected.');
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
   port?.close();trigger.disabled=false;if(active){clearTimeout(active.deadline);clearTimeout(active.referenceDeadline);active.queue.length=0;session=null;}syncControls();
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
       (message.folder===null||(typeof message.folder==='string'&&message.folder.length<=4096))){
      active.authorized=true;active.name=message.name;active.folder=message.folder;active.referenceImport=message.referenceImport===true;clearTimeout(timer);syncControls();
      report('자동 동기화 켜짐 · 다음 검수 완료부터 저장돼요.','Auto-sync on · Starts with your next completed inspection.');
     }else if(active.referenceJob&&active.referenceJob.job===message.job&&['beam-drive/reference-file','beam-drive/reference-cancel','beam-drive/reference-failed'].includes(type)){
      const pending=active.referenceJob;active.referenceJob=null;clearTimeout(active.referenceDeadline);syncControls();
      if(type==='beam-drive/reference-cancel'){report('파일 선택을 취소했어요.','File selection cancelled.');return;}
      const name=message.name,bytes=message.bytes,work=getState();
      const safe=typeof name==='string'&&name.length<=255&&!(/[\\/\x00-\x1f]/).test(name)&&/\.(xlsx|xlsm|json)$/i.test(name)&&
       bytes instanceof ArrayBuffer&&bytes.byteLength>0&&bytes.byteLength<=(/\.json$/i.test(name)?2_000_000:30*1024*1024);
      if(type==='beam-drive/reference-file'&&safe&&pending.data===work.data&&pending.batch===work.currentBatch)void importReference(new File([bytes],name));
      else report('기준 데이터를 불러오지 못했어요. 파일을 다시 선택해 주세요.','Could not import the reference data. Select the file again.');
     }else if(type==='beam-drive/log-saved'&&active.job&&active.job===message.job&&(id===null||typeof id==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(id))){
      const completed=active.queue[0]?.job===active.job;
      if(completed)active.bytes-=active.queue.shift().text.length;
      clearTimeout(active.deadline);active.job=null;active.id=id;
      if(id){link.href='https://drive.google.com/open?id='+encodeURIComponent(id);link.hidden=false;}
      if(!active.queue.length)active.manual=false;
      if(active.queue.length&&!active.auto&&!active.manual)syncNotice(active,'동기화 대기 중인 검수 이력이 있어요.','Inspection history is waiting to sync.');
      else if(id&&completed){
       active.lastSavedAt=Date.now();
       syncNotice(active,'동기화 완료','Sync complete');
      }
      else if(id)syncNotice(active,'Drive에서 저장된 이력을 확인했어요.','Verified saved history in Drive.');
      else syncNotice(active,'동기화할 새 검수 이력이 없어요.','No new inspection history to sync.');
      pump(active);
     }else if(type==='beam-drive/sync-paused'&&active.job&&active.job===message.job){
      clearTimeout(active.deadline);active.job=null;active.paused=true;active.manual=false;
      const messages={
       'history-writer':['이 파일은 처음 연결한 브라우저에서만 업데이트할 수 있어요.','Update this file from the browser that first connected it.'],
       'history-conflict':['기존 이력 파일을 확인해 주세요. 내용을 덮어쓰지 않았어요.','Check the existing history file. It was not overwritten.'],
       'history-size':['검수 이력 파일이 너무 커요. 다른 폴더를 선택해 주세요.','The history file is too large. Choose another folder.'],
       'local-lock-unavailable':['이 브라우저는 안전한 동기화를 지원하지 않아요.','This browser does not support safe synchronization.'],
      };
      syncNotice(active,...(Object.hasOwn(messages,message.reason)?messages[message.reason]:['동기화를 확인하지 못했어요. 연결을 확인하고 ‘지금 동기화’를 눌러 주세요.','Could not confirm sync. Check your connection and select Sync now.']));
     }else if(['beam-drive/sync-expired','beam-drive/cancel','beam-drive/failed','beam-drive/uncertain'].includes(type)){
      report(active.queue.length?'연결이 종료됐어요. 동기화가 끝나지 않은 이력은 Drive에 없을 수 있어요.':'Google Drive 연결이 종료됐어요. 설정에서 다시 연결해 주세요.',active.queue.length?'Disconnected. Pending inspections may not be in Drive.':'Drive disconnected. Reconnect in Settings.');stop();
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
 return {queueCompletion};
}
