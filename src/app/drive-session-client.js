export const driveSessionAvailable=true;
export function beginServerSync({window,crypto,setTimeout,clearTimeout,report,syncControls,syncNotice,pump,getSession,setSession}){
  const path='/integrations/google-drive/';
  const popup=window.open('about:blank','_blank','popup,width=480,height=620');
  if(!popup){report('Google 로그인 창이 차단됐어요.','The Google sign-in window was blocked.');return;}
  const makeNonce=()=>crypto.randomUUID().replaceAll('-','');
  let writer;
  try{
   writer=window.localStorage.getItem('beam:drive-runtime-writer:v1');
   if(!/^[a-f0-9]{32}$/.test(writer||'')){writer=makeNonce();window.localStorage.setItem('beam:drive-runtime-writer:v1',writer);}
  }catch{popup.close();report('이 브라우저에서 안전한 동기화를 사용할 수 없어요.','This browser cannot safely enable sync.');return;}
  let flow='';
  const ask=(name,body)=>window.fetch(path+name,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(name==='sync'?110_000:10_000),
   ...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-Beam-Drive-Writer':writer,'X-Beam-Drive-Flow':flow},body:JSON.stringify(body)})});
  let timer=null,closed=false;
  const active={nonce:makeNonce(),queue:[],bytes:0,authorized:false,auto:true,manual:false,paused:false,job:null,id:null,name:'Beam-inspection-history.json',folder:null,referenceImport:false,
   stop(disconnect=false){
    if(getSession()!==active)return;
    closed=true;clearTimeout(timer);clearTimeout(active.deadline);setSession(null);active.queue.length=0;syncControls();
    if(!active.authorized)try{popup.close();}catch{}
    if(disconnect&&active.authorized)void ask('disconnect',{}).catch(()=>{});
   },
  };
  active.port={async postMessage(message){
   try{
    const res=await ask('sync',message);if(closed||getSession()!==active||message.job!==active.job)return;
    if(res.status===401){
     report('Google Drive에 다시 연결해 주세요.','Reconnect to Google Drive.');active.stop();return;
    }
    const data=await res.json();
    if(!res.ok)throw Error(data.reason||'retry');
    if(data.job!==message.job||!(data.id===null||typeof data.id==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(data.id)))throw Error('retry');
    if(closed||getSession()!==active||message.job!==active.job)return;
    const completed=active.queue[0]?.job===message.job;
    if(completed)active.bytes-=active.queue.shift().text.length;
    if(!active.queue.length)active.manual=false;
    clearTimeout(active.deadline);active.job=null;active.id=data.id;
    if(data.id&&completed&&data.appended===true)active.lastSavedAt=Date.now();
    if(completed&&data.id)syncNotice(active,'동기화 완료','Sync complete');
    else if(data.id)syncNotice(active,'Drive에서 저장된 이력을 확인했어요.','Verified saved history in Drive.');
    else syncNotice(active,'동기화할 새 검수 이력이 없어요.','No new inspection history to sync.');
    pump(active);
   }catch(error){
    if(closed||getSession()!==active||message.job!==active.job)return;
    clearTimeout(active.deadline);active.job=null;active.paused=true;active.manual=false;
    if(error.message==='history-writer')syncNotice(active,'이 파일은 처음 연결한 브라우저에서만 업데이트할 수 있어요.','Update this file from its original browser.');
    else syncNotice(active,'동기화를 확인하지 못했어요. 지금 동기화를 눌러 다시 확인해 주세요.','Could not confirm sync. Select Sync now to check again.');
   }
  }};
  setSession(active);syncControls();
  void (async()=>{
   try{
    const res=await ask('start',{});if(!res.ok)throw Error();
    const {authorizeUrl}=await res.json(),url=new URL(authorizeUrl);
    if(closed)return;
    if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth'||url.username||url.password)throw Error();
    flow=url.searchParams.get('state')||'';
    if(!/^[A-Za-z0-9_-]{43}$/.test(flow))throw Error();
    popup.location.replace(url.href);
    const expiry=Date.now()+600_000;
    const poll=async()=>{
     if(closed||getSession()!==active)return;
     try{
      const response=await ask('status?flow='+encodeURIComponent(flow));
      const data=response.ok?await response.json():{};
      if(closed||getSession()!==active)return;
      if(data.connected===true){
       active.authorized=true;syncControls();try{popup.close();}catch{}
       report('자동 동기화 켜짐 · Google 로그인 탭은 닫아도 돼요.','Auto-sync on · You can close the Google sign-in tab.');return;
      }
     }catch{}
     if(Date.now()>=expiry){
      active.stop();report('Google 연결을 완료하지 못했어요. 다시 시도해 주세요.','Google sign-in did not finish. Try again.');return;
     }
     timer=setTimeout(poll,700);
    };
    timer=setTimeout(poll,700);
   }catch{active.stop();report('Google 연결을 시작하지 못했어요.','Could not start Google sign-in.');}
  })();
 }
