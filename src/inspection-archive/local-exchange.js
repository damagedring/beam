import { checkHybridEnvelope, createHybridAgeSuite } from './age-suite.js';
import { archiveRecipientFingerprint, createArchiveAudienceAuthority } from './audience.js';
import { archiveCanonicalBytes, readArchiveCanonical } from './canonical-json.js';
import { protectedArchives, readInspectionFrame } from './frame.js';
import { validatePortableBlind } from './blind-returns.js';
import { validatePortableReturns } from './returns.js';
import { validatePortableInventory } from './inventory.js';
import { validatePortableOutbound } from './outbound.js';
import { createArchivePasskeyVault } from './passkey-vault.js';
import { createInspectionFileCodec } from './protected-file.js';
import { validatePortableIntake } from '../features/returns/intake-portable.js';

import { maxMasterBytes,maxMasterCiphertext } from '../master-archive/master-frame.js';

const shortSessionMs=8*60*60*1000;
const validMode=mode=>mode==='plain'||mode==='encrypted';
const validGeneration=value=>Number.isSafeInteger(value)&&value>=1&&value<=0x7fffffff;
const validScope=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
function fail(code='locked'){
  throw Object.assign(Error('Portable inspection '+code),{code});
}

function validateProjection(record){
  return record?.workflow==='outbound'?validatePortableOutbound(record):
    record?.workflow==='inventory'?validatePortableInventory(record):
    record?.workflow==='blind-returns'?validatePortableBlind(record):
    record?.workflow==='returns'?validatePortableReturns(record):
    record?.workflow==='b2c-intake'&&validatePortableIntake(record);
}

// Explicit local-only authority, never an organization tenant or a restored
// profile. Verified public recipient approvals last for the current tab only.
export function createLocalArchiveExchange({origin,canUse,credentials,now=Date.now}){
  let vault=null,authority=null,audience=null,opened=null,epoch=0,inFlight=false;
  // This is a strictly local session authority, not a live revocation registry.
  const issued=new Map();
  const checkLocal=()=>{
    if(canUse()!==true){
      clearAudience();fail();
    }
  };
  const getVault=()=>vault??=createArchivePasskeyVault({origin,credentials,now});
  function lock(){ ++epoch;opened=null;vault?.lock(); }
  function clearAudience(){lock();authority?.lock();authority=null;audience=null;issued.clear();}

  async function perform(signal,action){
    checkLocal();
    signal?.throwIfAborted();
    if(inFlight)fail('busy');
    inFlight=true;
    const token=epoch;
    const approve=()=>canUse()===true && token===epoch && !signal?.aborted;
    try{return await action(approve);}
    finally{inFlight=false;if(canUse()!==true)clearAudience();}
  }

  function newScope(){checkLocal();return crypto.randomUUID();}

  async function provision({scope,role,generation,signal}){
    if(!protectedArchives)fail();
    return perform(signal,async authorize=>{
      if(!validScope(scope)||!validGeneration(generation)||!['reader','recovery'].includes(role))fail('invalid');
      const wrapped=await getVault().provision({scope,generation,role,authorize,signal});
      const fingerprint=await archiveRecipientFingerprint(wrapped.recipient,{scope,role,generation});
      if(!authorize())fail();
      return {scope,role,generation,fingerprint,recipient:wrapped.recipient,
        bytes:archiveCanonicalBytes(wrapped),filename:'beam-'+role+'-'+fingerprint.slice(0,12)+'.beam-key'};
    });
  }

  async function enroll({scope,reader,recovery,generation,fingerprints,signal}){
    if(!protectedArchives)fail();
    return perform(signal,async authorize=>{
      if(!validScope(scope)||!validGeneration(generation))fail('invalid');
      const previous=issued.get(scope);
      if(!previous&&issued.size>=256)fail('locked');
      if(previous&&(generation<previous.generation||
        generation===previous.generation&&(reader!==previous.reader||recovery!==previous.recovery)||
        generation>previous.generation&&(previous.keys.size>1022||[reader,recovery].some(key=>previous.keys.has(key)))))fail('locked');
      const validUntil=now()+shortSessionMs;
      const issuer=createArchiveAudienceAuthority({now,current:()=>({
        mode:canUse()===true?'local':'organization',scope,actor:'local-export-session',
        generation,validUntil,canExport:true,canRead:false,revoked:new Set(),
      })});
      await issuer.enroll({kind:'beam-archive-recipient-offer',version:1,scope,generation,validUntil,
        reader,recovery},fingerprints);
      if(!authorize())fail();
      authority?.lock();
      authority=issuer;
      const keys=previous?.keys??new Set();
      keys.add(reader);keys.add(recovery);
      issued.set(scope,{generation,reader,recovery,keys});
      audience={scope,generation,reader:fingerprints.reader,recovery:fingerprints.recovery,validUntil};
      return {...audience};
    });
  }

  // Select protection before any async work. An expired or missing On
  // approval is never routed to the explicitly chosen Off branch.
  function writer(mode,authorize){
    if(mode==='plain')return {codec:createInspectionFileCodec({validateProjection}),options:{mode,authorize}};
    if(!protectedArchives)fail();
    if(mode!=='encrypted')fail('unsupported');
    if(!authority||!audience||audience.validUntil<=now())fail();
    const lease=authority.exportLease(authorize);
    return {codec:createInspectionFileCodec({suite:createHybridAgeSuite({readAudience:lease.readAudience}),validateProjection}),
      options:{mode,scope:audience.scope,generation:audience.generation,authorize:lease.authorize}};
  }

  async function save({prepare,stillSelected,mode='encrypted',isModeCurrent=()=>true,signal}){
    return perform(signal,async approve=>{
      let selected;
      const unchanged=()=>approve()&&isModeCurrent()===true&&stillSelected()===true;
      const permitted=async()=>unchanged()&&await selected?.isCurrent()===true&&unchanged();
      const {codec,options}=writer(mode,permitted);
      selected=await prepare({signal});
      if(selected?.status!=='ready')fail(selected?.status??'invalid');
      return codec.seal(selected.record,{...options,signal});
    });
  }

  async function inspect(file){
    checkLocal();
    return (await readInspectionFrame(file)).mode;
  }

  async function withProtectedFile({key,approve,signal},read){
    if(!(key instanceof Blob)||!key.size||key.size>16*1024)fail('invalid-key');
    const prepared=readArchiveCanonical(new Uint8Array(await key.arrayBuffer()));
    if(!validScope(prepared?.scope)||!validGeneration(prepared.generation)||!['reader','recovery'].includes(prepared.role))fail('invalid-key');
    const keyVault=getVault(),{scope,generation,role,recipient}=prepared;
    try{
      const session=await keyVault.unlock(prepared,{scope,generation,role,recipient,authorize:approve,signal});
      return await read({session,scope,generation,role});
    }finally{keyVault.lock();}
  }

  async function open({file,key,representation=false,verified=false,signal}){
    return perform(signal,async approve=>{
      opened=null;
      // Read the validated file mode, regardless of the current save choice.
      // Foreign frames and structurally invalid ciphertext stop before key use.
      const frame=await readInspectionFrame(file);
      let result,role=null,scope=null,generation=null;
      if(frame.mode==='plain'){
        const codec=createInspectionFileCodec({validateProjection});
        result=await codec.open(file,{mode:'plain',authorize:approve,representation:true,signal});
      }else{
        if(!protectedArchives)fail();
        await checkHybridEnvelope(frame.body,signal);
        result=await withProtectedFile({key,approve,signal},async unlocked=>{
          ({scope,generation,role}=unlocked);
          const codec=createInspectionFileCodec({suite:createHybridAgeSuite(unlocked.session),validateProjection});
          return codec.open(file,{mode:'encrypted',scope,generation,authorize:approve,representation:true,signal});
        });
      }
      if(!approve())fail();
      // Conversion is bound to this exact verified view, not to page input
      // or a supplied proof. Freeze its parsed values without another copy.
      const freeze=value=>{
        if(value&&typeof value==='object'&&!Object.isFrozen(value)){
          for(const child of Object.values(value))freeze(child);
          Object.freeze(value);
        }
        return value;
      };
      opened=freeze(result);
      return {record:opened.record,role,...(representation?{representation:opened.representation}:{}),
        ...(verified?{contentHash:opened.contentHash,scope,generation}:{})};
    });
  }

  async function convert({mode,source,isCurrent,signal}){
    if(!protectedArchives)fail();
    return perform(signal,async approve=>{
      const read=opened;
      if(!validMode(mode)||!read||!source||source!==read.representation||mode===source.mode)fail('invalid');
      const authorized=()=>approve()&&opened===read&&isCurrent?.()===true;
      const {codec,options}=writer(mode,authorized);
      const {mode:sourceMode,packageId,fileHash}=source;
      return codec.seal(read.record,{...options,sourceRepresentation:{mode:sourceMode,packageId,fileHash},signal});
    });
  }

  async function sealMaster({body,scope,generation,authorize,signal}){
    if(!protectedArchives)fail();
    return perform(signal,async approve=>{
      if(!(body instanceof Blob)||!body.size||body.size>maxMasterBytes)fail('size');
      if(!authority||audience?.scope!==scope||audience.generation!==generation)fail();
      const current=()=>approve()&&authorize?.()===true;
      const lease=authority.exportLease(current);
      if(await lease.authorize()!==true)fail();
      const suite=createHybridAgeSuite({readAudience:lease.readAudience});
      const bytes=new Uint8Array(await body.arrayBuffer());
      let sealed;
      try{
        sealed=await suite.seal(bytes,{signal});
        if(await lease.authorize()!==true)fail();
        return new Blob([sealed]);
      }finally{bytes.fill(0);sealed?.fill(0);}
    });
  }

  async function openMaster({body,key,authorize,signal}){
    if(!protectedArchives)fail();
    return perform(signal,async approve=>{
      const current=()=>approve()&&authorize?.()===true;
      if(!current())fail();
      await checkHybridEnvelope(body,signal,maxMasterCiphertext);
      return withProtectedFile({key,approve:current,signal},async ({session,scope,generation})=>{
        const suite=createHybridAgeSuite({...session,maxBodyBytes:maxMasterCiphertext});
        const bytes=await suite.open(body,{signal});
        try{
          if(!current())fail();
          if(bytes.length>maxMasterBytes)fail('size');
          return {body:new Blob([bytes]),scope,generation};
        }finally{bytes.fill(0);}
      });
    });
  }

  return Object.freeze({
    newScope,provision,enroll,inspect,save,open,convert,lock,clearAudience,sealMaster,openMaster,
    audience:()=>canUse()===true&&audience?.validUntil>now()?{...audience}:null,
  });
}
