/* Microsoft authentication is isolated. No payload before the one-shot named
   destination confirmation message from the exact pinned exporter origin. */
export function attachOneDriveExport({ $, getState, beamL, closeFileMenu, prepareSave, environment = globalThis }) {
 const {window, location, crypto, MessageChannel, setTimeout, clearTimeout, setInterval, clearInterval} = environment;
 const prefix='beam-onedrive/',trigger=$('beamOneDriveExport'),status=$('beamOneDriveExportStatus');
 if(!trigger||!status)return;
 let origin;
 try{
  const u=new URL(trigger.dataset.oneDriveOrigin);
  if(u.protocol!=='https:'||u.origin!==trigger.dataset.oneDriveOrigin||u.origin===location.origin||location.protocol!=='https:')return;
  origin=u.origin;
 }catch{return;}
 trigger.hidden=false;
 const report=(ko,en)=>{status.textContent=beamL(ko,en);status.parentElement.hidden=false;};
 trigger.onclick=()=>{
  closeFileMenu(true);if(trigger.disabled)return;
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

}
