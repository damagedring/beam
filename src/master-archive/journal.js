import {archiveCanonicalBytes,readArchiveCanonical} from '../inspection-archive/canonical-json.js';
import {validFacts,claimKey,overlapPair} from './reconcile.js';
import {digestPattern,fail,maxMasterMembers,maxMasterMetadata,modes,safeText,shape} from './master-frame.js';

const digest=value=>typeof value==='string'&&digestPattern.test(value);
const packageId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)&&/[1-9a-f]/.test(value);
const claim=value=>typeof value==='string'&&/^[a-f0-9]{64}:[a-f0-9]{64}$/.test(value);
const pair=claim;
export const keyForMember=hash=>'objects/'+hash+'.beam';
const ordered=map=>Array.from(map.entries()).sort(([a],[b])=>a<b?-1:a>b?1:0);
const validSource=(value,mode)=>value===null||shape(value,'fileHash,mode,packageId')&&
 modes.has(value.mode)&&value.mode!==mode&&packageId(value.packageId)&&digest(value.fileHash);
function checkEntry(e,mode){
 if(!shape(e,'admission,facts,hash,mode,packageId,source')||!digest(e.hash)||!modes.has(e.mode))return false;
 if(e.admission==='locked')return e.mode==='encrypted'&&e.facts===null&&e.packageId===null&&e.source===null;
 if(mode==='plain'&&e.mode==='encrypted')return false;
 return e.admission===(e.mode==='plain'?'operator-assigned':'authenticated-scope')&&
  validFacts(e.facts)&&packageId(e.packageId)&&validSource(e.source,e.mode)&&e.source?.packageId!==e.packageId;
}
const review=value=>shape(value,'claim,lineage,reason')&&claim(value.claim)&&safeText(value.reason,400)&&
 Array.isArray(value.lineage)&&value.lineage.length<=maxMasterMembers&&value.lineage[0]===value.claim&&
 value.lineage.every(claim)&&new Set(value.lineage).size===value.lineage.length;

export const overlapChoices=new Set(['separate-round','split','duplicate','scope-winner']);
export function validOverlap(value,key){
 if(!pair(key)||!shape(value,'a,b,choice,keep,reason')||!claim(value.a)||!claim(value.b)||
  !overlapChoices.has(value.choice)||!safeText(value.reason,400))return false;
 const [a,b]=key.split(':');
 if(a>=b)return false;
 return ['duplicate','scope-winner'].includes(value.choice)?[a,b].includes(value.keep):value.keep===null;
}
function keyed(values,check){
 if(!Array.isArray(values)||values.length>maxMasterMembers)fail('invalid-journal');
 const result=new Map();
 for(const item of values){
  if(!Array.isArray(item)||item.length!==2||!check(item[1],item[0])||result.has(item[0]))fail('invalid-journal');
  result.set(...item);
 }
 return result;
}
export function snapshotJournal({entries,selections,decisions,generation,previous,damage,history}){
 return {
  entries:ordered(entries).map(([,value])=>value),
  selections:ordered(selections),decisions:ordered(decisions),
  generation,previous,damage:[...damage].sort(),history,
 };
}
export function readJournal(data,mode){
 if(!shape(data,'damage,decisions,entries,generation,history,previous,selections')||!Array.isArray(data.entries)||
  data.entries.length>maxMasterMembers||!Number.isSafeInteger(data.generation)||data.generation<1||
  (data.generation===1?data.previous!==null:!digest(data.previous))||
  !Array.isArray(data.damage)||data.damage.length>maxMasterMembers||!data.damage.every(digest)||
  new Set(data.damage).size!==data.damage.length)fail('invalid-journal');
 const entries=keyed(data.entries.map(value=>[value?.hash,value]),e=>checkEntry(e,mode));
 const available=new Map(Array.from(entries.values()).filter(e=>e.facts).map(e=>[e.facts.work+':'+claimKey(e.facts),e.facts]));
 const checkSelection=(value,key)=>digest(key)&&review(value)&&value.lineage.every((claim,i)=>{
  const facts=available.get(key+':'+claim);
  return !!facts&&(i+1===value.lineage.length?!facts.parents.length:facts.parents[0]===value.lineage[i+1].slice(0,64));
 });
 const selections=keyed(data.selections,checkSelection);
 const checkPair=(value,key)=>{
  if(!validOverlap(value,key))return false;
  const [a,b]=key.split(':');
  return overlapPair(a,b)===key&&available.has(a+':'+value.a)&&available.has(b+':'+value.b);
 };
 const decisions=keyed(data.decisions,checkPair);
 if(!Array.isArray(data.history)||data.history.length>maxMasterMembers)fail('invalid-journal');
 const latest=new Map();
 for(const item of data.history){
  if(!shape(item,'key,type,value')||!(item.type==='selection'?checkSelection(item.value,item.key):item.type==='overlap'&&checkPair(item.value,item.key)))fail('invalid-journal');
  latest.set(item.type+':'+item.key,item.value);
 }
 for(const [key,selection] of selections){
  const item=latest.get('selection:'+key);
  if(item?(item.claim!==selection.claim||item.reason!==selection.reason||item.lineage.join(',')!==selection.lineage.join(',')):
    selection.reason!=='unique-root'||selection.lineage.length!==1)fail('invalid-journal');
 }
 for(const [key,decision] of decisions){
  const item=latest.get('overlap:'+key);
  if(!item||Object.keys(decision).some(name=>decision[name]!==item[name]))fail('invalid-journal');
 }
 if([...latest.keys()].some(key=>key.startsWith('selection:')?!selections.has(key.slice(10)):!decisions.has(key.slice(8))))fail('invalid-journal');
 const damage=new Set(data.damage);
 if([...damage].some(hash=>!entries.has(hash)))fail('invalid-journal');
 return {entries,selections,decisions,generation:data.generation,previous:data.previous,damage,history:data.history};
}
export const metadataBlob=value=>{
 const bytes=archiveCanonicalBytes(value);
 if(bytes.length>maxMasterMetadata)fail('bounds');
 return new Blob([bytes]);
};
export async function readMetadata(blob){
 if(!blob.size||blob.size>maxMasterMetadata)fail('bounds');
 try{return readArchiveCanonical(new Uint8Array(await blob.arrayBuffer()));}
 catch{fail('damaged-metadata');}
}
