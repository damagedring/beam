import {createIndexedRecoveryStore} from '../../platform/indexed-recovery.js';
import {completionDatabase, returnKey, returnSignatureHash, writeCompletionDeliveries} from '../../platform/completion-deliveries.js';
import {defaultInspectionWorkspace} from '../../platform/inspection-completion-record.js';
import {returnArchiveMatchesConfirmation} from '../../inspection-archive/returns.js';
import {createReturnLineage, returnLineageKey} from './reinspection-lineage.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const get=(records,key,accept)=>{
  const request=records.get(key);
  request.onsuccess=()=>accept(request.result);
};

// Both DB upgrades fence old writers. Record the import decision with the
// checkpoint, so an interrupted cleanup or a delayed reader cannot resurrect
// a discarded checkpoint. Older organization builds never wrote corrections.
export function connectedRecoveryStore(previous,workspace){
  const store=createIndexedRecoveryStore(undefined,completionDatabase);
  const key=JSON.stringify(['returns-recovery',workspace]);
  const marker=JSON.stringify(['returns-migration',workspace]);
  let ready;
  async function migrate(){
    const source=await previous.read(key);
    if(!source)return;
    if(source.correction||!source.revision)throw Error('Invalid previous organization recovery');
    await store.transact('readwrite',(records,finish)=>get(records,marker,decision=>{
      if(decision){
        if(decision.revision!==source.revision)records.transaction.abort();
        else finish(true);
        return;
      }
      records.add({...source,kind:'returns-recovery'});
      records.add({key:marker,kind:'returns-migration',revision:source.revision});
      finish(true);
    }));
    await previous.discard(key,source.revision);
  }
  const prepared=()=>ready??=migrate().catch(error=>{ready=null;throw error;});
  const afterMigration=run=>async(...args)=>{
    await prepared();
    return run(...args);
  };
  return {
    transact:afterMigration(store.transact),
    read:afterMigration(store.read),
    write:afterMigration((entry,expected)=>store.write({...entry,kind:'returns-recovery'},expected)),
    discard:afterMigration(store.discard),
    hasDraft:afterMigration(store.hasDraft),
    inspectDrafts:afterMigration(store.inspectDrafts),
  };
}

function facts(checkpoint,scope){
  const record=JSON.parse(checkpoint.text),work=record.envelope.work;
  const sheets=[work,...(work.workSheets??[])].filter(sheet=>sheet.currentBatch===scope.batch);
  if(record.workspaceId!==scope.workspace||record.envelope.reference.root!==scope.reference||sheets.length!==1)
    throw Error('Invalid organization checkpoint');
  const sheet=sheets[0];
  return {sheet,baseline:{assignment:sheet.assignment??'',rows:record.rows.filter(row=>row.receipt===scope.receipt)}};
}

export function connectedReturns({delivery,grant,store,recovery,makeId}){
  function lease(){
    const active=grant();
    if(!active)return null;
    const {workspace,admission}=active;
    const routes=delivery.capture(admission,'returns').routes;
    const [summary,inbox]=routes;
    if(summary?.provider!=='organization-drive'||summary.generation!==admission.generation||
      inbox?.provider!=='archive-inbox')return null;
    const binding={workspace,profile:summary.profile,destination:summary.destination,inbox:inbox.destination,generation:inbox.generation};
    return {workspace,routes,binding,key:JSON.stringify(['returns-recovery',workspace]),
      current:()=>same(routes,lease()?.routes)};
  }

  async function prepare(scope,checkpoint,record,events,access,parent=null){
    const {baseline}=facts(checkpoint,scope);
    if(!returnArchiveMatchesConfirmation(record)||!baseline.rows.length||!access.current())throw Error('Unverified completion');
    const entries=delivery.prepare(access.routes,record,events,scope.reference,record.archive,scope.workspace,parent?.revision);
    const [summary,archive]=entries,revision=summary.owner.revision;
    const key=JSON.stringify(['return-proof',revision]);
    for(const entry of entries){
      entry.proofKey=key;
      entry.binding=access.binding;
    }
    const proof={key,kind:'return-completion-journal',at:record.at,revision,binding:access.binding,
      hash:await returnSignatureHash(record.signature),baseline,summary:summary.text,archive:archive.text};
    const head=returnKey({workspaceId:scope.workspace,runId:scope.batch,receipt:scope.receipt});
    return (records,done)=>get(records,head,previous=>{
      if(parent?previous?.proofKey!==parent.key:!!previous){done(false);return;}
      writeCompletionDeliveries(records,entries,enrolled=>{
        if(!enrolled){done(false);return;}
        if(!access.current()){records.transaction.abort();return;}
        records.add(proof);
        records.put({kind:'return-completion-journal',key:head,at:record.at,proofKey:key});
        done(true,key);
      });
    });
  }

  async function original(routes,record,events,reference,archive,current){
    const access=lease();
    if(!access||!same(routes,access.routes))return false;
    const scope={workspace:access.workspace,batch:record.batch,receipt:record.receipt,reference};
    const snapshot={id:record.at,completion:{...record,archive},events};
    const key=returnLineageKey(scope);
    const legacy=returnKey({workspaceId:defaultInspectionWorkspace,runId:scope.batch,receipt:scope.receipt});
    return recovery().commitCompletion(access.key,async previous=>{
      const checkpoint={...previous,revision:makeId(),savedAt:new Date().toISOString()};
      const body=JSON.parse(previous.text),sheet=body.envelope.work;
      const selected=sheet.scans.filter(event=>event.receipt===record.receipt);
      const pending=(sheet.pending??[]).filter(event=>event.batch===scope.batch);
      const signature='v2:sha256-chunks:'+JSON.stringify([reference,scope.batch,scope.receipt,selected,pending]);
      if(sheet.currentBatch!==record.batch||sheet.confirmations.some(item=>item.receipt===record.receipt)||
        signature!==record.signature)return false;
      sheet.confirmations.push(snapshot.completion);
      checkpoint.text=JSON.stringify(body);
      if(new TextEncoder().encode(checkpoint.text).length>50e6)return false;
      delete checkpoint.summary;
      const initial=createReturnLineage(scope,snapshot,sheet.pending??[]);
      const enroll=await prepare(scope,checkpoint,snapshot.completion,events,access);
      const saved=await store().transact('readwrite',(records,finish)=>{
        get(records,access.key,owner=>{
          if(owner?.revision!==previous.revision||owner.text!==previous.text){finish(false);return;}
          get(records,legacy,old=>get(records,key,prior=>{
            if(old||prior||!current()||!access.current()){finish(false);return;}
            enroll(records,(ok,proofKey)=>{
              if(!ok){finish(false);return;}
              if(initial.lineage)records.add({key,kind:'return-reinspection-lineage',lineage:initial.lineage,proofKey});
              records.put(checkpoint);
              finish(true);
            });
          }));
        });
      });
      return saved&&checkpoint;
    });
  }

  async function predecessor(access,scope,checkpoint,saved,completion){
    if(!recovery().ownsCheckpoint(checkpoint)||!saved?.proofKey||
      !returnArchiveMatchesConfirmation(completion)||completion.archive.reference!==scope.reference)return null;
    const db=store();
    const head=await db.read(returnKey({workspaceId:scope.workspace,runId:scope.batch,receipt:scope.receipt}));
    if(head?.proofKey!==saved.proofKey)return null;
    const proof=await db.read(saved.proofKey);
    const {baseline,sheet}=facts(checkpoint,scope);
    const selected=sheet.confirmations.filter(item=>item.batch===scope.batch&&item.receipt===scope.receipt);
    if(selected.length!==1||!same(selected[0].archive,completion.archive))return null;
    const latest=saved.lineage.history.at(-1);
    if(!proof?.summaryAck||!proof.archiveAck||!proof.packed||proof.kind!=='return-completion-journal'||
      proof.key!==JSON.stringify(['return-proof',proof.revision])||
      !await delivery.verifiedReturnReceipt(proof)||
      proof.summaryAck.id!==proof.revision||proof.summaryAck.fileId!==JSON.parse(access.binding.destination)[5]||
      !same(proof.binding,access.binding)||!same(proof.baseline,baseline)||
      !same(latest.completion.archive,completion.archive)||proof.archive!==JSON.stringify({version:1,record:completion.archive})||
      proof.packed.revision!==completion.archive.revisionId||proof.at!==completion.at||
      proof.hash!==await returnSignatureHash(completion.signature)||!access.current())return null;
    const event=JSON.parse(proof.summary);
    return event.id===proof.revision&&event.runId===scope.batch&&event.work===scope.receipt&&
      event.workflow==='return'&&event.reference===scope.reference&&event.at===completion.at&&
      event.outcome===completion.outcome&&same(event.profile,access.binding.profile)?proof:null;
  }
  return {lease,original,predecessor,prepare};
}
