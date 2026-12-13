import { checkHybridEnvelope, createHybridAgeSuite } from './age-suite.js';
import { archiveRecipientFingerprint, createArchiveAudienceAuthority } from './audience.js';
import { archiveCanonicalBytes, readArchiveCanonical } from './canonical-json.js';
import { readInspectionFrame } from './frame.js';
import { validatePortableBlind } from './blind-returns.js';
import { validatePortableReturns } from './returns.js';
import { validatePortableInventory } from './inventory.js';
import { validatePortableOutbound } from './outbound.js';
import { createArchivePasskeyVault } from './passkey-vault.js';
import { createInspectionFileCodec } from './protected-file.js';
import { validatePortableIntake } from '../features/returns/intake-portable.js';

const shortSessionMs=8*60*60*1000;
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
  let vault=null,authority=null,audience=null,epoch=0,inFlight=false;
  // This is a strictly local session authority, not a live revocation registry.
  const issued=new Map();
  const checkLocal=()=>{
    if(canUse()!==true){
      clearAudience();fail();
    }
  };
  const getVault=()=>vault??=createArchivePasskeyVault({origin,credentials,now});
  function lock(){ ++epoch;vault?.lock(); }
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

  async function save({prepare,stillSelected,signal}){
    return perform(signal,async approve=>{
      if(!authority||!audience||audience.validUntil<=now())fail();
      const selected=await prepare({signal});
      if(selected?.status!=='ready')fail(selected?.status??'invalid');
      const lease=authority.exportLease(async()=>approve()&&stillSelected()===true&&await selected.isCurrent());
      const file=createInspectionFileCodec({suite:createHybridAgeSuite({readAudience:lease.readAudience}),validateProjection});
      return file.seal(selected.record,{scope:audience.scope,generation:audience.generation,authorize:lease.authorize,signal});
    });
  }

  async function open({file,key,signal}){
    return perform(signal,async approve=>{
      // Do not prompt for a key at all for a foreign, oversized or unsupported
      // inspection, or accept any trust metadata from the inspection itself.
      const frame=await readInspectionFrame(file);
      await checkHybridEnvelope(frame.ciphertext,signal);
      if(!(key instanceof Blob)||!key.size||key.size>16*1024)fail('invalid-key');
      const prepared=readArchiveCanonical(new Uint8Array(await key.arrayBuffer()));
      if(!validScope(prepared?.scope)||!validGeneration(prepared.generation)||!['reader','recovery'].includes(prepared.role))fail('invalid-key');
      const keyVault=getVault();
      try{
        const session=await keyVault.unlock(prepared,{scope:prepared.scope,generation:prepared.generation,role:prepared.role,
          recipient:prepared.recipient,authorize:approve,signal});
        const codec=createInspectionFileCodec({suite:createHybridAgeSuite(session),validateProjection});
        const {record}=await codec.open(file,{scope:prepared.scope,generation:prepared.generation,authorize:approve,signal});
        if(!approve())fail();
        return {record,role:prepared.role};
      }finally{keyVault.lock();}
    });
  }

  return Object.freeze({
    newScope,provision,enroll,save,open,lock,clearAudience,
    audience:()=>canUse()===true&&audience?.validUntil>now()?{...audience}:null,
  });
}
