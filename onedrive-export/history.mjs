const maxBytes=50_000_000;
const maxInspections=50_000;
const format='beam-inspection-history';
const nonce=/^[a-f0-9]{32}$/;
const id=/^(?!\.{1,2}$)[A-Za-z0-9!._-]{1,240}$/;
const tag=/^"[^"\r\n]{1,240}"$/;
const keys=(x,required,optional=[])=>x&&typeof x==='object'&&!Array.isArray(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const code=x=>typeof x==='string'&&!!x.trim()&&x.length<=500;
const time=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const count=x=>Number.isSafeInteger(x)&&x>0;
const isId=x=>typeof x==='string'&&id.test(x);
const isNonce=x=>typeof x==='string'&&nonce.test(x);
const encoder=new TextEncoder();
const safeFetch={mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'};
const validateLog=log=>keys(log,['format','version','workflow','order','carton','at','outcome','scans'])&&log.format==='beam-inspection-log'&&log.version===1&&['return','outbound','inventory'].includes(log.workflow)
 &&code(log.order)&&(log.carton===null||code(log.carton))&&time(log.at)&&['matched','difference'].includes(log.outcome)
 &&Array.isArray(log.scans)&&log.scans.length>0&&log.scans.length<=200000&&log.scans.every(scan=>keys(scan,['code','quantity','at','unit'],['innerBox'])
 &&code(scan.code)&&count(scan.quantity)&&time(scan.at)&&['each','case'].includes(scan.unit)&&(!Object.hasOwn(scan,'innerBox')||count(scan.innerBox)));
const fileName='Beam-inspection-history.json';
const pathPart=encodeURIComponent;
function downloadUrl(value,kind){
 let parsed;
 try{parsed=new URL(value);}catch{throw Error('history-conflict');}
 const family=kind==='personal'?/^[a-z0-9-]+\.files\.1drv\.com$/:/^[a-z0-9-]+\.sharepoint\.com$/;
 if(parsed.protocol!=='https:'||parsed.port||parsed.username||parsed.password||parsed.hash||!family.test(parsed.hostname))throw Error('history-conflict');
 return parsed.href;
}
async function readHistory(response,size,job){
 if(!response.ok||!response.body||!count(size)||size>maxBytes)throw Error('history-conflict');
 const reader=response.body.getReader(),parts=[],decoder=new TextDecoder('utf-8',{fatal:true});
 let total=0;
 try{
  for(;;){
   const chunk=await reader.read();if(chunk.done)break;
   total+=chunk.value.byteLength;
   if(total>size)throw Error('history-conflict');
   parts.push(decoder.decode(chunk.value,{stream:true}));
  }
  parts.push(decoder.decode());
 }catch(error){
  void reader.cancel().catch(()=>{});
  if(error instanceof TypeError)throw Error('history-conflict');
  throw error;
 }finally{reader.releaseLock();}
 if(total!==size)throw Error('history-conflict');
 let previous;
 try{previous=JSON.parse(parts.join(''));}catch{throw Error('history-conflict');}
 if(!keys(previous,['format','version','writer','inspections'])||previous.format!==format||previous.version!==1||
  !isNonce(previous.writer)||!Array.isArray(previous.inspections)||previous.inspections.length>maxInspections)throw Error('history-conflict');
 const unique=new Set();let recorded;
 for(const entry of previous.inspections){
  if(!keys(entry,['id','log'])||!isNonce(entry.id)||unique.has(entry.id)||!validateLog(entry.log))throw Error('history-conflict');
  unique.add(entry.id);
  if(entry.id===job)recorded=entry;
 }
 return {history:previous,recorded};
}
export function createOneDriveHistory({request=globalThis.fetch,storage=globalThis.localStorage,locks=globalThis.navigator?.locks,random=()=>crypto.randomUUID().replaceAll('-','')}={}){
 return async ({token,kind,driveId,folderId,job,text,signal})=>{
  if(typeof token!=='string'||!/^[\x21-\x7e]+$/.test(token)||!isId(driveId)||!isId(folderId)||!isNonce(job))throw Error('invalid-target');
  if(typeof text!=='string'||text.length>maxBytes||encoder.encode(text).byteLength>maxBytes)throw Error('invalid-log');
  const log=text===''?null:JSON.parse(text);
  if(text!==''&&!validateLog(log))throw Error('invalid-log');
  if(!locks?.request||!storage)throw Error('local-lock-unavailable');
  return locks.request('beam-onedrive-history',{signal},async()=>{
   const key='beam.onedrive.writer.v1';
   let writer=storage.getItem(key);
   if(!isNonce(writer)){writer=random();if(!isNonce(writer))throw Error('local-lock-unavailable');storage.setItem(key,writer);}
   const graph='https://graph.microsoft.com/v1.0/drives/'+pathPart(driveId)+'/items/';
   const folder=graph+pathPart(folderId)+':/'+fileName+':';
   const pinKey='beam.onedrive.history.'+JSON.stringify([kind,driveId,folderId]);
   const pinned=storage.getItem(pinKey);
   const headers={Authorization:'Bearer '+token};
   const itemMatches=item=>isId(item?.id)&&item.name===fileName&&item.file&&item.parentReference?.driveId===driveId&&item.parentReference.id===folderId;
   const read=async url=>{
    const result=await request(url,{...safeFetch,method:'GET',headers,signal});
    if(result.status===401)throw Error('expired');
    return result;
   };
   const exact=await read(folder+'?$select=id,name,file,size,eTag,parentReference,@microsoft.graph.downloadUrl');
   let file,history={format,version:1,writer,inspections:[]};
   if(exact.ok){
    file=await exact.json();
    if(!itemMatches(file)||(pinned&&file.id!==pinned)||typeof file.eTag!=='string'||!tag.test(file.eTag)||!count(file.size)||file.size>maxBytes)throw Error('history-conflict');
    const previous=await request(downloadUrl(file['@microsoft.graph.downloadUrl'],kind),{...safeFetch,method:'GET',signal});
    const parsed=await readHistory(previous,file.size,log?job:null);
    history=parsed.history;
    if(!log)return {id:file.id,changed:false};
    if(history.writer!==writer)throw Error('history-writer');
    storage.setItem(pinKey,file.id);
    const stored=parsed.recorded;
    if(stored){
     if(JSON.stringify(stored.log)!==JSON.stringify(log))throw Error('history-conflict');
     return {id:file.id,changed:false};
    }
    // Recheck the revision after download, then send the same precondition with the write.
    const recheck=await read(graph+pathPart(file.id)+'?$select=id,name,file,size,eTag,parentReference');
    if(!recheck.ok)throw Error('history-conflict');
    const current=await recheck.json();
    if(!itemMatches(current)||current.id!==file.id||current.eTag!==file.eTag||current.size!==file.size)throw Error('history-conflict');
   }else if(exact.status!==404)throw Error('history-unavailable');
   else if(pinned)throw Error('history-conflict');
   if(!log)return {id:null,changed:false};
   if(history.inspections.length>=maxInspections)throw Error('history-size');
   history.inspections.push({id:job,log});
   const bytes=encoder.encode(JSON.stringify(history));
   if(bytes.byteLength>maxBytes)throw Error('history-size');
   const path=file?graph+pathPart(file.id)+'/content':folder+'/content?@microsoft.graph.conflictBehavior=fail';
   const response=await request(path,{...safeFetch,method:'PUT',headers:{...headers,'Content-Type':'application/json',...(file?{'If-Match':file.eTag}:{})},body:bytes,signal});
   if(response.status===401)throw Error('expired');
   if(response.status===412||response.status===409)throw Error('history-conflict');
   if(response.status!==(file?200:201))throw Error('upload-unconfirmed');
   const item=await response.json();
   if(!itemMatches(item)||(file&&item.id!==file.id)||item.size!==bytes.byteLength)throw Error('upload-unconfirmed');
   storage.setItem(pinKey,item.id);
   return {id:item.id,changed:true};
  });
 };
}
