import {protectedArchives,readInspectionFrame} from '../inspection-archive/frame.js';
import {archiveCanonicalBytes} from '../inspection-archive/canonical-json.js';
import {checkedMasterScope,digestPattern,fail,hashBlob,hashBytes,modes,safeText,shape} from './master-frame.js';
import {readMasterContainer} from './container.js';

const hex=value=>typeof value==='string'&&digestPattern.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const signature=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{86}$/.test(value);
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0));

export function validArchiveCheckpoint(record){
  if(!shape(record,'catalog,cutoff,generation,history,id,keyId,kind,master,members,mode,previous,scope,version')||
    record.kind!=='beam-archive-publication'||record.version!==1||!id(record.id)||!id(record.keyId)||
    !positive(record.generation)||![record.catalog,record.history,record.master,record.members].every(hex)||
    !modes.has(record.mode)||!Array.isArray(record.cutoff)||record.cutoff.length>100)return false;
  try{checkedMasterScope(record.scope);}catch{return false;}
  if(record.generation===1?record.previous!==null:
    !shape(record.previous,'commitment,id')||!id(record.previous.id)||!hex(record.previous.commitment))return false;
  let last='';
  for(const row of record.cutoff){
    if(!Array.isArray(row)||row.length!==2||!id(row[0])||row[0]<=last||
      !Number.isSafeInteger(row[1])||row[1]<0)return false;
    last=row[0];
  }
  return true;
}

export const archiveCheckpointCommitment = checkpoint => hashBytes(archiveCanonicalBytes(checkpoint));

export async function signArchiveCheckpoint(record,key){
  if(!validArchiveCheckpoint(record)||key?.type!=='private'||key.algorithm.name!=='Ed25519')fail('publication-key');
  const bytes=new Uint8Array(await crypto.subtle.sign('Ed25519',key,archiveCanonicalBytes(record)));
  return {record,signature:encode(bytes)};
}

export async function verifyArchiveCheckpoint(checkpoint, trustedKey){
  if(!shape(checkpoint,'record,signature')||!validArchiveCheckpoint(checkpoint.record)||!signature(checkpoint.signature))fail('publication-signature');
  const {record}=checkpoint;
  const key=await trustedKey({keyId:record.keyId,scope:record.scope});
  const bytes=decode(checkpoint.signature);
  if(key?.type!=='public'||key.algorithm.name!=='Ed25519'||encode(bytes)!==checkpoint.signature||
    !await crypto.subtle.verify('Ed25519',key,bytes,archiveCanonicalBytes(record))){
    fail('publication-signature');
  }
  return archiveCheckpointCommitment(checkpoint);
}

export const publicationHead=(record,commitment)=>({id:record.id,commitment,generation:record.generation});
export const validArchiveCheckpointReference=value=>shape(value,'commitment,generation,id')&&id(value.id)&&
  hex(value.commitment)&&positive(value.generation);

export async function inspectPublishedArchive({file,scope,key,exchange,authorize,signal}){
  const result=await readMasterContainer({file,scope,key,exchange,authorize,signal});
  if(result.indexRebuilt||result.damage.size)fail('publication-body');
  for(const [hash,entry] of result.entries){
    const original=await result.member(hash,{authorize,signal});
    if(!protectedArchives&&(entry.mode!=='plain'||(await readInspectionFrame(original)).mode!=='plain'))fail('locked');
  }
  return {scope:result.manifest.scope,mode:result.manifest.mode,generation:result.generation,
    catalog:result.manifest.catalogHash,history:result.manifest.journalHash,entries:new Set(result.entries.keys())};
}

export async function boundArchiveCheckpoint({file,record,receiptRows,inspect}){
  if(await hashBlob(file)!==record.master)fail('publication-body');
  const {scope,mode,generation,catalog,history,entries}=await inspect(file);
  if(scope!==record.scope||mode!==record.mode||generation!==record.generation||
    catalog!==record.catalog||history!==record.history||await hashBytes(archiveCanonicalBytes([...entries].sort()))!==record.members){
    fail('publication-membership');
  }
  for(const row of receiptRows){
    const cutoff=record.cutoff.find(([inbox])=>inbox===row.binding.inbox)?.[1]??0;
    if(row.sequence<=cutoff&&!entries.has(row.digest))fail('publication-omitted-receipt');
  }
  return entries;
}
