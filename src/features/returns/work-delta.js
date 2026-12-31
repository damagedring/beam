import {validEntryValues} from '../../domain/legacy-return-limits.js';
import { returnArchiveMatchesConfirmation } from '../../inspection-archive/returns.js';
import {validReturnBoxCollections} from './box-collection-record.js';
import {MAX_RETURN_WORK_SHEETS} from './work-session.js';

import {validWorkDetails,workDetailLimits} from './work-details.js';

export function createWorkDelta({getState, isEnglish, workFields, Engine, MappingCore, ReferenceFingerprint, awaitReferenceFingerprint, checkedWorkJSONSize}) {
 const customerScheme='customer-sha256-chunks-v1',legacyScheme='legacy-confirmation-string-chunks-v1',chunkRows=256,hashPattern=/^[a-f0-9]{64}$/,restorePlans=new WeakMap();
 const fail=(ko,en)=>Error(isEnglish()?en:ko);
 const workKeys=new Set([...Object.keys(workDetailLimits),'version','savedAt','archivedPending','archivedScans','assignment','audit','autoPaused','availabilityEnabled','confirmations','currentBatch','orderTabs','pending','receipt','receiptLocked','scans','store','storeSelection','confirmationCommitments','searchMode','workNumber','workSheets','boxCollections']),excludedKeys=new Set(['data','customerNames','sources']);
 function checkedWorkKeys(work,fullState=false){if(!work||typeof work!=='object'||Array.isArray(work)||Object.keys(work).some(k=>!workKeys.has(k)&&!(fullState&&excludedKeys.has(k))))throw fail('지원하지 않는 추가 작업 정보가 있어 기록 전용 저장·복원을 중단합니다. 전체 작업파일 기능은 유지됩니다.','Unsupported additional work fields prevent work-only backup/restore. Full work-file functionality remains available.');}
 function validTimestamp(value){if(typeof value!=='string')return false;const m=value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/);if(!m)return false;const y=+m[1],month=+m[2],day=+m[3],days=[31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31];return month>=1&&month<=12&&day>=1&&day<=days[month-1]&&+m[4]<24&&+m[5]<60&&+m[6]<60&&(!m[7]||(+m[8]<24&&+m[9]<60))&&Number.isFinite(Date.parse(value));}
 const validatedArchives=new WeakMap();
 function checkedArchive(record){
  if(record.archive===undefined)return true;
  // The capture/restore owner deep-freezes hidden archives. A parsed
  // checkpoint never skips its first evidence check.
  const cacheable=!Object.prototype.propertyIsEnumerable.call(record,'archive')&&Object.isFrozen(record.archive);
  const bound=[record.archive,record.signature,record.batch,record.receipt,record.at,record.outcome,record.originalBatch];
  if(cacheable&&validatedArchives.get(record)?.every((value,i)=>value===bound[i]))return true;
  if(!returnArchiveMatchesConfirmation(record))return false;
  if(cacheable)validatedArchives.set(record,bound);
  return true;
 }
 function checkedConfirmations(value){if(value===undefined)return [];if(!Array.isArray(value)||value.some(c=>!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['receipt','batch','at','signature','outcome','originalBatch','archive'].includes(k))||typeof c.receipt!=='string'||!c.receipt.trim()||typeof c.batch!=='string'||typeof c.signature!=='string'||(c.originalBatch!==undefined&&(typeof c.originalBatch!=='string'||!c.originalBatch||c.originalBatch===c.batch||!c.signature.startsWith('v2:sha256-chunks:')))||(c.outcome!==undefined&&!['matched','difference'].includes(c.outcome))||!validTimestamp(c.at)||!checkedArchive(c)))throw fail('확정 기록의 추가 정보 또는 형식을 확인할 수 없습니다. 기록 전용 저장을 중단합니다.','Unsupported confirmation fields or format prevent work-only backup.');return value;}


 const eventStrings=new Set(['scanOutcome','id','barcode','sku','kind','inputSource','at','batch','receipt','workStoreKey','holdForStore','holdOrigin']);
 const eventFields=new Set([...eventStrings,'entries','grade','qty','sequence','allocationConfirmed']);
 const auditFields=new Set(['id','at','timezone','offsetMinutes','action','receipt','events','note']);
 const validatedEvents=new WeakSet(),validatedAudits=new WeakSet();
 // Live observations and audit snapshots are immutable. A parsed backup is
 // not trusted by identity: every record is checked again on import.
 function checkedEvents(value){
  if(!Array.isArray(value))throw fail('입력 기록 목록 형식이 올바르지 않습니다.','Invalid entry list.');
  for(const event of value){
   if(validatedEvents.has(event))continue;
   if(!event||typeof event!=='object'||Array.isArray(event)||
    Object.entries(event).some(([k,v])=>!eventFields.has(k)||eventStrings.has(k)&&typeof v!=='string')||
    !validEntryValues(event.entries)||(event.grade!==undefined&&(typeof event.grade!=='string'||event.grade.length>40))||
    !validTimestamp(event.at)||(event.scanOutcome!==undefined&&!['accepted','excess','unknown','conflict','held'].includes(event.scanOutcome))||
    (event.qty!==undefined&&(!Number.isSafeInteger(event.qty)||event.qty<=0))||
    (event.sequence!==undefined&&(!Number.isSafeInteger(event.sequence)||event.sequence<0))||
    (event.allocationConfirmed!==undefined&&typeof event.allocationConfirmed!=='boolean')||
    (event.kind!==undefined&&!['barcode','code','sku'].includes(event.kind)))throw fail('입력 기록에 지원하지 않는 추가 정보 또는 형식이 있습니다.','Unsupported fields or values in an entry.');
   if(Object.isFrozen(event))validatedEvents.add(event);
  }
 }
 function checkedAudit(audit){
  if(audit===undefined)return;
  if(!Array.isArray(audit))throw fail('이력 목록 형식이 올바르지 않습니다.','Invalid audit list.');
  for(const entry of audit){
   if(validatedAudits.has(entry))continue;
   if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(k=>!auditFields.has(k))||
    !validTimestamp(entry.at)||!['id','action','receipt'].every(k=>typeof entry[k]==='string')||
    ['timezone','note'].some(k=>entry[k]!==undefined&&typeof entry[k]!=='string')||
    (entry.offsetMinutes!==undefined&&(!Number.isSafeInteger(entry.offsetMinutes)||Math.abs(entry.offsetMinutes)>1440)))
     throw fail('이력에 지원하지 않는 추가 정보 또는 형식이 있습니다.','Unsupported fields or values in audit history.');
   checkedEvents(entry.events);
   if(Object.isFrozen(entry)&&Object.isFrozen(entry.events)&&entry.events.every(e=>validatedEvents.has(e)))validatedAudits.add(entry);
  }
 }
 function validateWorkSheets(work){
  if(work.workNumber!==undefined&&(!Number.isSafeInteger(work.workNumber)||work.workNumber<1))throw Error('작업 시트 번호가 올바르지 않습니다.');
  if(work.workSheets===undefined)return;
  if(!Array.isArray(work.workSheets)||work.workSheets.length>=MAX_RETURN_WORK_SHEETS||typeof work.currentBatch!=='string'||!work.currentBatch)throw Error('작업 시트 목록이 올바르지 않습니다.');
  const batches=new Set([work.currentBatch]),numbers=new Set([work.workNumber||1]);
  for(const w of work.workSheets){
   if(!w||Array.isArray(w)||typeof w!=='object'||Object.keys(w).some(k=>!workFields.includes(k))||typeof w.currentBatch!=='string'||!w.currentBatch||batches.has(w.currentBatch)||!Number.isSafeInteger(w.workNumber)||w.workNumber<1||numbers.has(w.workNumber)||!Array.isArray(w.scans)||!Array.isArray(w.pending)||!Array.isArray(w.audit)||w.scans.some(e=>!e?.receipt||e.batch!==w.currentBatch)||w.pending.some(e=>!e||e.receipt||e.batch!==w.currentBatch)||(w.receiptLocked&&!w.receipt))throw Error('분리된 작업 시트의 기록이나 식별자가 올바르지 않습니다.');
   batches.add(w.currentBatch);numbers.add(w.workNumber);checkedWorkShape(w,false,false);
  }
 }
 function checkedWorkShape(work,fullState=false,validateSheets=true){
  if(validateSheets)validateWorkSheets(work);
  if(!validWorkDetails(work))throw fail('작업 이름 또는 실물 반송장번호가 올바르지 않습니다.','Invalid work name or physical return waybill.');
  checkedWorkKeys(work,fullState);if(work.searchMode!==undefined&&!['b2b','b2c'].includes(work.searchMode))throw fail('검색 방식 설정이 올바르지 않습니다.','Invalid search mode.');
  for(const key of ['scans','pending','archivedScans','archivedPending'])if(work[key]!==undefined)checkedEvents(work[key]);
  for(const key of ['savedAt'])if(work[key]!==undefined&&!validTimestamp(work[key]))throw fail('작업 시각 형식이 올바르지 않습니다.','Invalid work timestamp.');
  for(const key of ['assignment','currentBatch','receipt','store'])if(work[key]!==undefined&&typeof work[key]!=='string')throw fail('작업 문맥 형식이 올바르지 않습니다.','Invalid work context.');
  for(const key of ['autoPaused','availabilityEnabled','receiptLocked'])if(work[key]!==undefined&&typeof work[key]!=='boolean')throw fail('작업 설정 형식이 올바르지 않습니다.','Invalid work option.');
  if(work.orderTabs!==undefined&&(!Array.isArray(work.orderTabs)||work.orderTabs.some(x=>typeof x!=='string'||!x.trim())))throw fail('오더 탭 형식이 올바르지 않습니다.','Invalid order tabs.');
  if(work.storeSelection!==undefined){const st=work.storeSelection;if(!st||typeof st!=='object'||Array.isArray(st)||Object.keys(st).length!==3||!['name','company','address'].every(k=>Object.hasOwn(st,k)&&typeof st[k]==='string'))throw fail('매장 선택 정보의 추가 필드 또는 형식이 지원되지 않습니다.','Unsupported fields or format in store selection.');}
  checkedAudit(work.audit);
  if(!validReturnBoxCollections(work.boxCollections,work.currentBatch))throw fail('박스 모으기 기록이 올바르지 않습니다.','Invalid box collection records.');
  checkedCommitments(work.confirmationCommitments);for(const confirmation of checkedConfirmations(work.confirmations))if(confirmation.signature.startsWith('v2:sha256-chunks:'))safeV2(confirmation.signature);
 }
 async function digest(value){
  if(!globalThis.crypto?.subtle||typeof globalThis.crypto.subtle.digest!=='function'||typeof TextEncoder!=='function')throw fail('WebCrypto 확인 기능을 사용할 수 없습니다. 기록은 유지합니다.','WebCrypto verification is unavailable. Current work is retained.');
  const result=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  if(Object.prototype.toString.call(result)!=='[object ArrayBuffer]'||result.byteLength!==32)throw fail('SHA-256 확인 결과가 올바르지 않습니다.','Invalid SHA-256 verification result.');
  return Array.from(new Uint8Array(result),x=>x.toString(16).padStart(2,'0')).join('');
 }
 function capture(){
  if(!getState().data?.raw?.length)throw fail('원본 기준자료를 먼저 불러오세요.','Load the original reference data first.');
  const record=ReferenceFingerprint.request();return {data:getState().data,names:getState().customerNames,core:Engine.getIndex(getState().data),record};
 }
 function assertCurrent(c){
  if(getState().data!==c.data||getState().customerNames!==c.names||Engine.getIndex(getState().data)!==c.core||ReferenceFingerprint.request()!==c.record)throw fail('확인하는 동안 기준자료 또는 고객명 자료가 바뀌었습니다. 다시 시도하세요.','Reference or customer data changed during verification. Try again.');
 }
 async function customerRoot(c){
  assertCurrent(c);const names=MappingCore.checkedCustomerNames(c.names,c.data.raw),keys=Object.keys(names).sort(),chunks=[];
  for(let i=0;i<keys.length;i+=chunkRows){const entries=keys.slice(i,i+chunkRows).map(id=>[id,names[id]]);chunks.push(await digest(['customer-chunk-v1',i,entries]));assertCurrent(c);}
  const root=await digest([customerScheme,chunkRows,keys.length,chunks]);assertCurrent(c);return root;
 }
 let verifiedCache=null;
 async function verifiedReferences(c){
  const root=await awaitReferenceFingerprint();assertCurrent(c);
  if(c.record.status!=='ready'||c.record.root!==root)throw fail('기준자료 확인이 완료되지 않았습니다.','Reference verification is not ready.');
  if(verifiedCache?.record===c.record&&verifiedCache.names===c.names)return verifiedCache.value;
  const namesRoot=await customerRoot(c);assertCurrent(c);
  const value={scheme:ReferenceFingerprint.domain,root,customerScheme,customerRoot:namesRoot};
  verifiedCache={record:c.record,names:c.names,value};return value;
 }
 function safeV2(signature){
  if(typeof signature!=='string'||!signature.startsWith('v2:sha256-chunks:'))return false;
  try{if(signature.length>50e6)throw Error('too large');const v=JSON.parse(signature.slice('v2:sha256-chunks:'.length));if(!Array.isArray(v)||v.length!==5||typeof v[0]!=='string'||!hashPattern.test(v[0])||typeof v[1]!=='string'||typeof v[2]!=='string')throw Error('shape');checkedEvents(v[3]);checkedEvents(v[4]);return true;}catch{throw fail('v2 확정 증거에 지원하지 않는 추가 정보 또는 형식이 있어 기록 전용 저장·복원을 중단합니다.','Unsupported fields or format in v2 confirmation evidence prevent work-only backup/restore.');}
 }
 function checkedCommitments(value){
  if(value===undefined)return [];if(!Array.isArray(value))throw fail('확정 참고 해시 형식이 올바르지 않습니다.','Invalid confirmation commitment list.');
  return value.map(c=>{
   if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['receipt','batch','at','scheme','root','utf16Length'].includes(k))||typeof c.receipt!=='string'||!c.receipt||typeof c.batch!=='string'||!validTimestamp(c.at)||c.scheme!==legacyScheme||typeof c.root!=='string'||!hashPattern.test(c.root)||!Number.isSafeInteger(c.utf16Length)||c.utf16Length<0)throw fail('확정 참고 해시를 확인할 수 없습니다.','Invalid confirmation commitment.');
   return {receipt:c.receipt,batch:c.batch,at:c.at,scheme:c.scheme,root:c.root,utf16Length:c.utf16Length};
  });
 }
 async function legacyCommitment(signature,c){
  const chunks=[];for(let i=0;i<signature.length;i+=65536){chunks.push(await digest(['legacy-confirmation-chunk-v1',i,signature.slice(i,i+65536)]));assertCurrent(c);}
  const root=await digest([legacyScheme,signature.length,65536,chunks]);assertCurrent(c);return {scheme:legacyScheme,root,utf16Length:signature.length};
 }
 function cleanConfirmation(record,includePortableArchive){return {receipt:record.receipt,batch:record.batch,signature:record.signature,at:record.at,...(record.originalBatch?{originalBatch:record.originalBatch}:{}),...(record.outcome?{outcome:record.outcome}:{}),...(includePortableArchive&&record.archive?{archive:record.archive}:{})};}
 async function preparePayload(serialize,{compact=false,includePortableArchive=false,scans}={}){
  checkedWorkShape(getState(),true);if(!compact)Engine.validateSession(getState(),{preserveIndex:true});
  const c=capture(),reference=await verifiedReferences(c),cache=new Map(),safeCache=new Map();
  const isSafe=signature=>{if(!safeCache.has(signature))safeCache.set(signature,safeV2(signature));return safeCache.get(signature);};
  // Scans may continue while hashing. Snapshot only after the last await and
  // re-check the live confirmations, so late scans/confirmations are retained.
  for(;;){assertCurrent(c);checkedWorkKeys(getState(),true);const all=[getState(),...(getState().workSheets||[])],current=all.flatMap(w=>checkedConfirmations(w.confirmations));let missing=null;
   for(const record of current)if(!isSafe(record.signature)&&!cache.has(record.signature)){missing=record.signature;break;}
   if(missing!==null){cache.set(missing,await legacyCommitment(missing,c));continue;}
   assertCurrent(c);checkedWorkShape(getState(),true);if(!compact)Engine.validateSession(getState(),{preserveIndex:true});const work=Object.fromEntries(Object.entries(getState()).filter(([key])=>workKeys.has(key)));work.savedAt=new Date().toISOString();
   function cleanSheet(dst,src){
    const commitments=checkedCommitments(src.confirmationCommitments),confirmed=[];
    for(const record of checkedConfirmations(src.confirmations)){if(isSafe(record.signature))confirmed.push(cleanConfirmation(record,includePortableArchive));else{const commitment=cache.get(record.signature);if(!commitment)throw fail('확정 기록이 바뀌었습니다. 다시 저장하세요.','Confirmation records changed. Save again.');commitments.push({receipt:record.receipt,batch:record.batch,at:record.at,...commitment});}}
    dst.confirmations=confirmed;
    const seen=new Set();dst.confirmationCommitments=commitments.filter(item=>{const key=JSON.stringify(item);if(seen.has(key))return false;seen.add(key);return true;});
    return dst;
   }
   cleanSheet(work,getState());if(work.workSheets)work.workSheets=work.workSheets.map(w=>cleanSheet({...w},w));
   if(scans){checkedEvents(scans);work.scans=scans;}
   const envelope={format:'logistics-work-delta',version:1,reference,work};
   checkedWorkJSONSize(envelope);
   assertCurrent(c);const text=serialize(envelope);
   assertCurrent(c);return Object.freeze({text,assertCurrent:()=>assertCurrent(c)});
  }
 }
 function prepareSave({compact=false,scans}={}){
  return preparePayload(envelope=>JSON.stringify(envelope,null,compact?0:2),{compact,scans});
 }
 function validateEnvelope(delta){
  const keys=(o,wanted)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===wanted.length&&wanted.every(k=>Object.hasOwn(o,k));
  if(!keys(delta,['format','version','reference','work'])||delta.format!=='logistics-work-delta'||delta.version!==1||!keys(delta.reference,['scheme','root','customerScheme','customerRoot'])||delta.reference.scheme!==ReferenceFingerprint.domain||delta.reference.customerScheme!==customerScheme||typeof delta.reference.root!=='string'||!hashPattern.test(delta.reference.root)||typeof delta.reference.customerRoot!=='string'||!hashPattern.test(delta.reference.customerRoot)||!delta.work||typeof delta.work!=='object'||Array.isArray(delta.work)||['data','customerNames','sources'].some(k=>Object.hasOwn(delta.work,k)))throw fail('검수 기록 전용 파일 형식이 올바르지 않습니다.','Invalid work-only backup format.');
  checkedWorkShape(delta.work);
  if([delta.work,...(delta.work.workSheets||[])].some(w=>w.confirmations!==undefined&&(!Array.isArray(w.confirmations)||w.confirmations.some(r=>!r||!safeV2(r.signature)))))throw fail('기록 전용 파일에 지원하지 않는 확정 원문이 있습니다.','Unsupported raw confirmation evidence in work-only backup.');
  checkedWorkJSONSize(delta);
 }
 async function prepareRestore(delta){
  validateEnvelope(delta);
  // Detach only bounded work data, never the large current reference arrays.
  // A caller mutating its parsed file during asynchronous checks cannot alter
  // what was reviewed. Opaque plans do not expose mutable work arrays.
  // A portable projection belongs to a local storage checkpoint, never
  // to a user-provided work-only restore or provider payload.
  const workText=JSON.stringify(delta.work,(key,value)=>key==='archive'?undefined:value),expected={...delta.reference},c=capture(),reference=await verifiedReferences(c);assertCurrent(c);
  if(reference.root!==expected.root)throw fail('현재 기준자료가 저장 당시와 다릅니다. 원본 파일과 열 연결을 확인하세요.','Current reference data differs from this backup. Check the original file and column mapping.');
  if(reference.customerRoot!==expected.customerRoot)throw fail('고객명 조회 자료가 저장 당시와 다릅니다. 고객명 열 연결도 확인하세요.','Customer lookup data differs from this backup. Check its customer-name mapping too.');
  const candidate={...JSON.parse(workText),data:c.data,customerNames:c.names,sources:getState().sources||{}};checkedWorkShape(candidate,true);Engine.validateSession(candidate,{preserveIndex:true});assertCurrent(c);
  const token=Object.freeze({});restorePlans.set(token,{candidate,capture:c});return token;
 }
 function finalizeRestore(token){
  // Called only after explicit user confirmation; one-shot opaque plans and
  // synchronous revalidation precede the caller's single state assignment.
  const prepared=restorePlans.get(token);if(!prepared)throw fail('복원 준비 정보가 올바르지 않거나 이미 사용되었습니다.','Restore preparation is invalid or already used.');
  restorePlans.delete(token);assertCurrent(prepared.capture);const candidate={...prepared.candidate,data:getState().data,customerNames:getState().customerNames,sources:getState().sources||{}};checkedWorkShape(candidate,true);Engine.validateSession(candidate,{preserveIndex:true});return candidate;
 }
 return {prepareSave,preparePayload,prepareRestore,finalizeRestore,validateEnvelope,recoveryReference:()=>verifiedReferences(capture()),customerScheme,legacyScheme,validateWorkSheets};
}
