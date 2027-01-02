import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {archiveCanonicalBytes} from '../src/inspection-archive/canonical-json.js';
import {protectedArchives,maxArchiveBodyBytes,readInspectionFrame} from '../src/inspection-archive/frame.js';
import {archiveBindingDigest} from '../src/master-archive/collection-client.js';
import {checkedMasterScope,digestPattern,maxMasterFileBytes,modes,safeText,shape,workflows} from '../src/master-archive/master-frame.js';
import {inspectPublishedArchive,verifyArchiveCheckpoint} from '../src/master-archive/publication.js';

const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const digest=value=>typeof value==='string'&&digestPattern.test(value);
const canonical=value=>Buffer.from(archiveCanonicalBytes(value)).toString('utf8');
const exact=(a,b)=>canonical(a)===canonical(b);
const fail=(status,reason)=>{throw Object.assign(Error(reason),{status});};
const denied=()=>fail(403,'archive-assignment');
const locked=()=>fail(423,'archive-locked');
const missing=()=>fail(404,'archive-unavailable');
const invalid=()=>fail(422,'archive-input');
const json=value=>Response.json(value,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const file=bytes=>bytes?new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(bytes.length),
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}):missing();

export const archiveCollectionMethods=Object.freeze({
  binding:'GET',lookup:'GET',submit:'POST',manager:'GET',changes:'GET',inventory:'GET',child:'GET',head:'GET',
  checkpoint:'GET',master:'GET',lease:'POST',stage:'POST',staged:'GET',switch:'POST',
});

async function readBytes(request,limit,signal){
  const size=request.headers.get('Content-Length');
  if(size!==null&&(!/^\d+$/.test(size)||Number(size)>limit))invalid();
  const reader=request.body?.getReader();
  if(!reader)invalid();
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  const chunks=[];
  let received=0;
  try{
    while(true){
      signal.throwIfAborted();
      const {done,value}=await reader.read();
      signal.throwIfAborted();
      if(done)break;
      received+=value.byteLength;
      if(received>limit)invalid();
      chunks.push(value);
    }
    if(!received)invalid();
    return Buffer.concat(chunks,received);
  }finally{signal.removeEventListener('abort',cancel);await reader.cancel().catch(()=>{});reader.releaseLock();}
}

function validDestination(destination,target){
  const keys=target.driveId?'driveId,folderId,writer':'folderId,ownerId,writer';
  return shape(destination,keys)&&id(destination.writer)&&destination.writer!==target.account&&
    destination.folderId===target.folderId&&
    (target.driveId?destination.driveId===target.driveId:destination.ownerId===target.ownerId);
}
function validRecipients(grant){
  if(grant.mode==='plain')return grant.recipients===null;
  const recipients=grant.recipients;
  return shape(recipients,'fingerprints,generation,reader,recovery')&&
    Number.isSafeInteger(recipients.generation)&&recipients.generation>0&&recipients.generation<=0x7fffffff&&
    safeText(recipients.reader,8192)&&safeText(recipients.recovery,8192)&&recipients.reader!==recipients.recovery&&
    shape(recipients.fingerprints,'reader,recovery')&&[recipients.fingerprints.reader,recipients.fingerprints.recovery].every(digest);
}
function verifyWorker(grant,{account,assignment:{worker,profile}}){
  if(!grant)missing();
  if(!protectedArchives&&grant.mode!=='plain')fail(423,'archive-locked');
  if(!worker||grant.mode==='plain'&&grant.assignPlain!==true||!shape(grant,'actor,assignPlain,consent,destination,inbox,mode,profile,projection,recipients,scope,workflows')||
    grant.actor!==account||grant.inbox!==account||!id(grant.inbox)||!modes.has(grant.mode)||typeof grant.assignPlain!=='boolean'||
    !Number.isSafeInteger(grant.consent)||grant.consent<1||grant.projection!=='beam-inspection-v1'||
    !shape(grant.profile,'fileId,revision')||grant.profile.fileId!==profile.fileId||!digest(grant.profile.revision)||
    !validDestination(grant.destination,worker)||!validRecipients(grant)||
    !Array.isArray(grant.workflows)||!grant.workflows.length||new Set(grant.workflows).size!==grant.workflows.length||
    !grant.workflows.every(value=>workflows.includes(value)))denied();
  checkedMasterScope(grant.scope);
  return grant;
}
function verifyManager(grant,{account,assignment:{streams}}){
  if(!grant)missing();
  if(!protectedArchives&&grant.mode!=='plain')fail(423,'archive-locked');
  if(!streams||!shape(grant,'actor,inboxes,keyId,mode,scope')||grant.actor!==account||!id(grant.keyId)||
    !modes.has(grant.mode)||!Array.isArray(grant.inboxes)||grant.inboxes.length>100||
    !grant.inboxes.every(inbox=>id(inbox)&&streams.some(stream=>stream.account===inbox))||
    new Set(grant.inboxes).size!==grant.inboxes.length)denied();
  checkedMasterScope(grant.scope);
  return grant;
}

export function createArchiveCollectionService({store,grantFor,trustedKey,publication}){
  return async function handle(route,req,context){
    const {account,generation,signal,assignment,revalidate,readProfile,accessToken}=context;
    const params=new URL(req.url).searchParams, lookup=key=>params.get(key);
    const grant=await grantFor({account,assignment,signal});
    const workerRoute=['binding','lookup','submit'].includes(route);
    const verify=workerRoute?verifyWorker:verifyManager;
    const binding=verify(grant,context);
    const {scope,inbox}=binding;
    const verifyCurrent=async()=>{
      const current=await revalidate();
      const nextContext={...context,assignment:current};
      const fresh=verify(await grantFor({account,assignment:current,signal}),nextContext);
      signal.throwIfAborted();
      if(!exact(fresh,binding))fail(409,'archive-binding-changed');
      return current;
    };
    const verifyProfile=async()=>{
      const live=await readProfile();
      if(live.fileId!==binding.profile.fileId||live.revision!==binding.profile.revision)denied();
      return verifyCurrent();
    };
    const authority={binding,generation,signal,accessToken,authorize:workerRoute?verifyProfile:verifyCurrent};
    const exposed=async value=>{
      const result=await value;
      await verifyCurrent();
      return result;
    };
    const folder=target=>store.checkAccess?.(target,authority);
    const checkedId=key=>{const value=lookup(key);if(!id(value))invalid();return value;};
    if(workerRoute){
      await verifyProfile();
      await folder(inbox);
      if(route==='binding')return json(await exposed(binding));
      const deliveryId=checkedId('id');
      if(route==='lookup'){
        const receipt=await exposed(store.receipt(scope,inbox,deliveryId,authority));
        if(!receipt)return missing();
        if(receipt.binding.actor!==account||!exact(receipt.binding,binding))denied();
        return json(receipt);
      }
      const revision=lookup('revision'),sha=lookup('digest'),workflow=lookup('workflow');
      if(!(safeText(revision,256)&&digest(sha)&&binding.workflows.includes(workflow)))invalid();
      if(binding.mode==='plain'&&!binding.assignPlain||lookup('binding')!==await archiveBindingDigest(binding))denied();
      const body=await readBytes(req,maxArchiveBodyBytes+32,signal);
      const frame=await readInspectionFrame(new Blob([body])).catch(invalid);
      if(frame.mode!==binding.mode)invalid();
      if(frame.mode==='plain'){
        const codec=createInspectionFileCodec({validateProjection:value=>value?.workflow===workflow&&value.revisionId===revision});
        await codec.open(new Blob([body]),{mode:'plain',authorize:()=>!signal.aborted,signal}).catch(invalid);
      }
      await verifyProfile();
      return json(await exposed(store.submit({binding,id:deliveryId,workflow,revision,digest:sha,body},exact,authority)));
    }
    await verifyCurrent();
    if(route==='manager')return json({scope,mode:binding.mode,keyId:binding.keyId,inboxes:binding.inboxes,
      ...(publication===false?{publication:false}:{}),
    });
    if(route==='changes'||route==='inventory'||route==='child'){
      const requested=checkedId('inbox');
      if(!binding.inboxes.includes(requested))denied();
      await folder(requested);
      if(route==='child'){
        const id=checkedId('id');
        const original=await exposed(store.childBinding(scope,requested,id));
        if(!protectedArchives&&original&&original.mode!=='plain')locked();
        const bytes=await exposed(store.child(scope,requested,id,authority));
        if(!protectedArchives&&bytes){
          const frame=await readInspectionFrame(new Blob([bytes])).catch(invalid);
          if(frame.mode!=='plain')locked();
        }
        await verifyCurrent();
        return file(bytes);
      }
      const value=lookup('cursor');
      if(!/^(0|[1-9]\d{0,14})$/.test(value??''))invalid();
      return json(await exposed(store.list(scope,requested,Number(value),route==='inventory'?50:25)));
    }
    await folder(null);
    await verifyCurrent();
    if(route==='head')return json(await exposed(store.head(scope)));
    if(route==='checkpoint')return json(await exposed(store.checkpoint(scope,checkedId('id')))??missing());
    const inspect=bytes=>inspectPublishedArchive({file:new Blob([bytes]),scope,signal,authorize:()=>!signal.aborted})
      .catch(error=>error.code==='locked'?locked():invalid());
    if(route==='master'||route==='staged'){
      const id=checkedId('id'),prior=await exposed(store.checkpoint(scope,id));
      if(!protectedArchives&&prior&&prior.checkpoint.record.mode!=='plain')locked();
      const bytes=await exposed(store[route](scope,id,authority));
      if(!protectedArchives&&bytes)await inspect(bytes);
      await verifyCurrent();
      return file(bytes);
    }
    if(!protectedArchives){
      const prior=await exposed(store.head(scope));
      if(prior&&prior.checkpoint.record.mode!=='plain')fail(423,'archive-locked');
      if(prior&&route==='switch'){
        const previous=await exposed(store.master(scope,prior.checkpoint.record.id,authority));
        await inspect(previous);
      }
    }
    if(route==='lease')return json(await exposed(store.lease(scope,generation)));
    if(route==='stage'){
      const candidate=checkedId('id'),bytes=await readBytes(req,maxMasterFileBytes,signal);
      await verifyCurrent();
      if(!protectedArchives)await inspect(bytes);
      await verifyCurrent();
      return json(await exposed(store.stage(scope,candidate,bytes,authority)));
    }
    const packet=await readBytes(req,32*1024,signal).then(bytes=>{
      try{return JSON.parse(bytes);}catch{return invalid();}
    });
    if(!shape(packet,'checkpoint,writer')||!Number.isSafeInteger(packet.writer)||packet.writer<1||
      packet.checkpoint?.record?.scope!==scope||packet.checkpoint.record.keyId!==binding.keyId||
      packet.checkpoint.record.mode!==binding.mode||!Array.isArray(packet.checkpoint.record.cutoff)||
      packet.checkpoint.record.cutoff.length!==binding.inboxes.length||
      packet.checkpoint.record.cutoff.some(row=>!binding.inboxes.includes(row?.[0])))invalid();
    const commitment=await verifyArchiveCheckpoint(packet.checkpoint,trustedKey).catch(invalid);
    await verifyCurrent();
    if(!protectedArchives){
      const candidate=await exposed(store.staged(scope,packet.checkpoint.record.id,authority));
      if(!candidate)fail(422,'archive-candidate-digest');
      await inspect(candidate);
    }
    await verifyCurrent();
    return json(await exposed(store.switchHead(scope,generation,packet.writer,packet.checkpoint,commitment,authority)));
  };
}
