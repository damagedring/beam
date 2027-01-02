import {protectedArchives,readInspectionFrame} from '../inspection-archive/frame.js';
import {archiveCanonicalBytes} from '../inspection-archive/canonical-json.js';
import {createMasterManager} from './manager.js';
import {digestPattern,fail,guard,hashBlob,hashBytes,maxMasterMembers} from './master-frame.js';
import {boundArchiveCheckpoint,inspectPublishedArchive,publicationHead,signArchiveCheckpoint,verifyArchiveCheckpoint} from './publication.js';

const intervalMs=60_000, reconciliationMs=5*intervalMs;
const code=error=>error?.code??'collection-unavailable';
const recoverableStorageIssues=new Set(['archive-cursor','archive-drive-object','archive-drive-bytes','archive-drive-missing']);
const unauthorized=error=>[401,403,409].includes(error?.status)&&!recoverableStorageIssues.has(code(error));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameHead=(a,b)=>a?.id===b?.id&&a?.commitment===b?.commitment&&a?.generation===b?.generation;
const sorted=values=>[...values].sort();
const pending=['admitted','duplicate'];
const receiptWindow=maxMasterMembers+1;
const receiptValid=(row,{inbox,scope,sequence})=>row?.binding?.scope===scope&&row.binding.inbox===inbox&&
  row.binding.projection==='beam-inspection-v1'&&row.binding.workflows?.includes(row.workflow)&&
  typeof row.binding.actor==='string'&&typeof row.id==='string'&&typeof row.revision==='string'&&
  typeof row.digest==='string'&&digestPattern.test(row.digest)&&row.sequence===sequence&&
  Number.isSafeInteger(row.size)&&row.size>0&&Number.isFinite(Date.parse(row.receivedAt));

async function reconcileInbox({client,journal,inbox,scope,inventory,authorize}){
  let cursor=inventory?0:await journal.cursor(inbox);
  while(cursor<receiptWindow){
    await guard(authorize);
    const page=await client[inventory?'inventory':'changes'](inbox,cursor);
    const {rows,next,latest}=page??{};
    if(!Array.isArray(rows)||rows.length>(inventory?50:25)||next!==cursor+rows.length||
      !Number.isSafeInteger(latest)||latest<next||!rows.length&&next!==latest||
      rows.some((row,index)=>!receiptValid(row,{inbox,scope,sequence:cursor+index+1})))fail('archive-page-gap');
    await guard(authorize);
    const retained=rows.slice(0,receiptWindow-cursor);
    const through=cursor+retained.length;
    if(!await journal.page(inbox,cursor,through,retained,{inventory}))fail('archive-cursor-changed');
    cursor=through;
    if(cursor===latest)return null;
    if(cursor===receiptWindow)return {code:'receipt-window-limit',pending:latest-cursor};
  }
  // A full local receipt window can still show the provider's unread count.
  const {latest}=await client[inventory?'inventory':'changes'](inbox,cursor);
  if(!Number.isSafeInteger(latest)||latest<cursor)fail('archive-page-gap');
  return latest===cursor?null:{code:'receipt-window-limit',pending:latest-cursor};
}


const withCounts=({manager,cutoff,issues,changes,pendingDecisions})=>({
  master:manager.summary(),cutoff,issues,changes,
  canPublish:pendingDecisions.length>0||changes.some(row=>pending.includes(row.status)),
});

export function createArchiveCollection({client,journal,exchange,canUse,trustedKey,checkpointReference,grant,key,now=Date.now}){
  if(!protectedArchives&&grant.mode!=='plain')fail('locked');
  const {scope,mode,keyId}=grant, inboxes=sorted(grant.inboxes);
  let running=null, view=null, lastSync=null,lastInventory=-Infinity,freshness='unknown',lastIssue=null,lastVerified=null,authorized=false,headChecked=false,authorityEpoch=0;

  function revoke(){
    authorityEpoch++;authorized=false;view=null;lastSync=null;lastVerified=null;headChecked=false;exchange.lock();
  }
  async function authenticate(){
    const epoch=authorityEpoch;
    try{
      await guard(canUse);
      const next=await client.manager();
      await guard(canUse);
      if(!next||next.scope!==scope||next.mode!==mode||next.keyId!==keyId||
        next.publication!==grant.publication||!same(sorted(next.inboxes),inboxes))fail('archive-binding-changed');
    }catch(error){
      if(epoch===authorityEpoch){lastIssue=code(error);revoke();}
      throw error;
    }
    if(epoch!==authorityEpoch)fail('archive-binding-changed');
    authorized=true;
  }

  async function readReceipts(){
    const rows=[],issues=[];
    const full=now()-lastInventory>=reconciliationMs;
    for(const inbox of inboxes){
      const reconcile=inventory=>reconcileInbox({client,journal,inbox,scope,inventory,authorize:canUse});
      try{
        let issue;
        try{issue=await reconcile(false);}
        catch(error){
          if(!['archive-page-gap','archive-cursor','archive-cursor-changed'].includes(code(error)))throw error;
          issue=await reconcile(true);
        }
        if(full&&!issue)issue=await reconcile(true);
        if(issue)issues.push({inbox,...issue});
      }catch(error){
        await guard(canUse);
        if(unauthorized(error)||code(error)==='archive-binding-changed')throw error;
        issues.push({inbox,code:code(error)});
      }
      rows.push(...await journal.receipts(inbox));
    }
    if(full&&!issues.length)lastInventory=now();
    return {rows,issues};
  }

  function receiptCoverage(record,rows){
    if(record.cutoff.length!==inboxes.length||record.cutoff.some(([inbox],index)=>inbox!==inboxes[index]))fail('publication-scope');
    const high=new Map(inboxes.map(inbox=>[inbox,0]));
    for(const row of rows){
      if(row.sequence===high.get(row.binding.inbox)+1)high.set(row.binding.inbox,row.sequence);
    }
    for(const [inbox,cutoff] of record.cutoff)if(high.get(inbox)<cutoff)fail('publication-missing-receipt');
  }

  async function verifyEnvelope(envelope){
    if(!envelope)fail('publication-missing');
    if(!protectedArchives&&envelope.checkpoint?.record?.mode==='encrypted')fail('locked');
    const commitment=await verifyArchiveCheckpoint(envelope.checkpoint,trustedKey);
    const {record}=envelope.checkpoint;
    if(commitment!==envelope.commitment||record.scope!==scope||record.mode!==mode)fail('publication-scope');
    return publicationHead(record,commitment);
  }

  async function verifyContinuity(envelope,anchor){
    let next=envelope;
    for(let checked=0;checked<128;checked++){
      const head=await verifyEnvelope(next);
      if(anchor&&head.generation<=anchor.generation){
        if(!sameHead(head,anchor))fail(head.generation===anchor.generation?'publication-fork':'publication-rollback');
        return;
      }
      const previous=next.checkpoint.record.previous;
      if(!previous){if(anchor)fail('publication-rollback');return;}
      const prior=await client.checkpoint(previous.id), parent=await verifyEnvelope(prior);
      if(parent.commitment!==previous.commitment||parent.generation!==head.generation-1)fail('publication-continuity');
      const lastCutoff=new Map(prior.checkpoint.record.cutoff);
      if(next.checkpoint.record.cutoff.some(([inbox,sequence])=>(lastCutoff.get(inbox)??0)>sequence))fail('publication-cutoff');
      next=prior;
    }
    fail('publication-continuity');
  }

  const inspect=file=>inspectPublishedArchive({file,scope,key,exchange,authorize:canUse});
  async function readHead(rows){
    const cached=await journal.checkpoint(),committed=await journal.anchor();
    if(!protectedArchives&&cached&&cached.checkpoint.record.mode!=='plain')fail('locked');
    const anchors=[checkpointReference,committed].filter(Boolean);
    const pointer=await client.head();
    if(!pointer){if(cached||anchors.length)fail('publication-rollback');return {published:null,anchored:false};}
    const head=await verifyEnvelope(pointer);
    const base=cached?.head??checkpointReference??committed;
    await verifyContinuity(pointer,base);
    for(const anchor of anchors){
      if(!sameHead(anchor,base))await verifyContinuity(pointer,anchor);
    }
    const {record}=pointer.checkpoint;
    receiptCoverage(record,rows);
    const file=await client.master(record.id);
    await boundArchiveCheckpoint({file,record,receiptRows:rows,inspect});
    if(cached&&cached.head.commitment!==head.commitment){
      const prior=await inspect(cached.file),next=await inspect(file);
      for(const hash of prior.entries)if(!next.entries.has(hash))fail('publication-history');
    }
    const state={head,file,checkpoint:pointer.checkpoint};
    await guard(canUse);
    if(!await journal.checkpointVerified(state))fail('publication-fork');
    return {published:state,anchored:anchors.some(anchor=>sameHead(anchor,head))};
  }

  async function offer(manager,row){
    if(!protectedArchives&&(row.binding.mode!=='plain'||row.binding.recipients!==null))fail('locked');
    const file=await client.child(row.binding.inbox,row.id);
    if(file.size!==row.size||await hashBlob(file)!==row.digest)fail('archive-digest');
    if((await readInspectionFrame(file)).mode!==row.binding.mode)fail('archive-mode');
    if(row.binding.mode!==mode)fail('archive-mode');
    if(row.binding.mode==='plain'&&row.binding.assignPlain!==true)fail('plain-assignment-required');
    if(row.binding.mode==='encrypted'&&!key)fail('locked');
    const child=await exchange.open({file,key,verified:true,representation:true});
    if(child.record.revisionId!==row.revision||child.record.workflow!==row.workflow||
      child.representation.fileHash!==row.digest||child.representation.mode!==row.binding.mode||
      mode==='encrypted'&&(child.scope!==scope||child.generation!==row.binding.recipients?.generation))fail('archive-receipt-mismatch');
    await guard(canUse);
    const result=await manager.importFiles({files:[file],key,assignPlain:mode==='plain'&&row.binding.assignPlain===true});
    return result.results[0].status;
  }

  const applyReview=(manager,decision)=>decision.type==='overlap'?manager.resolve(decision):manager.select(decision);

  async function reconstruct(published,{rows,issues}){
    const manager=createMasterManager({exchange,canUse,requirePublishable:true});
    if(published){
      await manager.reopen({file:published.file,key});
      if((await manager.verify()).damaged)fail('publication-body');
    }else manager.newArchive({scope,mode});
    const cutoff=new Map(inboxes.map(inbox=>[inbox,0]));
    for(const [inbox,sequence] of published?.checkpoint.record.cutoff??[])cutoff.set(inbox,sequence);
    const changes=[];
    for(const row of rows){
      const inbox=row.binding.inbox, sequence=cutoff.get(inbox);
      if(row.sequence<=sequence)continue;
      let status='waiting-for-earlier-receipt';
      if(row.sequence===sequence+1){
        try{status=await offer(manager,row);}
        catch(error){await guard(canUse);if(unauthorized(error))throw error;status=code(error);}
        if(pending.includes(status))cutoff.set(inbox,row.sequence);
      }
      changes.push({inbox,id:row.id,sequence:row.sequence,digest:row.digest,status,receivedAt:row.receivedAt});
    }
    const pendingDecisions=[];
    for(const decision of await journal.decisions()){
      try{applyReview(manager,decision);pendingDecisions.push(decision.id);}
      catch(error){issues.push({code:code(error)});}
    }
    return {manager,cutoff:[...cutoff],issues,changes,rows,pendingDecisions};
  }

  async function refreshOne(){
    await authenticate();
    const epoch=authorityEpoch;
    let receipts;
    try{receipts=await readReceipts();}
    catch(error){revoke();throw error;}
    let published=null;
    headChecked=false;
    try{
      if(!protectedArchives){
        const pending=await journal.pending();
        if(pending){
          if(pending.checkpoint.record.mode!=='plain')fail('locked');
          await inspect(pending.file);
        }
      }
      const observed=await readHead(receipts.rows);
      published=observed.published;
      const staged=await journal.pending();
      let adopted=false;
      if(published&&staged?.checkpoint.record.id===published.head.id){
        const digest=await verifyArchiveCheckpoint(staged.checkpoint,trustedKey);
        if(digest!==published.head.commitment||staged.commitment!==digest)fail('publication-fork');
        await authenticate();
        if(!await journal.confirmPublication(published.head))fail('publication-fork');
        adopted=true;
      }
      freshness=observed.anchored||adopted?'verified':'unknown';
      headChecked=true;
      lastIssue=null;
    }catch(error){
      await guard(canUse);
      freshness='unknown';lastIssue=code(error);
      if(unauthorized(error)){revoke();throw error;}
      // A cache is useful only while its exact audience and signing key
      // can still be verified under the current authorization.
      await authenticate();
      published=await journal.checkpoint();
      view=null;lastVerified=null;
      if(!published)throw error;
      const head=await verifyEnvelope({checkpoint:published.checkpoint,commitment:published.head.commitment});
      if(!sameHead(head,published.head))fail('publication-fork');
      receiptCoverage(published.checkpoint.record,receipts.rows);
      await boundArchiveCheckpoint({file:published.file,record:published.checkpoint.record,receiptRows:receipts.rows,inspect});
    }
    let next;
    try{
      next=await reconstruct(published,receipts);
      await authenticate();
      if(epoch!==authorityEpoch)fail('archive-binding-changed');
    }catch(error){
      if(unauthorized(error))revoke();
      throw error;
    }
    view=next;lastVerified=published;
    if(headChecked)lastSync=now();
    return snapshot();
  }

  function operation(run){
    if(running)return running;
    const task=Promise.resolve().then(run).catch(error=>{
      freshness='unknown';headChecked=false;lastIssue=code(error);throw error;
    }).finally(()=>{if(running===task)running=null;});
    running=task;
    return task;
  }
  const refresh=()=>operation(refreshOne);
  const publicationReady=()=>grant.publication!==false&&headChecked&&(!lastVerified||freshness==='verified');
  function snapshot(){
    if(!canUse())return null;
    if(!authorized)return {freshness:'unknown',lastIssue};
    return {freshness,lastSync,lastIssue,publication:lastVerified?.head??null,publicationReady:publicationReady(),
      ...(view?withCounts(view):{})};
  }

  async function stageCandidate(signingKey){
    const {manager,cutoff}=view;
    if(!withCounts(view).canPublish)fail('publication-no-additions');
    const candidate=await manager.save({key,snapshotOnly:true});
    const proof=await inspect(candidate.file);
    const record={kind:'beam-archive-publication',version:1,id:crypto.randomUUID(),scope,mode,
      generation:candidate.generation,previous:lastVerified?{id:lastVerified.head.id,commitment:lastVerified.head.commitment}:null,
      catalog:proof.catalog,history:proof.history,master:await hashBlob(candidate.file),cutoff,keyId,
      members:await hashBytes(archiveCanonicalBytes(sorted(proof.entries)))};
    const checkpoint=await signArchiveCheckpoint(record,signingKey);
    const commitment=await verifyArchiveCheckpoint(checkpoint,trustedKey);
    await boundArchiveCheckpoint({file:candidate.file,record,receiptRows:view.rows,inspect});
    const staged={checkpoint,commitment,file:candidate.file,decisionIds:view.pendingDecisions.slice()};
    if(!await journal.pendingPublication(staged,null))fail('publication-conflict');
    return staged;
  }

  async function sendCandidate(staged){
    const {checkpoint,file}=staged, {record}=checkpoint;
    await authenticate();
    const writer=await client.lease();
    const stage=await client.stage(record.id,file);
    if(stage.id!==record.id||stage.digest!==record.master)fail('publication-body');
    const read=await client.staged(record.id);
    await boundArchiveCheckpoint({file:read,record,receiptRows:view.rows,inspect});
    await authenticate();
    await client.switchHead(checkpoint,writer.generation);
  }

  async function publish({signingKey}={}){
    if(running)await running;
    return operation(async()=>{
      await refreshOne();
      const pendingCandidate=await journal.pending();
      if(!publicationReady())fail(lastIssue??'publication-unverified');
      if(!pendingCandidate&&!withCounts(view).canPublish)return snapshot();
      const staged=pendingCandidate??await stageCandidate(signingKey);
      const {record}=staged.checkpoint,commitment=await verifyArchiveCheckpoint(staged.checkpoint,trustedKey);
      if(record.mode!==mode)fail('locked');
      await boundArchiveCheckpoint({file:staged.file,record,receiptRows:view.rows,inspect});
      if((lastVerified?.head.commitment??null)!==(record.previous?.commitment??null)){
        await journal.pendingPublication(null,record.id);
        fail('publication-conflict');
      }
      let error;
      try{await sendCandidate(staged);}catch(failed){error=failed;}
      await refreshOne();
      if(lastVerified?.head.id!==record.id)throw error??Error('publication-unconfirmed');
      if(!headChecked||lastVerified.head.commitment!==commitment||freshness!=='verified')fail('publication-fork');
      return snapshot();
    });
  }

  const get=()=>{if(!canUse()||!authorized||!view)fail('locked');return view.manager;};
  async function recordReview(decision){
    if(decision.type==='overlap'&&(!Array.isArray(decision.expected)||decision.expected.length!==2))fail('unresolved-overlap');
    if(running)await running;
    return operation(async()=>{
      await authenticate();
      const result=applyReview(get(),decision);
      const operation={...decision,id:crypto.randomUUID()};
      if(!await journal.decision(operation)){await refreshOne();fail('bounds');}
      view.pendingDecisions.push(operation.id);
      await authenticate();
      return result;
    });
  }
  async function completeExport(){
    if(running)await running;
    return operation(async()=>{
      await refreshOne();
      const output=await get().save({key,snapshotOnly:true});
      await authenticate();
      return output;
    });
  }
  async function publicationProof(){
    await authenticate();
    get();
    if(!lastVerified)fail('publication-unverified');
    return {filename:'beam-archive-publication-'+lastVerified.head.generation+'.json',
      file:new Blob([archiveCanonicalBytes(lastVerified.checkpoint)],{type:'application/json'})};
  }
  function activate(window,onResult){
    const trigger=()=>{
      if(window.document.visibilityState==='hidden')return;
      void refresh().catch(()=>null).then(()=>onResult?.(snapshot()));
    };
    window.addEventListener('online',trigger);
    window.addEventListener('focus',trigger);
    window.document.addEventListener('visibilitychange',trigger);
    const timer=window.setInterval(trigger,intervalMs);
    trigger();
    return ()=>{
      window.clearInterval(timer);
      window.removeEventListener('online',trigger);
      window.removeEventListener('focus',trigger);
      window.document.removeEventListener('visibilitychange',trigger);
    };
  }

  async function search(options){
    await authenticate();
    return get().search(options);
  }
  async function detail(work){
    await authenticate();
    return get().detail(work);
  }
  async function overlapReview(pair){
    await authenticate();
    return get().overlapReview(pair);
  }
  async function extract(options){
    await authenticate();
    const active=get(), result=await active.extract({...options,key});
    await authenticate();
    if(active!==get())fail('archive-view-changed');
    return result;
  }
  return Object.freeze({refresh,snapshot,publish,select:decision=>recordReview({...decision,type:'selection'}),
    resolve:decision=>recordReview({...decision,type:'overlap'}),overlapReview,
    activate,completeExport,publicationProof,search,detail,extract});
}
