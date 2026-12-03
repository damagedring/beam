import {createHistoryWriter,defaultHistoryName,historyName,verifyHistoryTarget} from './history.mjs';
import {createDriveAutosave} from './autosave.mjs';
import {scope,ready,handoff,payload,complete,failed,uncertain,cancel,isNonce,pinnedOrigin,validMessage,decodeWorkPacket,createDriveWorkFile,verifyDriveFolder,readDriveReference} from './core.mjs';

const appOrigin=pinnedOrigin(document.body.dataset.appOrigin);
const oauthClient=document.body.dataset.oauthClientId;
const pickerKey=document.body.dataset.pickerApiKey,pickerProject=document.body.dataset.pickerProject;
const pickerConfigured=/^[A-Za-z0-9_-]{24,100}$/.test(pickerKey)&&/^\d{5,24}$/.test(pickerProject);
const configured=/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(oauthClient);
const nonce=new URLSearchParams(location.hash.slice(1)).get('nonce');
if(location.hash)history.replaceState(null,'',location.pathname);
const expire=8*60_000;
const status=document.getElementById('status'),authorize=document.getElementById('authorize'),abortButton=document.getElementById('cancel'),result=document.getElementById('open-result');
const destinations=document.getElementById('destination-choices'),folderConfirmation=document.getElementById('folder-confirmation'),folderName=document.getElementById('folder-name'),writeFolder=document.getElementById('write-folder');
const nameInput=document.getElementById('history-name'),historyOptions=document.getElementById('history-options');
const returnButton=document.getElementById('return-to-beam'),returnHelp=document.getElementById('return-help');
const importReference=document.getElementById('import-reference');
const queued='Drive 자동 쓰기는 보류 중이에요. 새 검수 완료 기록은 Beam의 대기열에 남아요.';
let focusBeam=null,referenceToken='',referenceJob=null,referenceMaxFiles=1,referenceController=null,referencePicker=null;
let chosenName='',rememberedName='',auto=null,autoTimer=null,connectOnly=false,openerWindow=window.opener,port=null,packet=null,client=null,ended=false,uploading=false,controller=null,initialTimer=null,folderFlow=false,folderToken='',folder=null,pickerWindow=null;
function release(closePort=true){
 clearTimeout(initialTimer);clearTimeout(autoTimer);window.removeEventListener('message',acceptHandoff);
 if(closePort){port?.close();port=null;}
 auto?.end('cancel');auto=null;
 focusBeam=null;returnButton.hidden=true;returnHelp.hidden=true;
 referenceController?.abort();referencePicker?.setVisible(false);referencePicker=null;referenceToken='';referenceJob=null;importReference.hidden=true;
 packet=null;client=null;openerWindow=null;folderToken='';folder=null;pickerWindow?.setVisible(false);pickerWindow=null;authorize.disabled=true;writeFolder.disabled=true;
}
function finish(type,statusText,id){
 if(ended)return;ended=true;
 status.textContent=statusText;
 if(port)port.postMessage({type,nonce,...(id?{id}:{})});
 release();
}
function fail(text){finish(failed,text);}
const loadedScripts=new Map();
function waitForScript(src='https://accounts.google.com/gsi/client'){
 if(!loadedScripts.has(src))loadedScripts.set(src,new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=src;script.async=true;
  script.onload=resolve;
  script.onerror=error=>{loadedScripts.delete(src);script.remove();reject(error);};
  document.head.append(script);
 }));
 return loadedScripts.get(src);
}
async function onToken(response){
 if(ended||(!packet&&!connectOnly&&!auto)||uploading)return;
 const oauth=globalThis.google?.accounts?.oauth2;
 if(response?.error||typeof response?.access_token!=='string'||!oauth?.hasGrantedAllScopes(response,scope)){
  fail('Google Drive 저장 권한을 받지 못했어요. Beam에서 다시 시도할 수 있어요.');return;
 }
 if(auto){
  if(!auto.authorize(response.access_token,response.expires_in)){fail('자동 저장 권한의 만료 시간을 확인하지 못했어요.');return;}
  clearTimeout(initialTimer);
  if(pickerConfigured)referenceToken=response.access_token;
  autoTimer=setTimeout(()=>auto.end('expired'),Math.min(Number(response.expires_in)*1000,3_600_000));
  status.textContent='접근 허용 완료';
  if(folderFlow){folderToken=response.access_token;void chooseFolder();return;}
  void activateSync(null,response.access_token);return;
 }
 if(connectOnly){finish('beam-drive/connected','접근 허용 완료. 아직 동기화하지 않았어요.');return;}
 if(folderFlow){folderToken=response.access_token;void chooseFolder();return;}
 void upload(response.access_token,null);
}
async function activateSync(destination,accessToken){
 const check=new AbortController();controller=check;writeFolder.disabled=true;
 let identity;
 try{
  identity=await verifyHistoryTarget({accessToken,folder:destination,name:chosenName,
   signal:AbortSignal.any([check.signal,AbortSignal.timeout(12_000)])});
 }catch{if(!ended)fail('동기화할 Google 계정과 저장 위치를 확인하지 못했어요.');return;}
 if(ended)return;
 auto.select({folder:destination,name:chosenName});
 folderConfirmation.hidden=true;historyOptions.hidden=true;destinations.hidden=true;folderToken='';
 status.textContent=queued;
 authorize.hidden=true;returnButton.hidden=false;returnHelp.hidden=false;returnButton.focus();
 abortButton.textContent='연결 끊기';
 if(rememberedName!==chosenName)try{localStorage.setItem('beam.history.name.v1',chosenName);}catch{}
 port.postMessage({type:'beam-drive/sync-ready',nonce,name:chosenName,folder:destination?.name??null,destination:identity.key,referenceImport:!!referenceToken});
}
async function upload(accessToken,destination){
 if(ended||uploading)return;
 uploading=true;abortButton.disabled=true;writeFolder.disabled=true;status.textContent='검수 기록을 Google Drive에 저장하는 중…';
 controller=new AbortController();
 try{
  const uploaded=await createDriveWorkFile({packet,accessToken,folder:destination,signal:controller.signal});
  result.href=uploaded.url;result.hidden=false;
  finish(complete,'Google Drive에 새 검수 기록을 저장했어요.',uploaded.id);
 }catch(error){
  if(error?.message==='upload-unconfirmed')finish(uncertain,'저장 결과를 확인하지 못했어요. 중복 저장을 막으려면 Drive에서 파일을 먼저 확인하세요.');
  else fail('Google Drive에 연결하지 못했어요. 계정 권한과 연결 상태를 확인하세요.');
 }
}
async function chooseFolder(){
 try{
  status.textContent='선택한 Google 계정의 폴더 선택기를 여는 중…';
  await waitForScript('https://apis.google.com/js/api.js');if(ended)return;
  await new Promise((resolve,reject)=>globalThis.gapi.load('picker',{callback:resolve,onerror:reject,ontimeout:reject,timeout:15_000}));
  if(ended)return;
  const p=globalThis.google.picker;
  const view=()=>new p.DocsView(p.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder').setMode(p.DocsViewMode.LIST);
  pickerWindow=new p.PickerBuilder()
   .setAppId(pickerProject).setDeveloperKey(pickerKey).setOAuthToken(folderToken).setOrigin(location.origin)
   .addView(view().setOwnedByMe(false))
   .addView(view().setEnableDrives(true))
   .addView(view().setOwnedByMe(true))
   .setCallback(response=>void onPicked(response,p)).build();
  pickerWindow.setVisible(true);
 }catch{fail('Google 폴더 선택기를 열지 못했어요. Beam에서 다시 열고 계정 권한을 확인하세요.');}
}
let checkingFolder=false;
async function onPicked(response,p){
 if(ended||checkingFolder||folder)return;
 if(response?.[p.Response.ACTION]===p.Action.CANCEL){finish(cancel,'폴더 선택을 취소했어요. 저장하지 않았어요.');return;}
 if(response?.[p.Response.ACTION]!==p.Action.PICKED)return;
 const documents=response[p.Response.DOCUMENTS];
 if(!Array.isArray(documents)||documents.length!==1){fail('폴더를 하나만 골라 주세요. 저장하지 않았어요.');return;}
 checkingFolder=true;status.textContent='이 폴더에 파일을 추가할 수 있는지 확인하는 중…';controller=new AbortController();
 const selected=documents[0];
 try{
  const writable=await verifyDriveFolder({accessToken:folderToken,id:selected[p.Document.ID],resourceKey:selected.resourceKey||'',signal:controller.signal});
  if(ended)return;folder=writable;folderName.textContent=folder.name;
  folderConfirmation.hidden=false;status.textContent=auto?'이 폴더를 검수 이력 확인 위치로 사용할까요?':'정확한 저장 위치를 확인한 다음 저장을 눌러 주세요.';
  writeFolder.textContent=auto?'이 폴더 연결':'이 폴더에 저장';writeFolder.focus();
 }catch{fail('이 계정으로 선택한 폴더에 파일을 추가할 수 없어요. 폴더 초대 및 저장 권한을 확인하세요. 내 드라이브로 대신 저장하지 않았어요.');}
}
writeFolder.onclick=()=>{if(folder&&folderToken&&!ended&&!uploading){if(auto){void activateSync(folder,folderToken);return;}const token=folderToken;folderToken='';void upload(token,folder);}};
async function prepareAuthorization(){
 try{
  await waitForScript();if(ended)return;
  const oauth=globalThis.google?.accounts?.oauth2;
  if(!oauth)throw Error('GIS unavailable');
  client=oauth.initTokenClient({
   client_id:oauthClient,scope,include_granted_scopes:false,callback:response=>void onToken(response),
   error_callback:()=>fail('Google 계정 선택 창이 닫혔거나 열리지 않았어요. 팝업을 허용한 뒤 Beam에서 다시 시도하세요.'),
  });
  if(auto){
   document.getElementById('title').textContent='검수 이력 자동 동기화';
   document.getElementById('manual-description').textContent=queued+' Google 계정을 연결하면 이미 저장된 이력을 확인할 수 있어요.';
   status.textContent='기본 저장 위치: 내 드라이브';
   historyOptions.append(destinations);
   try{rememberedName=historyName(localStorage.getItem('beam.history.name.v1'));}catch{}
   nameInput.value=rememberedName||defaultHistoryName;historyOptions.hidden=false;
   authorize.textContent='Google 계정 선택하고 켜기';
  }else status.textContent=connectOnly?'저장 없이 Google Drive 접근만 확인합니다.':packet.name+' · Google 계정을 선택해 주세요.';
  if(connectOnly)authorize.textContent='Google 계정 연결 확인';
  destinations.hidden=connectOnly||!pickerConfigured;authorize.disabled=false;
 }catch{fail('Google 계정 선택 모듈을 불러오지 못했어요.');}
}
function acceptHandoff(event){
 if(ended||port||event.ports?.length!==1||!validMessage(event,openerWindow,appOrigin,handoff,nonce))return;
 port=event.ports[0];window.removeEventListener('message',acceptHandoff);
 // Keep only the verified tab's focus capability for a direct user gesture.
 // All data continues to use the MessagePort, not the opener.
 try{focusBeam=openerWindow.focus.bind(openerWindow);}catch{}
 window.opener=null;openerWindow=null;
 port.onmessage=message=>{
  if(ended||message.data?.nonce!==nonce)return;
  if(auto){
   if(message.data.type==='beam-drive/reference-abort'&&referenceJob===message.data.job){
    const picker=referencePicker;
    referenceController?.abort();referenceController=null;
    finishReference('beam-drive/reference-cancel');picker?.setVisible(false);return;
   }
   if(message.data.type==='beam-drive/reference-start'&&referenceToken&&!referenceJob&&isNonce(message.data.job)){
    referenceJob=message.data.job;referenceMaxFiles=message.data.maxFiles===2?2:1;importReference.hidden=false;
    status.textContent=referenceMaxFiles===2?'RAW와 프로필을 하나씩 함께 선택할 수 있어요.':'불러올 RAW나 프로필을 선택해 주세요.';
    importReference.focus();return;
   }
   void auto.receive(message.data);return;
  }
  if(message.data.type===cancel){if(uploading){controller?.abort();finish(uncertain,'저장 결과를 확인하지 못했어요. Drive에서 먼저 확인하세요.');}else finish(cancel,'Beam에서 저장을 취소했어요.');return;}
  if(packet||connectOnly)return;
  if(message.data.type==='beam-drive/sync'){
   if(document.body.dataset.autosave!=='1'){fail('이 배포에는 자동 저장이 설정되어 있지 않아요.');return;}
   auto=createDriveAutosave({
    nonce,save:args=>createHistoryWriter()(args),
    send:message=>{
     status.textContent=['history-creation-unavailable','history-replacement-unavailable'].includes(message.reason)?queued:
      message.type==='beam-drive/sync-paused'?'동기화가 멈췄어요. Beam 설정을 확인해 주세요.':message.id?'Drive에서 저장된 이력을 확인했어요.':'동기화할 새 검수 이력이 없어요.';
     if(message.id){result.href='https://drive.google.com/open?id='+encodeURIComponent(message.id);result.hidden=false;}
     port.postMessage(message);
    },
    stop:reason=>{
     finish(reason==='expired'?'beam-drive/sync-expired':reason==='cancel'?cancel:reason==='uncertain'?uncertain:failed,
      reason==='expired'?'Google 권한이 만료됐어요. Beam에서 Google Drive를 다시 연결해 주세요.':reason==='cancel'?'Google Drive 연결을 끊었어요.':'동기화가 중단됐어요. 마지막 기록은 Drive에서 확인해 주세요.');
     if(reason==='cancel')window.close();
    },
   });
   void prepareAuthorization();return;
  }
  if(message.data.type==='beam-drive/connect'){connectOnly=true;void prepareAuthorization();return;}
  if(message.data.type!==payload)return;
  try{packet=decodeWorkPacket(message.data,nonce);}
  catch{fail('지원하지 않는 검수 기록이에요. 저장하지 않았어요.');return;}
  void prepareAuthorization();
 };
 port.start();
}
destinations.onchange=()=>{if(auto)return;authorize.textContent=document.querySelector('input[name=destination]:checked')?.value==='folder'?'Google 계정 선택 후 폴더 고르기':'Google 계정 선택 후 저장';};
authorize.onclick=()=>{
 if(ended||!client||(!packet&&!connectOnly&&!auto)||uploading)return;
 if(auto){
  chosenName=historyName(nameInput.value);
  if(!chosenName){historyOptions.open=true;status.textContent='파일 이름을 입력해 주세요. 슬래시나 줄바꿈은 쓸 수 없어요.';nameInput.focus();return;}
  nameInput.disabled=true;
 }
 folderFlow=!connectOnly&&pickerConfigured&&document.querySelector('input[name=destination]:checked')?.value==='folder';
 destinations.disabled=true;authorize.disabled=true;status.textContent='Google 계정 확인 중…';
 try{client.requestAccessToken({prompt:auto?'select_account':'consent select_account'});}
 catch{fail('Google 계정 선택을 열지 못했어요.');}
};
function finishReference(type,details={}){
 if(ended||!referenceJob)return;
 const job=referenceJob;referenceJob=null;referencePicker=null;
 importReference.hidden=true;importReference.disabled=false;
 status.textContent=type==='beam-drive/reference-file'||type==='beam-drive/reference-files'?'Beam에서 이어서 확인해 주세요.':
  type==='beam-drive/reference-cancel'?'파일 선택을 취소했어요.':'파일을 읽지 못했어요. Beam에서 다시 시도하세요.';
 const message={type,nonce,job,...details};
 port.postMessage(message,details.files?.map(file=>file.bytes)??(details.bytes?[details.bytes]:[]));
 returnButton.focus();
}
importReference.onclick=async()=>{
 if(ended||!referenceJob||!referenceToken||importReference.disabled)return;
 importReference.disabled=true;
 const job=referenceJob,maxFiles=referenceMaxFiles;
 try{
  await waitForScript('https://apis.google.com/js/api.js');
  await new Promise((resolve,reject)=>globalThis.gapi.load('picker',{callback:resolve,onerror:reject,ontimeout:reject,timeout:15_000}));
  if(ended||referenceJob!==job)return;
  const p=globalThis.google.picker;
  const view=()=>new p.DocsView(p.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(p.DocsViewMode.LIST);
  const builder=new p.PickerBuilder().setAppId(pickerProject).setDeveloperKey(pickerKey).setOAuthToken(referenceToken).setOrigin(location.origin);
  if(maxFiles===2)builder.enableFeature(p.Feature.MULTISELECT_ENABLED).setMaxItems(maxFiles);
  referencePicker=builder.addView(view()).addView(view().setEnableDrives(true)).setCallback(async selection=>{
    if(ended||referenceJob!==job||referenceController)return;
    if(selection?.[p.Response.ACTION]===p.Action.CANCEL){finishReference('beam-drive/reference-cancel');return;}
    if(selection?.[p.Response.ACTION]!==p.Action.PICKED)return;
    const files=selection[p.Response.DOCUMENTS];
    if(!Array.isArray(files)||!files.length||files.length>maxFiles||
      new Set(files.map(file=>file?.[p.Document.ID])).size!==files.length){
     finishReference('beam-drive/reference-failed');return;
    }
    const download=new AbortController();referenceController=download;
    try{
     const selected=[];
     for(const file of files)selected.push(await readDriveReference({
      accessToken:referenceToken,id:file?.[p.Document.ID],resourceKey:file?.resourceKey||'',signal:download.signal,
     }));
     if(referenceJob===job){
      if(maxFiles===2)finishReference('beam-drive/reference-files',{files:selected});
      else finishReference('beam-drive/reference-file',selected[0]);
     }
    }catch{if(referenceJob===job)finishReference('beam-drive/reference-failed');}
    finally{if(referenceController===download)referenceController=null;}
   }).build();
  referencePicker.setVisible(true);
 }catch{if(referenceJob===job)finishReference('beam-drive/reference-failed');}
};
returnButton.onclick=()=>{try{focusBeam?.();}catch{/* Browser tab switch remains available. */}};
abortButton.onclick=()=>{if(auto){void auto.receive({type:cancel,nonce});window.close();return;}if(!uploading){finish(cancel,'저장을 취소했어요.');window.close();}};
window.addEventListener('pagehide',()=>{auto?.end('uncertain');controller?.abort();release();});
if(configured&&appOrigin&&appOrigin!==location.origin&&openerWindow&&isNonce(nonce)){
 initialTimer=setTimeout(()=>{controller?.abort();if(uploading)finish(uncertain,'저장 결과를 확인하지 못했어요. Drive에서 먼저 확인하세요.');else fail('안전한 연결 시간이 지났어요. Beam에서 다시 열어 주세요.');},expire);
 window.addEventListener('message',acceptHandoff);
 openerWindow.postMessage({type:ready,nonce},appOrigin);
}else{
 status.textContent='Beam에서 시작한 연결이 없거나 이 배포에 Google Drive 설정이 없어요.';
 release();
}
