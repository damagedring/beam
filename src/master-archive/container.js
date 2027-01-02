import {protectedArchives,readInspectionFrame} from '../inspection-archive/frame.js';
import {masterFormat,readMasterFrame,wrapMasterFrame,checkedMasterScope,fail,digestPattern,guard,hashBlob,hashBytes,maxMasterMetadata,shape} from './master-frame.js';
import {keyForMember,metadataBlob,readJournal,readMetadata,snapshotJournal} from './journal.js';
import {archiveCanonicalBytes} from '../inspection-archive/canonical-json.js';
import {archiveWorkFacts,reconcileMaster} from './reconcile.js';
import {writeStoredZip,readStoredZip,storedZipSize} from './zip-stored.js';
const digest=value=>typeof value==='string'&&digestPattern.test(value);
const positive=n=>Number.isSafeInteger(n)&&n>=1&&n<=0x7fffffff;
const catalogFor=state=>reconcileMaster(state.entries.values(),state.selections,state.decisions,state.damage)
 .map(({claims,claimable,chosenLineage,...row})=>({
  ...row,history:claims.length,representations:claims.reduce((n,c)=>n+c.files.length,0),
 }));


function validateManifest(m,mode){
 if(!shape(m,'catalogHash,cryptoGeneration,journalHash,kind,mode,scope,version')||
  m.kind!==masterFormat.kind||m.version!==masterFormat.version||m.mode!==mode||
  !digest(m.catalogHash)||!digest(m.journalHash)||
  (mode==='encrypted'?!positive(m.cryptoGeneration):m.cryptoGeneration!==null))fail('invalid-master');
 checkedMasterScope(m.scope);
}
async function checkedMeta(zip,name,expected){
 if((zip.size(name)??0)>maxMasterMetadata)fail('bounds');
 const blob=await zip.member(name);
 if(expected&&await hashBlob(blob)!==expected)fail('damaged-metadata');
 return readMetadata(blob);
}

export async function readMasterContainer({file,key,exchange,scope,authorize,signal,observe}){
 const frame=await readMasterFrame(file);
 await guard(authorize,signal);
 if(!protectedArchives&&frame.mode!=='plain')fail('locked');
 const opened=frame.mode==='encrypted'?await exchange.openMaster({body:frame.body,key,authorize,signal}):frame;
 const zip=await readStoredZip(opened.body,{signal,observe});
 const manifest=await checkedMeta(zip,'master.json');
 validateManifest(manifest,frame.mode);
 if(scope!==undefined&&manifest.scope!==scope)fail('wrong-scope');
 if(frame.mode==='encrypted'&&(opened.scope!==manifest.scope||opened.generation!==manifest.cryptoGeneration))fail('locked');
 const state=readJournal(await checkedMeta(zip,'journal.json',manifest.journalHash),frame.mode);
 const inventory=new Set(['master.json','journal.json','catalog.json',...Array.from(state.entries.keys(),keyForMember)]);
 if(zip.names().some(name=>!inventory.has(name)))fail('invalid-directory');
 for(const hash of state.entries.keys()){
  if(zip.size(keyForMember(hash))===undefined&&!state.damage.has(hash))state.damage.add(hash);
 }
 const nextCatalog=catalogFor(state);
 let indexRebuilt=false;
 try{
  await checkedMeta(zip,'catalog.json',manifest.catalogHash);
  indexRebuilt=await hashBlob(metadataBlob(nextCatalog))!==manifest.catalogHash;
 }catch(error){
  signal?.throwIfAborted();
  indexRebuilt=true;
 }
 await guard(authorize,signal);
 return {
  ...state,manifest,indexRebuilt,subject:()=>hashBlob(file),
  bytes:zip.names().filter(name=>name.startsWith('objects/')).reduce((n,name)=>n+zip.size(name),0),
  size:hash=>zip.size(keyForMember(hash))??0,
  async member(hash,{check=true,signal:nextSignal,authorize:current=authorize}={}){
   if(!state.entries.has(hash)||state.damage.has(hash))fail('damaged-member');
   await guard(current,nextSignal);
   const blob=await zip.member(keyForMember(hash),{check,signal:nextSignal});
   if(check&&await hashBlob(blob)!==hash)fail('damaged-member');
   await guard(current,nextSignal);
   return blob;
  },
 };
}

function packMetadata(state,mode){
 const catalog=metadataBlob(catalogFor(state));
 const snapshot=snapshotJournal(state);
 readJournal(snapshot,mode);
 return {catalog,journal:metadataBlob(snapshot)};
}
function cryptoGeneration(exchange,scope,mode){
 if(mode==='plain')return null;
 const audience=exchange.audience();
 if(audience?.scope!==scope||!positive(audience.generation))fail('locked');
 return audience.generation;
}
function manifestFor(state,generation,catalogHash,journalHash){
 return {...masterFormat,scope:state.scope,mode:state.mode,cryptoGeneration:generation,catalogHash,journalHash};
}
const zeroHash='0'.repeat(64);

export function checkMasterCapacity(state,{exchange,size}){
 const generation=cryptoGeneration(exchange,state.scope,state.mode);
 const {catalog,journal}=packMetadata(state,state.mode);
 const manifest=metadataBlob(manifestFor(state,generation,zeroHash,zeroHash));
 const files=new Map([['master.json',manifest.size],['journal.json',journal.size],['catalog.json',catalog.size]]);
 for(const hash of state.entries.keys())if(!state.damage.has(hash))files.set(keyForMember(hash),size(hash));
 return storedZipSize(files);
}

async function createZip(state,{scope,mode,signal,authorize,exchange}){
 await guard(authorize,signal);
 const generation=cryptoGeneration(exchange,scope,mode);
 const {catalog,journal}=packMetadata(state,mode);
 const manifest=manifestFor(state,generation,await hashBlob(catalog),await hashBlob(journal));
 const files=new Map([['master.json',metadataBlob(manifest)],['journal.json',journal],['catalog.json',catalog]]);
 for(const [hash,entry] of state.entries){
  await guard(authorize,signal);
  if(state.damage.has(hash))continue;
  const bytes=await state.member(hash);
  if(await hashBlob(bytes)!==entry.hash)fail('damaged-member');
  if(!protectedArchives&&(await readInspectionFrame(bytes)).mode!=='plain')fail('locked');
  files.set(keyForMember(hash),bytes);
 }
 const zip=await writeStoredZip(files,{signal});
 const proof=await readStoredZip(zip,{signal});
 await checkedMeta(proof,'journal.json',manifest.journalHash);
 await checkedMeta(proof,'catalog.json',manifest.catalogHash);
 for(const [name,blob] of files){
  await guard(authorize,signal);
  const copy=await proof.member(name);
  if(name.startsWith('objects/')&&(copy.size!==blob.size||await hashBlob(copy)!==name.slice(8,-5)))fail('damaged-member');
 }
 return {zip,generation};
}

export async function saveMasterContainer(state,options){
 const {scope,mode,authorize,signal,exchange}=options;
 if(!protectedArchives){
  if(mode!=='plain')fail('locked');
  for(const entry of state.entries.values()){
   if(entry.mode!=='plain'||entry.admission==='locked')fail('locked');
  }
 }
 checkedMasterScope(scope);
 const {zip,generation}=await createZip(state,options);
 const body=mode==='encrypted'?await exchange.sealMaster({body:zip,scope,generation,authorize,signal}):zip;
 await guard(authorize,signal);
 const file=wrapMasterFrame(body,mode);
 const output=await readMasterFrame(file);
 if(output.mode!==mode)fail('invalid-master');
 await guard(authorize,signal);
 return {file,mode,filename:'beam-master-'+crypto.randomUUID()+'.beam'};
}

// An Off master is editable, not an authorship proof. Rebuilding or asking
// to verify also compares the recorded plain summary to the actual child.
export async function compareOriginalFacts(verified,entry){
 if(verified.representation.packageId!==entry.packageId||
   await hashBytes(archiveCanonicalBytes(await archiveWorkFacts(verified)))!==await hashBytes(archiveCanonicalBytes(entry.facts)))fail('damaged-member');
}
export async function checkOriginals(state,{exchange,member,authorize,signal}){
 const bad=[],good=[];
 for(const [hash,entry] of state.entries){
  await guard(authorize,signal);
  if(state.damage.has(hash)){bad.push(hash);continue;}
  try{
   const bytes=await member(hash);
   if(!bytes||await hashBlob(bytes)!==hash)fail('damaged-member');
   if(entry.mode==='plain'){
    const verified=await exchange.open({file:bytes,verified:true,representation:true,signal});
    await compareOriginalFacts(verified,entry);
   }
   good.push(hash);
  }catch(error){
   await guard(authorize,signal);
   if(['busy','locked'].includes(error?.code))throw error;
   bad.push(hash);
  }
 }
 await guard(authorize,signal);
 for(const hash of bad){state.damage.add(hash);state.unverified?.delete(hash);}
 for(const hash of good)state.unverified?.delete(hash);
 return bad;
}
