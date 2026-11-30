import {createDriveWorkFile, decodeInspectionLog, isNonce} from './core.mjs';

export function createDriveAutosave({nonce,send,stop,save=createDriveWorkFile,now=Date.now}){
 let token='',expires=0,upload=null,closed=false;
 function end(reason){
  if(closed)return;
  closed=true;token='';upload?.abort();stop(reason);
 }
 function authorize(accessToken,expiresIn){
  const ms=Number(expiresIn)*1000;
  if(closed||token||typeof accessToken!=='string'||!accessToken||!Number.isFinite(ms)||ms<1000)return false;
  token=accessToken;expires=now()+Math.min(ms,3_600_000);
  return true;
 }
 async function receive(message){
  if(closed||!isNonce(nonce)||message?.nonce!==nonce)return;
  if(message.type==='beam-drive/cancel'){end(upload?'uncertain':'cancel');return;}
  if(message.type!=='beam-drive/log')return;
  if(!token||now()>=expires){end('expired');return;}
  if(upload){end('uncertain');return;}
  let packet;
  try{packet=decodeInspectionLog(message,nonce);}catch{end('failed');return;}
  const controller=new AbortController();upload=controller;
  try{
   const result=await save({accessToken:token,packet,signal:controller.signal});
   if(!closed)send({type:'beam-drive/log-saved',nonce,job:message.job,id:result.id});
  }catch(error){end(error?.message==='upload-unconfirmed'?'uncertain':'failed');}
  finally{upload=null;}
 }
 return {authorize,receive,end};
}
