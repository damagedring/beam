import {draftByteLimit,isDriveId,isNonce,validInspectionLog} from './core.mjs';

const base='https://www.googleapis.com',api='/drive/v3/files',upload='/upload'+api;
const format='beam-inspection-history',tag='beamHistory',marker='v1',writerTag='beamWriter';
const fields='id,name,parents,appProperties,mimeType,trashed,size,version,headRevisionId,capabilities(canEdit)';
const maxInspections=50_000;
export const defaultHistoryName='Beam-inspection-history.json';

const hasKeys=(object,keys)=>object&&typeof object==='object'&&!Array.isArray(object)&&
 Object.keys(object).length===keys.length&&keys.every(key=>Object.hasOwn(object,key));

async function readHistory(response,expected,signal){
 if(!response.body)throw Error('history-conflict');
 const reader=response.body.getReader();
 const decoder=new TextDecoder('utf-8',{fatal:true});
 const chunks=[];
 let total=0;
 try{
  for(;;){
   signal?.throwIfAborted();
   const {done,value}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>draftByteLimit)throw Error('history-size');
   if(total>expected)throw Error('history-conflict');
   chunks.push(decoder.decode(value,{stream:true}));
  }
  if(total!==expected)throw Error('history-conflict');
  chunks.push(decoder.decode());
  const history=JSON.parse(chunks.join(''));
  if(!hasKeys(history,['format','version','inspections'])||history.format!==format||history.version!==1||
    !Array.isArray(history.inspections)||history.inspections.length>maxInspections)throw Error('history-conflict');
  const ids=new Set();
  for(const entry of history.inspections){
   if(!hasKeys(entry,['id','log'])||!isNonce(entry.id)||ids.has(entry.id)||!validInspectionLog(entry.log))throw Error('history-conflict');
   ids.add(entry.id);
  }
  return history.inspections;
 }catch(error){
  void reader.cancel().catch(()=>{});
  if(error instanceof SyntaxError||error instanceof TypeError)throw Error('history-conflict');
  throw error;
 }finally{reader.releaseLock();}
}

export function historyName(value) {
 const valueText=typeof value==='string'?value.trim():'';
 const stem=valueText.replace(/\.json$/iu,'');
 if(!stem.trim()||stem==='.'||stem==='..'||stem.length>120||/[\x00-\x1f\x7f/\\]/u.test(stem))return '';
 return stem+'.json';
}

export async function verifyHistoryTarget({accessToken,folder,name,request=globalThis.fetch,signal}){
 if(historyName(name)!==name||typeof accessToken!=='string'||!/^[\x21-\x7e]+$/.test(accessToken))throw Error('invalid-history-target');
 const response=await request(base+'/drive/v3/about?fields=user(permissionId)',{
  headers:{Authorization:'Bearer '+accessToken},cache:'no-store',credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',signal,
 });
 if(response.status===401)throw Error('expired');
 if(!response.ok)throw Error('drive-unavailable');
 const account=(await response.json()).user?.permissionId;
 if(!isDriveId(account)||(folder&&(!isDriveId(folder.id)||folder.driveId&&!isDriveId(folder.driveId))))throw Error('invalid-history-target');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([account,folder?.driveId??null,folder?.id??'root',name])));
 return Object.freeze({account,key:Array.from(new Uint8Array(digest),number=>number.toString(16).padStart(2,'0')).join('')});
}

export function createHistoryWriter({request=globalThis.fetch,storage=globalThis.localStorage,locks=globalThis.navigator?.locks,random=()=>crypto.randomUUID().replaceAll('-',''),allowFirstCreate=false,replaceHistory}={}){
 return async function syncHistory({accessToken,packet,signal,folder,name}){
  if(!locks?.request||!storage)throw Error('local-lock-unavailable');
  if(historyName(name)!==name||typeof accessToken!=='string'||!/^[\x21-\x7e]+$/.test(accessToken))throw Error('invalid-history-target');
  return locks.request('beam-drive-inspection-history',{signal},async()=>{
   const writerKey='beam.history.writer.v1';
   let writer=storage.getItem(writerKey);
   if(!isNonce(writer)){writer=random();if(!isNonce(writer))throw Error('invalid-writer');storage.setItem(writerKey,writer);}
   const headers={Authorization:'Bearer '+accessToken,...(folder?.resourceKey?{'X-Goog-Drive-Resource-Keys':folder.id+'/'+folder.resourceKey}:{})};
   const params=folder?.driveId?{supportsAllDrives:'true'}:{};
   const folderId=folder?.id;
   const call=(path,search={},options={})=>request(base+path+'?'+new URLSearchParams(search),{
    cache:'no-store',credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',signal,...options,
    headers:{...headers,...options.headers},
   });
   const checked=async response=>{
    if(response.status===401)throw Error('expired');
    if(!response.ok)throw Error('drive-unavailable');
    return response.json();
   };
   // My Drive's root is not a Picker-granted file. Use the documented root
   // alias for listing and keep reservation IDs isolated by the Drive account.
   const root=folderId??'root';
   const account=(await checked(await call('/drive/v3/about',{fields:'user(permissionId)'}))).user?.permissionId;
   if(!isDriveId(root)||!isDriveId(account))throw Error('invalid-history-target');
   const reservedKey='beam.history.reserved.v2.'+JSON.stringify([account,folder?.driveId??null,root]);
   const legacyKey='beam.history.reserved.v1.'+(folderId??'root:'+account);
   const expectedParentKey=reservedKey+'.parent';
   const expectedParent=folderId??storage.getItem(expectedParentKey)??storage.getItem(legacyKey+'.parent');
   const list=await checked(await call(api,{...params,q:`'${root}' in parents and trashed = false and appProperties has { key='${tag}' and value='${marker}' }`,
    fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'2',
    ...(folder?.driveId?{corpora:'drive',driveId:folder.driveId,includeItemsFromAllDrives:'true'}:{corpora:'user'}),
   }));
   if(!Array.isArray(list.files)||list.files.length>1||list.nextPageToken||list.incompleteSearch)throw Error('history-conflict');
   let file=list.files[0],reserved=storage.getItem(reservedKey)??storage.getItem(legacyKey),fromReservation=false;
   if(file&&isDriveId(reserved)&&file.id!==reserved)throw Error('history-conflict');
   // Search can lag a successful create. Resolve the reserved ID directly before retrying it.
   if(!file&&isDriveId(reserved)){
    const response=await call(api+'/'+reserved,{...params,fields});
    if(response.status!==404){file=await checked(response);fromReservation=true;}
   }
   if(file&&(!isDriveId(file.id)||file.trashed!==false||file.mimeType!=='application/json'||file.appProperties?.[tag]!==marker||file.parents?.length!==1||!isDriveId(file.parents[0])||(expectedParent&&file.parents[0]!==expectedParent)))throw Error('history-conflict');
   if(!file&&!packet)return {id:null};
   if(file&&(file.appProperties[writerTag]!==writer||file.capabilities?.canEdit!==true))throw Error('history-writer');
   let entries=[];
   if(file){
    storage.setItem(reservedKey,file.id);
    if(!fromReservation&&!folderId)storage.setItem(expectedParentKey,file.parents[0]);
    const size=Number(file.size);
    if(typeof file.size!=='string'||!/^\d+$/.test(file.size)||size<1||size>draftByteLimit)throw Error('history-size');
    const response=await call(api+'/'+file.id,{...params,alt:'media'});
    if(response.status===401)throw Error('expired');
    if(!response.ok)throw Error('drive-unavailable');
    entries=await readHistory(response,size,signal);
   }
   const recorded=packet&&entries.find(entry=>entry.id===packet.job);
   if(recorded&&JSON.stringify(recorded.log)!==JSON.stringify(packet.log))throw Error('history-conflict');
   if(file&&(!packet||recorded)&&file.name===name)return {id:file.id,appended:false};
   if(file&&file.name!==name)throw Error('history-conflict');
   if(file&&fromReservation&&!expectedParent)throw Error('history-conflict');
   if(file&&!replaceHistory)throw Error('history-replacement-unavailable');
   if(!file&&!allowFirstCreate)throw Error('history-creation-unavailable');
   if(packet&&!recorded){
    if(entries.length>=maxInspections)throw Error('history-size');
    entries.push({id:packet.job,log:packet.log});
   }
   if(!file&&!isDriveId(reserved)){
    const ids=await checked(await call(api+'/generateIds',{count:'1',space:'drive'}));
    reserved=ids.ids?.[0];
    if(!isDriveId(reserved))throw Error('drive-unavailable');
    storage.setItem(reservedKey,reserved);
   }
   const id=file?.id??reserved;
   const metadata={name,id,...(folderId?{parents:[folderId]}:{}),mimeType:'application/json',appProperties:{[tag]:marker,[writerTag]:writer}};
   const path=upload,method='POST';
   const body=new TextEncoder().encode(JSON.stringify({format,version:1,inspections:entries}));
   if(body.byteLength>draftByteLimit)throw Error('history-size');
   // Capability is supplied by a transport that can bind the exact read revision at commit.
   if(file){
    const current={id:file.id,parent:file.parents[0],version:file.version,headRevisionId:file.headRevisionId};
    if(!current.version||!current.headRevisionId)throw Error('history-conflict');
    const replaced=await replaceHistory({current,body,signal,folder,name,accessToken});
    if(replaced?.id!==file.id||replaced.parent!==current.parent)throw Error('drive-unavailable');
    return {id:file.id,appended:true};
   }
   let response;
   if(body.byteLength<=5_000_000){
    const boundary='beam_'+random();
    const multipart=new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`,body,`\r\n--${boundary}--\r\n`]);
    response=await call(path,{...params,uploadType:'multipart',fields:'id,parents'},{method,headers:{'Content-Type':'multipart/related; boundary='+boundary},body:multipart});
   }else{
    const start=await call(path,{...params,uploadType:'resumable',fields:'id,parents'},{method,headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/json','X-Upload-Content-Length':String(body.byteLength)},body:JSON.stringify(metadata)});
    if(start.status===401)throw Error('expired');
    if(!start.ok)throw Error('drive-unavailable');
    const session=new URL(start.headers.get('Location')||'invalid',base);
    if(session.origin!==base||session.pathname!==path||session.username||session.password||session.hash||!session.searchParams.get('upload_id'))throw Error('drive-unavailable');
    response=await call(path,Object.fromEntries(session.searchParams),{method:'PUT',headers:{'Content-Type':'application/json','Content-Range':`bytes 0-${body.byteLength-1}/${body.byteLength}`},body});
   }
   const updated=await checked(response);
   if(updated.id!==id||updated.parents?.length!==1||!isDriveId(updated.parents[0])||(expectedParent&&updated.parents[0]!==expectedParent))throw Error('drive-unavailable');
   if(!folderId)storage.setItem(expectedParentKey,updated.parents[0]);
   return {id,appended:!!packet&&!recorded};
  });
 };
}
