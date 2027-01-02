import {protectedArchives} from '../inspection-archive/frame.js';
import {hasDistinctSplit,reconcileMaster,verifyDecision} from './reconcile.js';
import {checkMasterCapacity,checkOriginals,compareOriginalFacts,readMasterContainer,saveMasterContainer} from './container.js';
import {checkedMasterScope,fail,guard,hashBlob,maxMasterMembers,maxMasterPage,modes,safeText,workflows} from './master-frame.js';
import {overlapChoices} from './journal.js';
import {stageInspectionBatch} from './admission.js';
const order=(a,b)=>a<b?-1:a>b?1:0;
function blank(scope,mode){
 return {scope,mode,entries:new Map(),files:new Map(),selections:new Map(),decisions:new Map(),
  damage:new Set(),unverified:new Set(),history:[],prior:null,generation:1,previous:null,indexRebuilt:false,prepared:false,bytes:0};
}
function referenceMatches(facts,{query='',workflow,from,to}){
 if(workflow&&facts.workflow!==workflow)return false;
 if((from&&facts.completedAt.slice(0,10)<from)||(to&&facts.completedAt.slice(0,10)>to))return false;
 const needle=String(query).trim().slice(0,200).toLowerCase();
 return !needle||Object.values(facts.refs).some(value=>value?.toLowerCase().includes(needle));
}
function reportState(row,unverified){
 if(row.status!=='accepted')return row.status;
 return row.chosenLineage.some(key=>!row.claims.find(c=>c.key===key)?.intact.some(hash=>!unverified.has(hash)))?
  'provisional':'accepted';
}
function totals(entries,catalog,damage,unverified){
 const result={files:entries.size,accepted:0,provisional:0,duplicates:0,pending:0,locked:0,damaged:damage.size,units:{}};

 for(const row of catalog){
  const status=reportState(row,unverified);
  result.pending+=Number(status==='held'||row.reasons.length>0);
  result.provisional+=Number(status==='provisional');
  if(status==='accepted'){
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

export function createMasterManager({exchange,canUse,requirePublishable=false}){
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
 function recordSelections(target,rows){
  for(const row of rows)if(row.selected&&!target.selections.has(row.work)){
   target.selections.set(row.work,{claim:row.selected,reason:'unique-root',lineage:row.chosenLineage});
  }
 }
 function establish(){
  catalogCache=null;
  recordSelections(state,catalogue());
 }
 function checkCapacity(next,size){
  if(!requirePublishable)return;
  const generation=next.prepared?next.generation+1:next.generation;
  // The actual predecessor digest and this placeholder have identical
  // serialized widths. No original bodies are copied to measure the ZIP.
  const previous=next.prepared?'0'.repeat(64):null;
  checkMasterCapacity({...next,generation,previous},{exchange,size});
 }
 function summary(){
  const s=get();
  return structuredClone({scope:s.scope,mode:s.mode,indexRebuilt:s.indexRebuilt,generation:s.generation,
   ...totals(s.entries,catalogue(),s.damage,s.unverified)});
 }
 function search({cursor=0,limit=25,query,workflow,from,to}={}){
  const s=get();
  if(!Number.isSafeInteger(cursor)||cursor<0||!Number.isSafeInteger(limit)||limit<1||
   limit>maxMasterPage||(workflow&&!workflows.includes(workflow))||
   [from,to].some(d=>d&&!/^\d{4}-\d\d-\d\d$/.test(d)))fail('invalid-search');
  const matches=catalogue().filter(row=>row.claims.some(c=>referenceMatches(c.facts,{query,workflow,from,to})));
  return {total:matches.length,next:cursor+limit<matches.length?cursor+limit:null,
   rows:structuredClone(matches.slice(cursor,cursor+limit).map(({claims,claimable,chosenLineage,...row})=>({
    ...row,status:reportState({...row,claims,chosenLineage},s.unverified),history:claims.length,representations:claims.reduce((n,c)=>n+c.files.length,0),
   })))};
 }
 function detail(work){
  const row=catalogue().find(r=>r.work===work);
  if(!row)fail('not-found');
  return structuredClone({...row,status:reportState(row,state.unverified),representations:row.claims.flatMap(c=>c.files.map(hash=>({hash,mode:state.entries.get(hash)?.mode}))),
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
  if(!protectedArchives&&mode!=='plain')fail('locked');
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
   s.unverified=new Set([...s.entries.keys()].filter(hash=>!s.damage.has(hash)));
   s.prior=previous;s.generation=previous.generation;s.prepared=true;
   if(s.indexRebuilt)await checkOriginals(s,{exchange,member:hash=>bytesFor(s,hash,{authorize,signal}),authorize,signal});
   await guard(authorize,signal);
   state=s;catalogCache=null;
   return summary();
  });
 }
 async function bytesFor(s,hash,options){
  if(!s.entries.has(hash)||s.damage.has(hash))fail('damaged-member');
  return s.files.get(hash)??s.prior?.member(hash,options);
 }
 async function save({key,signal,snapshotOnly=false}={}){
  return exclusive(signal,async authorize=>{
   const s=get();
   if(!s.entries.size)fail('no-files');
   if(!protectedArchives&&[...s.entries.values()].some(entry=>entry.mode!=='plain'))fail('locked');
   if(s.unverified.size){
    const known=s.damage.size;
    await checkOriginals(s,{exchange,member:hash=>bytesFor(s,hash,{authorize,signal}),authorize,signal});
    catalogCache=null;
    if(s.damage.size>known)fail('damaged-member');
   }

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
   if(!snapshotOnly){s.prior=read;s.prepared=true;s.generation=generation;s.files.clear();}
   return {...result,generation};
  });
 }
 async function extract({hash,key,signal,view=false}){
  return exclusive(signal,async authorize=>{
   const s=get(),entry=s.entries.get(hash);
   if(!entry)fail('not-found');
   if(!protectedArchives&&entry.mode!=='plain')fail('locked');
   let bytes;
   try{bytes=await bytesFor(s,hash,{authorize,signal});}
   catch(error){
    if(error?.code==='damaged-member'){s.damage.add(hash);catalogCache=null;}
    throw error;
   }
   if(await hashBlob(bytes)!==hash){s.damage.add(hash);catalogCache=null;fail('damaged-member');}
   let current;
   if(entry.mode==='encrypted'||view||s.unverified.has(hash)){
    try{
     current=await exchange.open({file:bytes,key,representation:true,verified:true,signal});
     if(entry.mode==='encrypted'&&current.scope!==s.scope)fail('wrong-scope');
     if(entry.facts)await compareOriginalFacts(current,entry);
    }catch(error){
     if(error?.code==='damaged-member'||entry.mode==='plain'&&!['busy','locked'].includes(error?.code)){
      await guard(authorize,signal);s.damage.add(hash);s.unverified.delete(hash);catalogCache=null;fail('damaged-member');
     }
     throw error;
    }
   }
   await guard(authorize,signal);
   s.unverified.delete(hash);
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
   const update=await stageInspectionBatch({s,session:{exchange,authorize,signal},files,key,masterKey,assignPlain,retry,onResult,
    member:hash=>bytesFor(s,hash,{authorize,signal})});
   await guard(authorize,signal);
   if(requirePublishable&&update.pending.size){
    const trial={...s,entries:new Map([...s.entries,...update.pending]),damage:new Set(s.damage),selections:new Map(s.selections)};
    for(const hash of update.pending.keys())trial.damage.delete(hash);
    recordSelections(trial,reconcileMaster(trial.entries.values(),trial.selections,trial.decisions,trial.damage));
    checkCapacity(trial,hash=>update.blobs.get(hash)?.size??s.files.get(hash)?.size??s.prior?.size(hash));
   }
   for(const [hash,value] of update.pending){
    s.entries.set(hash,value);s.files.set(hash,update.blobs.get(hash));s.damage.delete(hash);s.unverified.delete(hash);
   }
   s.bytes=update.budget;establish();
   return {results:update.results,batch:update.batch,summary:summary()};
  });
 }
 function select({work,claim,reason}){
  if(busy)fail('busy');
  const s=get(),value=verifyDecision({work,claim,reason},catalogue());
  if(s.history.length>=maxMasterMembers)fail('bounds');
  const history=[...s.history,{type:'selection',key:work,value}];
  const selections=new Map(s.selections).set(work,value);
  checkCapacity({...s,history,selections},hash=>s.files.get(hash)?.size??s.prior?.size(hash));
  s.history=history;s.selections=selections;catalogCache=null;
  return summary();
 }
 function overlapReview(pair){
  if(typeof pair!=='string')fail('unresolved-overlap');
  const [a,b]=pair.split(':'),rows=catalogue();
  const left=rows.find(row=>row.work===a),right=rows.find(row=>row.work===b);
  const relation=left?.relations.find(value=>value.pair===pair&&!value.resolution);
  if(!left?.chosen||!right?.chosen||!relation)fail('unresolved-overlap');
  const choices=['scope-winner','duplicate'];
  if(relation.kind!=='whole-and-carton')choices.push('separate-round');
  if(hasDistinctSplit(left.facts,right.facts))choices.push('split');
  return structuredClone({choices,kind:relation.kind,sides:[left,right].map(({work,chosen,facts})=>({work,chosen,facts}))});
 }
 function resolve({pair,choice,keep,reason,expected}){
  if(busy)fail('busy');
  const s=get(),{choices,sides:[left,right]}=overlapReview(pair);
  if(!choices.includes(choice)||!overlapChoices.has(choice)||!safeText(reason,400)||!reason.trim()||
     expected&&(expected[0]!==left.chosen||expected[1]!==right.chosen))fail('unresolved-overlap');
  const picks=['duplicate','scope-winner'].includes(choice);
  if(picks&&![left.work,right.work].includes(keep))fail('unresolved-overlap');
  if(s.history.length>=maxMasterMembers)fail('bounds');
  const value={a:left.chosen,b:right.chosen,choice,keep:picks?keep:null,reason:reason.trim()};
  const history=[...s.history,{type:'overlap',key:pair,value}];
  const decisions=new Map(s.decisions).set(pair,value);
  checkCapacity({...s,history,decisions},hash=>s.files.get(hash)?.size??s.prior?.size(hash));
  s.history=history;s.decisions=decisions;
  establish();
  return summary();
 }

 return Object.freeze({newArchive,reopen,summary,search,detail,lockedFiles,importFiles,select,overlapReview,resolve,save,extract,verify,lock});
}
