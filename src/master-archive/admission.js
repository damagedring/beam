import {readInspectionFrame,maxArchiveBodyBytes} from '../inspection-archive/frame.js';
import {archiveWorkFacts} from './reconcile.js';
import {readMasterContainer} from './container.js';
import {fail,guard,hashBlob,maxMasterBytes,maxMasterFileBytes,maxMasterMembers,maxMasterPage,readMasterFrame} from './master-frame.js';

const objectBudget=maxMasterBytes-1024*1024;
const pendingCodes=new Set(['locked','locked-or-damaged','invalid-key','plain-assignment-required']);
const knownCodes=new Set(['unsupported','unsupported-master','bounds','wrong-scope','damaged-member','not-beam',
 'not-master','invalid-directory','damaged-master','invalid-journal','storage','size',...pendingCodes]);
const report=error=>knownCodes.has(error?.code)?error.code:error?.name==='QuotaExceededError'?'storage':'invalid';
const handleName=(value,max=180)=>typeof value==='string'&&value.isWellFormed()?value.slice(0,max):null;
const itemSource=(input,blob,member=null)=>({input,name:handleName(blob?.name),member});

export async function stageInspectionBatch({s,session:{exchange,authorize,signal},files,key,masterKey,assignPlain,retry,onResult,member}){
 const input=Array.from(files??[]);
 if(!Array.isArray(retry)||retry.length>maxMasterPage||input.length+retry.length>maxMasterMembers||
  !input.length&&!retry.length)fail('bounds');
 const results=[],pending=new Map(),blobs=new Map();
 const knownClaims=new Set(Array.from(s.entries.values()).filter(x=>x.facts)
  .map(x=>x.facts.work+':'+x.facts.revision+':'+x.facts.evidence));
 let budget=s.bytes,novel=0,notReadFiles=0,notReadMembers=0;
 function mark(source,status,hash=null){
  const result={source,status,hash};
  results.push(result);onResult?.(structuredClone(result));
 }
 const priorSize=hash=>blobs.get(hash)?.size??s.files.get(hash)?.size??s.prior?.size(hash)??0;
 const ensureSpace=(hash,bytes,already)=>{
  if((!already&&novel+s.entries.size>=maxMasterMembers)||budget+bytes.size-priorSize(hash)>objectBudget)fail('bounds');
 };
 const stage=(e,bytes)=>{
  if(!pending.has(e.hash)&&!s.entries.has(e.hash))novel++;
  budget+=bytes.size-priorSize(e.hash);
  pending.set(e.hash,e);blobs.set(e.hash,bytes);
 };
 async function child(bytes,source){
  await guard(authorize,signal);
  if(!(bytes instanceof Blob)||!bytes.size||bytes.size>32+maxArchiveBodyBytes){mark(source,'bounds');return;}
  try{
   const {mode}=await readInspectionFrame(bytes);
   const hash=await hashBlob(bytes),staged=pending.get(hash),earlier=staged??s.entries.get(hash);
   if(earlier?.facts&&(staged||!s.damage.has(hash)&&!s.unverified.has(hash))){
    mark(source,'duplicate',hash);return;
   }
   if(earlier&&!s.damage.has(hash)&&mode==='encrypted'&&(s.mode==='plain'||!key)){mark(source,'locked',hash);return;}
   ensureSpace(hash,bytes,earlier);
   if(mode==='plain'&&!assignPlain)fail('plain-assignment-required');
   const lock=()=>{
    stage({hash,mode,admission:'locked',facts:null,packageId:null,source:null},bytes);
   };
   if(mode==='encrypted'&&(s.mode==='plain'||!key)){lock();mark(source,'locked',hash);return;}
   let verified;
   try{verified=await exchange.open({file:bytes,key,representation:true,verified:true,signal});}
   catch(error){
    await guard(authorize,signal);
    if(mode==='encrypted'&&pendingCodes.has(report(error))){
     // A wrong key may prevent a newly sighted opaque object from being
     // admitted, but cannot erase any existing verified claim.
     if(!earlier?.facts)lock();
     mark(source,report(error),hash);return;
    }
    throw error;
   }
   if(verified.representation.fileHash!==hash||verified.representation.mode!==mode)fail('invalid');
   if(mode==='encrypted'&&verified.scope!==s.scope)fail('wrong-scope');
   const {packageId,source:convertedFrom=null}=verified.representation;
   const facts=await archiveWorkFacts(verified);
   const entry={hash,mode,facts,packageId,source:s.mode==='plain'?null:convertedFrom,
    admission:mode==='plain'?'operator-assigned':'authenticated-scope'};
   await guard(authorize,signal);
   stage(entry,bytes);
   const k=facts.work+':'+facts.revision+':'+facts.evidence;
   mark(source,knownClaims.has(k)?'duplicate':'admitted',hash);
   knownClaims.add(k);
  }catch(error){await guard(authorize,signal);mark(source,report(error));}
 }
 for(const [i,hash] of retry.entries()){
  if(s.mode!=='encrypted'||s.entries.get(hash)?.admission!=='locked')fail('wrong-scope');
  const source=itemSource(i+1,null,hash.slice(0,10));
  try{await child(await member(hash),source);}
  catch(error){await guard(authorize,signal);mark(source,report(error));}
 }
 for(const [i,file] of input.entries()){
  await guard(authorize,signal);
  if(results.length>=maxMasterMembers){notReadFiles=input.length-i;break;}
  const source=itemSource(i+retry.length+1,file);
  if(!(file instanceof Blob)||file.size>maxMasterFileBytes){mark(source,'bounds');continue;}
  try{await readMasterFrame(file);}
  catch(error){
   if(error?.code==='not-master'){await child(file,source);continue;}
   mark(source,report(error));continue;
  }
  try{
   const master=await readMasterContainer({file,key:masterKey,scope:s.scope,authorize,signal,exchange});
   if(!master.entries.size){mark(source,'invalid');continue;}
   let i=0;
   for(const hash of master.entries.keys()){
    if(results.length>=maxMasterMembers){notReadMembers+=master.entries.size-i;break;}
    const nested={...source,member:++i};
    try{await child(await master.member(hash,{authorize,signal}),nested);}
    catch(error){await guard(authorize,signal);mark(nested,report(error));}
   }
  }catch(error){await guard(authorize,signal);mark(source,report(error));}
 }
 await guard(authorize,signal);
 const batch={submitted:input.length+retry.length,checked:results.length,duplicates:0,pending:0,rejected:0,notReadFiles,notReadMembers};
 for(const {status} of results){
  if(status==='duplicate')batch.duplicates++;
  else if(pendingCodes.has(status))batch.pending++;
  else if(status!=='admitted')batch.rejected++;
 }
 return {results,batch,pending,blobs,budget};
}
