import {decodeInspectionLog,isNonce} from './core.mjs';

export function createDriveAutosave({nonce,send,stop,save,now=Date.now}){
 let token='',expires=0,upload=null,closed=false,target=null;
 function end(reason){
  if(closed)return;
  closed=true;token='';target=null;upload?.abort();stop(reason);
 }
 function authorize(accessToken,expiresIn){
  const ms=Number(expiresIn)*1000;
  if(closed||token||typeof accessToken!=='string'||!accessToken||!Number.isFinite(ms)||ms<1000)return false;
  token=accessToken;expires=now()+Math.min(ms,3_600_000);
  return true;
 }
 function select(destination){if(!closed&&token&&!target)target=destination;}
 async function receive(message){
  if(closed||!isNonce(nonce)||message?.nonce!==nonce)return;
  if(message.type==='beam-drive/cancel'){end(upload?'uncertain':'cancel');return;}
  if(!['beam-drive/log','beam-drive/history-check'].includes(message.type))return;
  if(!token||now()>=expires){end('expired');return;}
  if(!target||upload||!isNonce(message.job)){end('failed');return;}
  let packet=null;
  try{if(message.type==='beam-drive/log')packet=decodeInspectionLog(message,nonce);}catch{end('failed');return;}
  const controller=new AbortController();upload=controller;
  try{
   const result=await save({accessToken:token,packet,signal:controller.signal,...target});
   if(!closed)send({type:'beam-drive/log-saved',nonce,job:message.job,id:result.id});
  }catch(error){
   if(error?.message==='expired')end('expired');
   else if(!closed){
    // Fixed diagnostics stay in the exporter; never log input, URLs or tokens.
    const pause=['history-writer','history-conflict','history-size','history-creation-unavailable','history-replacement-unavailable','local-lock-unavailable'];
    const known=['invalid-history-target','invalid-writer','drive-unavailable',...pause];
    console.warn('Beam Drive sync:',known.includes(error?.message)?error.message:error instanceof TypeError?'request-error':error?.name==='SecurityError'?'browser-storage-blocked':'sync-error');
    send({type:'beam-drive/sync-paused',nonce,job:message.job,reason:pause.includes(error?.message)?error.message:'retry'});
   }
  }finally{upload=null;}
 }
 return {authorize,select,receive,end};
}
