import {readInspectionFrame,maxArchiveBodyBytes} from '../inspection-archive/frame.js';
import {archiveWorkFacts,hasDistinctSplit,overlapKind} from './facts.js';
import {checkOriginals,readMasterContainer,saveMasterContainer} from './container.js';
import {checkedMasterScope,maxMasterFileBytes,readMasterFrame,fail,guard,hashBlob,maxMasterBytes,maxMasterMembers,maxMasterPage,modes,safeText,workflows} from './master-frame.js';
import {overlapChoices} from './journal.js';
import {reconcileMaster,verifyDecision} from './reconcile.js';
const objectBudget=maxMasterBytes-1024*1024;
const order=(a,b)=>a<b?-1:a>b?1:0;
const incomplete=new Set(['locked','locked-or-damaged','invalid-key','wrong-scope','plain-assignment-required']);
const publicError=error=>{
 const code=error?.code;
 return ['unsupported','unsupported-master','bounds','wrong-scope','plain-assignment-required','locked',
  'locked-or-damaged','invalid-key','damaged-member','not-beam','not-master','invalid-directory','damaged-master',
  'invalid-journal','storage','size'].includes(code)?code:error?.name==='QuotaExceededError'?'storage':'invalid';
};
function blank(scope,mode){
 return {scope,mode,entries:new Map(),files:new Map(),selections:new Map(),decisions:new Map(),
  damage:new Set(),history:[],prior:null,generation:1,previous:null,indexRebuilt:false,prepared:false,bytes:0};
}
function referenceMatches(facts,{query='',workflow,from,to}){
 if(workflow&&facts.workflow!==workflow)return false;
 if((from&&facts.completedAt.slice(0,10)<from)||(to&&facts.completedAt.slice(0,10)>to))return false;
 const needle=String(query).trim().slice(0,200).toLowerCase();
 return !needle||Object.values(facts.refs).some(value=>value?.toLowerCase().includes(needle));
}
function totals(entries,catalog,damage){
 const result={files:entries.size,accepted:0,duplicates:0,pending:0,locked:0,damaged:damage.size,units:{}};
 for(const row of catalog){
  result.pending+=Number(row.status==='held'||row.reasons.length>0);
  if(row.status==='accepted'){
   result.accepted++;
   const previous=result.units[row.facts.workflow];
   const total=(previous??0)+row.facts.units;
   result.units[row.facts.workflow]=previous===null||!Number.isSafeInteger(total)?null:total;
  }
  result.duplicates+=row.claims.reduce((n,c)=>n+Math.max(0,c.files.length-1),0);
 }
 for(const entry of entries.values())if(entry.admission==='locked')result.locked++;
 return result;
}

export function createMasterManager({exchange,canUse}){
 let state=null,epoch=0,busy=false,catalogCache=null;
 const lock=()=>{epoch++;state=null;catalogCache=null;exchange.lock();};
 const get=()=>{
  if(canUse()!==true){lock();fail('locked');}
  if(!state)fail('no-master');
  return state;
 };
 function catalogue(){
  const s=get();
  return catalogCache??=reconcileMaster(s.entries.values(),s.selections,s.decisions,s.damage)
   .sort((a,b)=>order(b.facts.completedAt,a.facts.completedAt)||order(a.work,b.work));
 }
 function establish(){
  catalogCache=null;
  for(const row of catalogue())if(row.selected&&!state.selections.has(row.work)){
   state.selections.set(row.work,{claim:row.selected,reason:'unique-root'});
  }
 }
 function summary(){
  const s=get();
  return structuredClone({scope:s.scope,mode:s.mode,indexRebuilt:s.indexRebuilt,generation:s.generation,
   ...totals(s.entries,catalogue(),s.damage)});
 }
 function search({cursor=0,limit=25,query,workflow,from,to}={}){
  get();
  if(!Number.isSafeInteger(cursor)||cursor<0||!Number.isSafeInteger(limit)||limit<1||
   limit>maxMasterPage||(workflow&&!workflows.includes(workflow))||
   [from,to].some(d=>d&&!/^\d{4}-\d\d-\d\d$/.test(d)))fail('invalid-search');
  const matches=catalogue().filter(row=>row.claims.some(c=>referenceMatches(c.facts,{query,workflow,from,to})));
  return {total:matches.length,next:cursor+limit<matches.length?cursor+limit:null,
   rows:structuredClone(matches.slice(cursor,cursor+limit).map(({claims,claimable,...row})=>({
    ...row,history:claims.length,representations:claims.reduce((n,c)=>n+c.files.length,0),
   })))};
 }
 function detail(work){
  const row=catalogue().find(r=>r.work===work);
  if(!row)fail('not-found');
  return structuredClone({...row,representations:row.claims.flatMap(c=>c.files.map(hash=>({hash,mode:state.entries.get(hash)?.mode}))),
   decisions:state.history.filter(item=>item.key===work||
   item.type==='overlap'&&item.key.split(':').includes(work))});
 }
 async function exclusive(signal,fn){
  if(canUse()!==true){lock();fail('locked');}
  if(busy)fail('busy');
  busy=true;
  const token=epoch;
  const authorize=()=>canUse()===true&&token===epoch&&!signal?.aborted;
  try{await guard(authorize,signal);return await fn(authorize);}
  finally{busy=false;if(canUse()!==true)lock();}
 }
 function newArchive({scope,mode='plain'}){
  if(canUse()!==true||busy)fail('locked');
  checkedMasterScope(scope);
  if(!modes.has(mode))fail('invalid-master');
  state=blank(scope,mode);catalogCache=null;epoch++;
  return summary();
 }
 async function reopen({file,key,signal}){
  return exclusive(signal,async authorize=>{
   const previous=await readMasterContainer({file,key,exchange,authorize,signal});
   const s=blank(previous.manifest.scope,previous.manifest.mode);
   for(const field of ['entries','selections','decisions','damage','history','indexRebuilt'])s[field]=previous[field];
   s.bytes=previous.bytes;
   s.prior=previous;s.generation=previous.generation;s.prepared=true;
   if(s.indexRebuilt)await checkOriginals(s,{exchange,member:hash=>bytesFor(s,hash,{authorize,signal}),authorize,signal});
   await guard(authorize,signal);
   state=s;catalogCache=null;
   return summary();
  });
 }
 function duplicateStatus(e,seen){
  if(!e.facts)return 'locked';
  return seen?'duplicate':'admitted';
 }
 async function bytesFor(s,hash,options){
  if(!s.entries.has(hash)||s.damage.has(hash))fail('damaged-member');
  return s.files.get(hash)??s.prior?.member(hash,options);
 }
 async function save({key,signal}={}){
  return exclusive(signal,async authorize=>{
   const s=get();
   if(!s.entries.size)fail('no-files');
   const needsPrevious=s.prepared;
   const previous=needsPrevious?await s.prior.subject():null;
   const generation=s.prepared?s.generation+1:s.generation;
   const prepared={...s,generation,previous,member:hash=>bytesFor(s,hash,{authorize,signal})};
   const result=await saveMasterContainer(prepared,{scope:s.scope,mode:s.mode,authorize,signal,exchange});
   // No caller source file is ever replaced. Protected output is read back
   // through its actual key boundary before the app requests a new download.
   const read=await readMasterContainer({file:result.file,key,scope:s.scope,authorize,signal,exchange});
   if(read.indexRebuilt||read.entries.size!==s.entries.size||read.generation!==generation||
    read.damage.size!==s.damage.size)fail('damaged-master');
   await guard(authorize,signal);
   // Accept this verified successor only as a usable in-memory base. This
   // does not assert that a browser download was written to a device.
   await guard(authorize,signal);
   s.prior=read;s.prepared=true;s.generation=generation;s.files.clear();
   return {...result,generation};
  });
 }
 async function extract({hash,key,signal,view=false}){
  return exclusive(signal,async authorize=>{
   const s=get(),entry=s.entries.get(hash);
   if(!entry)fail('not-found');
   let bytes;
   try{bytes=await bytesFor(s,hash,{authorize,signal});}
   catch(error){
    if(error?.code==='damaged-member'){s.damage.add(hash);catalogCache=null;}
    throw error;
   }
   if(await hashBlob(bytes)!==hash){s.damage.add(hash);catalogCache=null;fail('damaged-member');}
   let current;
   if(entry.mode==='encrypted'||view){
    current=await exchange.open({file:bytes,key,representation:true,verified:true,signal});
    if(entry.mode==='encrypted'&&current.scope!==s.scope)fail('wrong-scope');
    if(entry.facts&&current.contentHash!==entry.facts.evidence)fail('damaged-member');
   }
   await guard(authorize,signal);
   return {file:bytes,filename:'inspection-'+hash.slice(0,12)+'.beam',mode:entry.mode,...(view?{record:current.record}:{})};
  });
 }
 async function verify({signal}={}){
  return exclusive(signal,async authorize=>{
   const s=get();
   const bad=await checkOriginals(s,{exchange,member:hash=>bytesFor(s,hash,{authorize,signal}),authorize,signal});
   catalogCache=null;
   return {...summary(),damagedHashes:bad};
  });
 }
 function lockedFiles({cursor=0,limit=maxMasterPage}={}){
  const s=get();
  if(!Number.isSafeInteger(cursor)||cursor<0||!Number.isSafeInteger(limit)||limit<1||limit>maxMasterPage)fail('invalid-search');
  const all=[...s.entries.values()].filter(e=>e.admission==='locked').map(e=>e.hash).sort();
  return {hashes:all.slice(cursor,cursor+limit),next:cursor+limit<all.length?cursor+limit:null,total:all.length};
 }
 async function importFiles({files,key,masterKey,assignPlain=false,retry=[],signal,onResult}){
  return exclusive(signal,async authorize=>{
   const s=get();
   const input=Array.from(files??[]);
   if(!Array.isArray(retry)||retry.length>maxMasterPage||input.length+retry.length>maxMasterMembers||
      !input.length&&!retry.length)fail('bounds');
   const results=[],pending=new Map(),blobs=new Map();
   const knownClaims=new Set(Array.from(s.entries.values()).filter(x=>x.facts)
    .map(x=>x.facts.work+':'+x.facts.revision+':'+x.facts.evidence));
   let budget=s.bytes,number=0;
   function mark(status,hash=null){
    const result={file:++number,status,hash};
    results.push(result);onResult?.({...result});
   }
   const priorSize=hash=>blobs.get(hash)?.size??s.files.get(hash)?.size??s.prior?.size(hash)??0;
   const capacity=(hash,bytes,already)=>{
    if((!already&&pending.size+s.entries.size>=maxMasterMembers)||budget+bytes.size-priorSize(hash)>objectBudget)fail('bounds');
   };
   const stage=(e,bytes)=>{
    budget+=bytes.size-priorSize(e.hash);
    pending.set(e.hash,e);blobs.set(e.hash,bytes);
   };
   async function child(bytes){
    await guard(authorize,signal);
    if(!(bytes instanceof Blob)||!bytes.size||bytes.size>32+maxArchiveBodyBytes){mark('bounds');return;}
    try{
     const {mode}=await readInspectionFrame(bytes);
     const hash=await hashBlob(bytes),earlier=pending.get(hash)??s.entries.get(hash);
     if(earlier?.facts&&!s.damage.has(hash)){mark(duplicateStatus(earlier,true),hash);return;}
     if(earlier&&!s.damage.has(hash)&&mode==='encrypted'&&(s.mode==='plain'||!key)){mark('locked',hash);return;}
     capacity(hash,bytes,earlier);
     if(mode==='plain'&&!assignPlain)fail('plain-assignment-required');
     if(mode==='encrypted'&&(s.mode==='plain'||!key)){
      stage({hash,mode,admission:'locked',facts:null,packageId:null,source:null},bytes);
      mark('locked',hash);return;
     }
     let verified;
     try{verified=await exchange.open({file:bytes,key,representation:true,verified:true,signal});}
     catch(error){
      await guard(authorize,signal);
      if(mode==='encrypted'&&incomplete.has(publicError(error))){
       stage({hash,mode,admission:'locked',facts:null,packageId:null,source:null},bytes);
       mark(publicError(error),hash);return;
      }
      throw error;
     }
     if(verified.representation.fileHash!==hash||verified.representation.mode!==mode)fail('invalid');
     if(mode==='encrypted'&&verified.scope!==s.scope)fail('wrong-scope');
     const {packageId,source=null}=verified.representation,facts=await archiveWorkFacts(verified);
     // Do not persist a protected representation's metadata in Off, including
     // an encrypted source crumb on a deliberately plain conversion.
     const entry={hash,mode,facts,packageId,source:s.mode==='plain'?null:source,
      admission:mode==='plain'?'operator-assigned':'authenticated-scope'};
     await guard(authorize,signal);
     stage(entry,bytes);
     const k=facts.work+':'+facts.revision+':'+facts.evidence;
     mark(knownClaims.has(k)?'duplicate':'admitted',hash);
     knownClaims.add(k);
    }catch(error){await guard(authorize,signal);mark(publicError(error));}
   }
   for(const hash of retry){
    if(s.mode!=='encrypted'||s.entries.get(hash)?.admission!=='locked')fail('wrong-scope');
    try{await child(await bytesFor(s,hash,{authorize,signal}));}
    catch(error){await guard(authorize,signal);mark(publicError(error));}
   }
   for(const file of input){
    await guard(authorize,signal);
    if(number>=maxMasterMembers)break;
    if(!(file instanceof Blob)||file.size>maxMasterFileBytes){mark('bounds');continue;}
    try{await readMasterFrame(file);}
    catch(error){
     if(error?.code==='not-master'){await child(file);continue;}
     mark(publicError(error));continue;
    }
    try{
     const master=await readMasterContainer({file,key:masterKey,scope:s.scope,authorize,signal,exchange});
     for(const hash of master.entries.keys()){
      if(number>=maxMasterMembers)break;
      try{await child(await master.member(hash,{authorize,signal}));}
      catch(error){await guard(authorize,signal);mark(publicError(error));}
     }
    }catch(error){await guard(authorize,signal);mark(publicError(error));}
   }
   await guard(authorize,signal);
   for(const [hash,value] of pending){
    s.entries.set(hash,value);s.files.set(hash,blobs.get(hash));s.damage.delete(hash);
   }
   s.bytes=budget;establish();
   const batch={submitted:results.length,duplicates:0,pending:0,rejected:0};
   for(const {status} of results){
    if(status==='duplicate')batch.duplicates++;
    else if(incomplete.has(status)&&status!=='wrong-scope')batch.pending++;
    else if(status!=='admitted')batch.rejected++;
   }
   return {results,batch,truncated:number>=maxMasterMembers,summary:summary()};
  });
 }
 function select({work,claim,reason}){
  if(busy)fail('busy');
  const s=get(),value=verifyDecision({work,claim,reason},catalogue());
  if(s.history.length>=maxMasterMembers)fail('bounds');
  s.history.push({type:'selection',key:work,value});
  s.selections.set(work,value);catalogCache=null;
  return summary();
 }
 function resolve({pair,choice,keep,reason}){
  if(busy)fail('busy');
  const s=get(),[a,b]=String(pair).split(':');
  const rows=catalogue(),left=rows.find(r=>r.work===a),right=rows.find(r=>r.work===b);
  if(!left?.chosen||!right?.chosen||!left.relations.some(r=>r.pair===pair)||
    !overlapChoices.has(choice)||!safeText(reason,400)||!reason.trim())fail('unresolved-overlap');
  const kind=overlapKind(left.facts,right.facts);
  if(!kind||kind==='whole-and-carton'&&['separate-round','split'].includes(choice)||
      choice==='split'&&!hasDistinctSplit(left.facts,right.facts))fail('unresolved-overlap');
  const picks=['duplicate','scope-winner'].includes(choice);
  if(picks&&!([a,b].includes(keep)))fail('unresolved-overlap');
  if(s.history.length>=maxMasterMembers)fail('bounds');
  const value={a:left.chosen,b:right.chosen,choice,keep:picks?keep:null,reason:reason.trim()};
  s.history.push({type:'overlap',key:pair,value});s.decisions.set(pair,value);
  establish();
  return summary();
 }

 return Object.freeze({newArchive,reopen,summary,search,detail,lockedFiles,importFiles,select,resolve,save,extract,verify,lock});
}
