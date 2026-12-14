import { renderLastSync } from './cloud-sync-status.js';

/* Microsoft authentication is isolated. No payload before the one-shot named
   destination confirmation message from the exact pinned exporter origin. */
export function attachOneDriveExport({ $, getState, beamL, closeFileMenu, prepareSave, delivery, personal=()=>true, onAuthorityChange=()=>{}, environment=globalThis }) {
 const {window, location, crypto, MessageChannel, setTimeout, clearTimeout, setInterval, clearInterval} = environment;
 const prefix='beam-onedrive/',trigger=$('beamOneDriveExport'),status=$('beamOneDriveExportStatus');
 const disconnected={authority:()=>null,flush(){}};
 if(!trigger||!status)return disconnected;
 let origin;
 try{
  const u=new URL(trigger.dataset.oneDriveOrigin);
  if(u.protocol!=='https:'||u.origin!==trigger.dataset.oneDriveOrigin||u.origin===location.origin||location.protocol!=='https:')return disconnected;
  origin=u.origin;
 }catch{return disconnected;}
 trigger.hidden=false;$('beamCloudOneDrive').hidden=false;$('beamCloudDriveSettings').hidden=false;
 const report=(ko,en)=>{status.textContent=beamL(ko,en);status.parentElement.hidden=false;};
 if(trigger.dataset.autosave==='1')return attachSync({$,trigger,origin,beamL,report,closeFileMenu,delivery,personal,onAuthorityChange,environment});
 trigger.onclick=()=>{
  closeFileMenu(false);if(trigger.disabled)return;
  if(!getState().data.raw.length){report('기준 자료를 먼저 연결하세요.','Load reference data first.');return;}
  if(!crypto?.getRandomValues||typeof MessageChannel!=='function'){report('분리된 저장 창을 지원하지 않는 브라우저예요.','This browser cannot open the isolated export channel.');return;}
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  const initialWork=getState().currentBatch, initialData=getState().data, initialNumber=getState().workNumber;
  const sameWork=()=>getState().currentBatch===initialWork&&getState().data===initialData&&getState().workNumber===initialNumber;
  let port,handed=false,requested=false,sent=false,ended=false,timer,watch;
  function stop(){
   if(ended)return;ended=true;clearTimeout(timer);clearInterval(watch);window.removeEventListener('message',accept);window.removeEventListener('pagehide',unload);port?.close();trigger.disabled=false;
  }
  function unload(){if(!sent)port?.postMessage({type:prefix+'cancel',nonce});stop();}
  function timeout(){
   if(!sent)port?.postMessage({type:prefix+'cancel',nonce});
   if(sent)report('저장 여부를 확인하지 못했어요. 다시 시도하기 전에 OneDrive를 확인하세요.','Could not confirm the save. Check OneDrive before trying again.');
   else report('저장 창 연결이 끝났어요. 검수 기록을 보내지 않았어요.','The export window disconnected. No inspection records were sent.');
   stop();
  }
  function accept(event){
   if(ended||handed||event.source!==popup||event.origin!==origin||event.data?.type!==prefix+'ready'||event.data.nonce!==nonce)return;
   handed=true;window.removeEventListener('message',accept);
   const channel=new MessageChannel();port=channel.port1;
   port.onmessage=async ({data})=>{
    if(ended||data?.nonce!==nonce)return;
    if(data.type===prefix+'request'&&!requested){
     requested=true;
     try{
      if(!sameWork())throw Error('work-changed');
      const prepared=await prepareSave({compact:true});
      if(ended)return;
      if(!sameWork())throw Error('work-changed');
      prepared.assertCurrent();
      port.postMessage({type:prefix+'payload',nonce,text:prepared.text});sent=true;
      report('검수 기록을 OneDrive 저장 창에 전달했어요. 저장 결과를 기다리는 중…','Working records sent to the OneDrive window. Waiting for the result…');
     }catch{
      if(ended)return;port.postMessage({type:prefix+'cancel',nonce});report('작업이 바뀌었거나 검수 기록을 준비할 수 없어요. 파일을 보내지 않았어요.','The work changed or could not be prepared. No file was sent.');stop();
     }
    }else if(data.type===prefix+'complete'&&sent){
     report('OneDrive에 새 검수 기록을 저장했어요.','Saved a new inspection record file to OneDrive.');stop();
    }else if(data.type===prefix+'uncertain'&&sent)timeout();
    else if(data.type===prefix+'failed'||data.type===prefix+'cancel'){
     report('OneDrive 저장이 끝나지 않았어요. 저장 창과 폴더 권한을 확인해 주세요.','OneDrive did not report a completed save. Check the export window and folder access.');stop();
    }
   };
   port.start();
   try{popup.postMessage({type:prefix+'handoff',nonce},origin,[channel.port2]);}
   catch{timeout();}
  }
  const popup=window.open(origin+'/#nonce='+nonce,'beam-onedrive-'+nonce,'popup,width=500,height=620');
  if(!popup){report('저장 창이 차단됐어요. 팝업을 허용하고 다시 시도하세요.','The export window was blocked. Allow popups and try again.');return;}
  trigger.disabled=true;report('별도 창에서 저장할 Microsoft 계정과 폴더를 확인하세요.','Confirm the Microsoft account and folder in the separate window.');
  timer=setTimeout(timeout,8*60_000);watch=setInterval(()=>{if(popup.closed)timeout();},700);
  window.addEventListener('message',accept);window.addEventListener('pagehide',unload,{once:true});
 };
 return disconnected;
}

function attachSync({$,trigger,origin,beamL,report,closeFileMenu,delivery,personal,onAuthorityChange,environment}){
 const {window,crypto,MessageChannel,setTimeout,clearTimeout,setInterval,clearInterval}=environment;
 const type='beam-onedrive/',dialog=$('beamOneDriveSyncDialog'),status=$('beamOneDriveSyncStatus');
 const target=$('beamOneDriveTarget'),connect=$('beamOneDriveConnect'),sync=$('beamOneDriveSyncNow'),toggle=$('beamOneDriveAuto');
 const cloudSync=$('beamCloudOneDriveSync');
 const switchText=(node,ko,en)=>{node.textContent=beamL(ko,en);node.dataset.ko=ko;node.dataset.en=en;};
 let active=null;
 trigger.querySelector?.('span')&&switchText(trigger.querySelector('span'),'OneDrive 설정','OneDrive settings');
 trigger.setAttribute('aria-label',beamL('OneDrive 설정','OneDrive settings'));
 trigger.setAttribute('aria-haspopup','dialog');
 trigger.setAttribute('aria-controls',dialog.id);
 function update(){
  const connected=!!active?.label,on=connected&&active.auto;
  renderLastSync(cloudSync,active?.lastSavedAt,beamL);
  toggle.disabled=!connected;toggle.setAttribute('aria-checked',String(on));
  $('beamOneDriveAutoState').textContent=on?'ON':'OFF';
  connect.disabled=!!active&&!connected;
  sync.disabled=!connected||!!active.current;
  target.hidden=!connected;target.textContent=connected?active.label+' / Beam-inspection-history.json':'';
  $('beamOneDriveConnection').textContent=connected?beamL('접근 허용 완료','Access granted'):
   active?beamL('별도 창에서 Microsoft 계정과 저장 폴더를 확인해 주세요.','Confirm your Microsoft account and folder in the other window.'):
   beamL('OneDrive를 연결하면 완료한 검수 이력을 파일 하나에 모을 수 있어요.','Connect OneDrive to keep completed inspections in one file.');
  if(connected)switchText(connect,'연결 끊기','Disconnect');
  else switchText(connect,'OneDrive 연결','Connect OneDrive');
 }
 function say(ko,en,also=false){status.textContent=beamL(ko,en);if(active)update();if(also)report(ko,en);}
 function finish(job,send=false){
  if(active!==job)return;
  active=null;if(job.authority)onAuthorityChange();
  clearInterval(job.watch);clearTimeout(job.deadline);clearTimeout(job.writing);
  window.removeEventListener('message',job.accept);window.removeEventListener('pagehide',job.unload);
  if(send)try{job.port?.postMessage({type:type+'cancel',nonce:job.nonce});}catch{}
  job.port?.close();if(send&&!job.port)try{job.popup.close();}catch{}
  update();
 }
 function lost(job,send=false){
  if(job.authority)say('연결이 종료됐어요. 대기 중인 이력은 같은 저장 위치에서 다시 시도할 수 있어요.','Disconnected. Pending inspections can be retried for the same destination.',true);
  else say('OneDrive 연결을 끊었어요.','OneDrive disconnected.',true);
  finish(job,send);
 }
 function post(job,next){
  job.current=next;update();say('동기화 중…','Syncing…');
  try{
   job.port.postMessage({type:type+'log',nonce:job.nonce,job:next.job,text:next.text});
   job.writing=setTimeout(()=>lost(job,true),120_000);
  }catch{lost(job,true);}
 }
 const canSend=job=>active===job&&job?.authority&&!job.current&&!job.paused&&personal();
 async function pump(job,check=false){
  if(!canSend(job))return;
  if(job.reading){job.wake=check?2:job.wake||1;return;}
  job.reading=true;
  try{
   const entry=await delivery.next(job.authority,job.manual);
   if(!canSend(job))return;
   if(entry&&(job.auto||job.manual))post(job,{job:entry.owner.revision.replaceAll('-',''),text:entry.text,entry});
   else if(entry)say('동기화 대기 중인 검수 이력이 있어요.','Inspection history is waiting to sync.');
   else if(check)post(job,{job:crypto.randomUUID().replaceAll('-',''),text:''});
   else job.manual=false;
  }catch{
   if(active===job)say('동기화 대기열을 읽을 수 없어요.','Could not read inspections waiting to sync.',true);
  }finally{
   job.reading=false;
   if(job.wake){const checkAgain=job.wake===2;job.wake=0;void pump(job,checkAgain);}
  }
 }
 async function response(job,{data}){
  if(active!==job||data?.nonce!==job.nonce)return;
  if(data.type===type+'sync-ready'&&!job.label&&typeof data.label==='string'&&data.label.length<=400&&/^[a-f0-9]{64}$/.test(data.destination)){
   job.authority=Object.freeze({provider:'onedrive',destination:JSON.stringify([origin,data.destination]),generation:job.nonce});
   onAuthorityChange();job.label=data.label;clearTimeout(job.deadline);update();report('연결 후 완료한 검수만 자동으로 동기화해요.','Only inspections completed after connecting sync automatically.');
  }else if(data.type===type+'synced'&&!job.acknowledging&&job.current?.job===data.job&&typeof data.hasFile==='boolean'){
   const completed=job.current.entry;
   clearTimeout(job.writing);
   if(completed){
    job.acknowledging=true;
    try{if(!data.hasFile)throw Error('unconfirmed');await delivery.acknowledge(completed);}
    catch{if(active===job){job.current=null;job.paused=true;job.manual=false;say('동기화를 확인하지 못했어요. 다시 시도해 주세요.','Could not confirm sync. Try again.',true);}return;}
    finally{job.acknowledging=false;}
   }
   if(active!==job)return;
   if(data.hasFile&&completed)job.lastSavedAt=Date.now();
   job.current=null;update();
   if(data.hasFile&&completed)say('동기화 완료','Sync complete',true);
   else if(data.hasFile)say('OneDrive에서 저장된 이력을 확인했어요.','Verified saved history in OneDrive.',true);
   else say('동기화할 새 검수 이력이 없어요.','No new inspection history to sync.',true);
   void pump(job);
  }else if(data.type===type+'paused'&&job.current?.job===data.job){
   const reason={
    'history-writer':['다른 브라우저에서 관리하는 이력이에요. 그 브라우저에서 동기화해 주세요.','Sync from the browser that first created this history.'],
    'history-conflict':['기존 이력 파일을 확인해 주세요. 덮어쓰지 않았어요.','Check the existing history file. It was not overwritten.'],
    'history-size':['검수 이력 파일이 너무 커서 동기화하지 않았어요.','History file is too large to sync.'],
    'local-lock-unavailable':['이 브라우저는 안전한 동기화를 지원하지 않아요.','This browser does not support safe synchronization.'],
   };
   job.paused=true;job.manual=false;job.current=null;clearTimeout(job.writing);update();
   say(...(Object.hasOwn(reason,data.reason)?reason[data.reason]:['동기화를 확인하지 못했어요. 연결을 확인하고 지금 동기화를 눌러 주세요.','Could not confirm sync. Check your connection and select Sync now.']),true);
  }else if([type+'failed',type+'cancel',type+'expired',type+'uncertain'].includes(data.type))lost(job);
 }
 trigger.onclick=()=>{closeFileMenu(false);update();dialog.showModal();$('beamOneDriveDismiss').focus({preventScroll:true});};
 $('beamOneDriveDismiss').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>($('dataDialog').open?trigger:$('fileMenuButton')).focus({preventScroll:true}));
 connect.onclick=()=>{
  if(active){lost(active,true);return;}
  if(!crypto?.getRandomValues||!crypto.randomUUID||typeof MessageChannel!=='function'){
   say('이 브라우저는 안전한 동기화를 지원하지 않아요.','This browser does not support safe synchronization.');return;
  }
  const nonce=crypto.randomUUID().replaceAll('-','');
  const popup=window.open(origin+'/#nonce='+nonce,'beam-onedrive-'+nonce,'popup,width=500,height=620');
  if(!popup){say('팝업을 허용하고 다시 시도해 주세요.','Allow popups and try again.');return;}
  const job={nonce,popup,auto:true,label:'',accept:event=>{
   if(active!==job||job.port||event.source!==popup||event.origin!==origin||event.data?.type!==type+'ready'||event.data.nonce!==nonce)return;
   window.removeEventListener('message',job.accept);
   const channel=new MessageChannel();job.port=channel.port1;
   job.port.onmessage=event=>void response(job,event);job.port.start();
   try{popup.postMessage({type:type+'handoff',nonce},origin,[channel.port2]);}catch{lost(job,true);}
  }};
  job.unload=()=>finish(job,true);active=job;
  window.addEventListener('message',job.accept);window.addEventListener('pagehide',job.unload,{once:true});
  job.watch=setInterval(()=>{if(popup.closed)lost(job);},700);
  job.deadline=setTimeout(()=>lost(job,true),8*60_000);
  status.textContent='';update();
 };
 toggle.onclick=()=>{
  if(!active?.label)return;
  active.auto=!active.auto;active.manual=false;
  if(active.auto)void pump(active);
  update();
 };
 sync.onclick=()=>{
  if(!active?.label||active.current)return;
  active.paused=false;active.manual=true;
  void pump(active,true);
 };
 update();
 return {authority:()=>active?.authority??null,flush:()=>void pump(active)};
}
