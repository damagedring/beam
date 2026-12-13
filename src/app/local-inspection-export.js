import { decodeOutboundDraft } from '../features/cartons/draft-record.js';
import { createOutboundDraftRepository } from '../features/cartons/drafts.js';
import { decodeIntakeRecord } from '../features/returns/intake-record.js';
import { intakeRetentionMs } from '../features/returns/intake-model.js';
import { createPhysicalCountStore } from '../features/returns/physical-count-store.js';
import { localReturnsRecoveryKey } from '../features/returns/recovery.js';
import { createReturnWorkStore } from '../features/returns/work-management.js';
import { createIndexedRecoveryStore } from '../platform/indexed-recovery.js';
import { createInspectionHistory } from '../platform/inspection-history.js';
import { createInspectionCompletionStore } from '../platform/inspection-completions.js';
import { localInspectionJSON } from '../export/local-inspection-json.js';

function recordsFrom(repo,project,range){
 return repo.transact('readonly',(store,done)=>{
  const request=store.openCursor(range),entries=[];
  request.onsuccess=()=>{
   const cursor=request.result;
   if(!cursor){done(entries);return;}
   try{
    const value=project(cursor.value,cursor.primaryKey);
    if(value)entries.push(value);
    cursor.continue();
   }catch{store.transaction.abort();}
  };
 });
}

const keyRange=prefix=>IDBKeyRange.bound(prefix,prefix+'\uffff');

export function createLocalInspectionExport({workspaceId,getState,validateEnvelope,now=Date.now}){
 const history=createInspectionHistory(workspaceId);
 const completions=createInspectionCompletionStore();
 const outbound=createOutboundDraftRepository();
 const returns=createIndexedRecoveryStore();
 const folders=createReturnWorkStore(workspaceId);
 const blind=createPhysicalCountStore(workspaceId);

 async function readReturns(){
  const stored=await returns.read(localReturnsRecoveryKey);
  if(!stored)return null;
  if(typeof stored.text!=='string'||stored.text.length>50_000_000)throw Error('Invalid Returns checkpoint size');
  const value=JSON.parse(stored.text);
  // Never export saved rows; use only the validated event envelope.
  if(value?.format!=='beam-return-recovery'||value.version!==2||value.workspaceId!==workspaceId||value.source!=='asn-baseline')
   throw Error('Unsupported Returns checkpoint');
  validateEnvelope(value.envelope);
  return value.envelope.work;
 }
 async function readFolders(){
  const known=await folders.list(), result=[];
  for(const entry of known){
   const copy=await folders.read(entry.id);
   if(copy?.revision!==entry.revision)throw Error('Work folders changed');
   result.push(copy);
  }
  return result;
 }
 async function readCartons(){
  const result=[];
  for(const entry of await history.list({effectiveOnly:true})){
   const record=await history.read(entry);
   if(!record)throw Error('Saved completion changed');
   result.push({entry,record});
  }
  return result;
 }
 async function readDrafts(){
  const prefix=JSON.stringify(['outbound-draft',workspaceId]).slice(0,-1)+',';
  const saved=await recordsFrom(outbound,(row,key)=>decodeOutboundDraft(row,workspaceId,key),keyRange(prefix));
  const {completed,retired}=await completions.outboundDraftDisposition(workspaceId,saved);
  return saved.filter(row=>row.events.length&&!completed.has(row.revision)&&!retired.has(row.revision));
 }
 async function readIntake(){
  const cutoff=now()-intakeRetentionMs;
  const intake=createIndexedRecoveryStore(undefined,'beam-b2c-return-intake');
  return recordsFrom(intake,row=>{
   const value=decodeIntakeRecord(row);
   return value?.owner.kind==='shipment'&&value.owner.workspaceId===workspaceId&&Date.parse(value.record.at)>cutoff?value.record:null;
  },keyRange('["shipment",'));
 }
 return async()=>{
  const results=await Promise.allSettled([readReturns(),readFolders(),blind.list(),readCartons(),readDrafts(),readIntake()]);
  const failures=['returns-recovery','work-folders','blind-returns','completed-cartons','outbound-drafts','intake']
   .filter((source,i)=>results[i].status==='rejected');
  const [recovered,folderRecords,blindRecords,completed,drafts,intake]=results.map(r=>r.status==='fulfilled'?r.value:null);
  return localInspectionJSON({active:getState(),recovered,folders:folderRecords,blind:blindRecords,completed,drafts,intake,
   failures,at:new Date(now()).toISOString()});
 };
}
