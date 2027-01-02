import {protectedArchives} from '../inspection-archive/frame.js';
import { attachPortableInspections } from '../app/portable-inspections.js';
import { createLocalArchiveExchange } from '../inspection-archive/local-exchange.js';
import { attachMasterPanel } from './master-panel.js';

const byId=id=>document.getElementById(id);
const isEnglish=navigator.language.toLowerCase().startsWith('en');
const l=(ko,en)=>isEnglish?en:ko;
const open=byId('portableReaderOpen'),settings=byId('portableReaderSettings'),prepare=byId('portableReaderPrepare'),status=byId('portableReaderStatus');
const version=document.querySelector('meta[name=beam-offline-build]').content;
const scheme=matchMedia('(prefers-color-scheme: dark)');
const theme=()=>{document.documentElement.dataset.theme=scheme.matches?'dark':'light';};
const disclosure=document.createElement('p');
disclosure.textContent=l('암호화하지 않은 파일은 누구나 사본만 있으면 읽을 수 있어요.','Anyone with a copy of an unencrypted file can read it.');
document.querySelector('.portable-reader-actions').before(disclosure);
theme();scheme.addEventListener('change',theme);
const master=byId('portableReaderMaster');
master.textContent=l('통합 .beam 보관함','Master .beam archive');
const worker=new URL('./offline-worker.js',document.baseURI);
worker.searchParams.set('build',version);

if(isEnglish){
 document.documentElement.lang='en'; document.title=document.title.replace('검수 보관 파일','Archived inspections');
 document.querySelector('.portable-reader-main h1').textContent='Archived inspections';
 document.querySelector('.portable-reader-main > p:nth-of-type(2)').textContent='Read the original completion without reference data. Your current work and history stay unchanged.';
 byId('portableReaderOfflineTitle').textContent='Open offline';
 document.querySelector('.portable-reader-offline > p').textContent='Prepare the reader on this device while connected. Inspection files and keys are not cached.';
 open.textContent='Open .beam inspection';settings.textContent='Reader and recovery keys';prepare.textContent='Prepare offline reading on this device';
}
function download(name,bytes,type){
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob([bytes],{type}));
 link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// This page never initializes the main workbench, its IndexedDB, or a provider.
const canUse=()=>true;
const exchange=createLocalArchiveExchange({origin:window.location.origin,credentials:window.navigator.credentials,canUse});
const archive=attachPortableInspections({document,window,l,download,canUse,sharedExchange:exchange});
attachMasterPanel({document,window,exchange,l,download,opener:master});
open.onclick=()=>archive.open(open);
settings.hidden=!protectedArchives;
if(protectedArchives)settings.onclick=()=>archive.settings(settings);
else settings.remove();

async function check(controller){
 if(controller?.scriptURL!==worker.href)return false;
 const channel=new MessageChannel();
 try{
  return await new Promise(resolve=>{
   const timeout=setTimeout(()=>resolve(false),2000);
   channel.port1.onmessage=event=>{clearTimeout(timeout);resolve(event.data===version);};
   controller.postMessage('beam-offline-status', [channel.port2]);
  });
 }finally{channel.port1.close();}
}
const ready=()=>{status.textContent=l('이 기기에서 오프라인으로 열 수 있어요. 이 페이지 주소를 보관하세요.','Ready to open offline on this device. Save this page’s address.');};
const service=navigator.serviceWorker;
if(!service){
 prepare.disabled=true;status.textContent=l('이 브라우저는 오프라인 준비를 지원하지 않아요.','This browser cannot prepare offline reading.');
}else{
 if(service.controller)void check(service.controller).then(value=>{if(value&&!prepare.disabled)ready();});
 prepare.onclick=async()=>{
  if(prepare.disabled)return;
  prepare.disabled=true;
  status.textContent=l('읽기 화면을 준비하는 중…','Preparing the reader…');
  try{
   await service.register(worker.href,{scope:'./',updateViaCache:'none'});
   for(let attempt=0;attempt<80;attempt++){
    if(await check(service.controller)){ready();return;}
    await new Promise(resolve=>setTimeout(resolve,500));
   }
   throw Error('Preparation not verified');
  }catch{status.textContent=l('준비하지 못했어요. 연결한 뒤 다시 눌러 주세요.','Could not prepare offline reading. Reconnect and retry.');}
  finally{prepare.disabled=false;}
 };
}
