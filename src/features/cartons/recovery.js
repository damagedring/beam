import { captureInventoryWorkingReference, downloadOutboundCopy, inventoryRecoveryIndex, outboundCopyBody, outboundCopyDigest,
  readInventoryCopy, readOutboundCopy, saveInventoryCopy } from './recovery-copy.js';
import {outboundWorkingReferenceDigest} from '../../platform/outbound-working-reference.js';
import { inventoryWorkingReferenceDigest } from '../../platform/inventory-working-reference.js';
import { createCartonWork } from './model.js';
import { captureCarton, draftCarton, matchingDraftCarton } from './drafts.js';
import { completionRetentionMs } from '../../platform/inspection-completion-record.js';

export function chooseRecoveryReference() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xlsx,.xlsm,.csv,.tsv';
    input.hidden = true;
    const done = file => { input.remove(); resolve(file); };
    input.addEventListener('change', () => done(input.files[0]), {once: true});
    input.addEventListener('cancel', () => done(null), {once: true});
    document.body.append(input);
    input.click();
  });
}

export function createCartonRecovery({ completions, drafts, workspaceId, allowed, archiveRecoveryBinding, correctionRecoveryAuthority, l, canReplace,
  work, persistence, referenceIdentity, reinspection, version, readReference,
  askToConfirm, applyInventory, applyOutbound, applyCorrection }) {
  const empty = () => ({ entries: [], next: null });
  const count = progress => Number.isSafeInteger(progress) ? l('스캔 '+progress+'건',progress+' scans') : undefined;
  const steps = new Map();
  async function exclusive(key, action) {
    if (steps.has(key)) return false;
    const pending = Promise.resolve().then(action);
    steps.set(key, pending);
    try { return await pending; }
    finally { steps.delete(key); }
  }

  async function list(kind, show, canOpen = () => true, page) {
    const correction = kind.endsWith('-correction');
    const workflow = correction ? kind.slice(0, -'-correction'.length) : kind;
    const binding = correction ? correctionRecoveryAuthority(workflow) : archiveRecoveryBinding(undefined,workflow);
    const authorized = () => correction ? binding !== undefined && correctionRecoveryAuthority(workflow) === binding :
      binding ? archiveRecoveryBinding(undefined,workflow) === binding : allowed();
    if (!authorized()) return empty();
    const result = correction ? await reinspection.directory(workspaceId, workflow, {...page,legacyAttached:legacyConnected}) :
      workflow === 'inventory' ? await completions.listInventoryCheckpoints(workspaceId, page) : await drafts.directory(page);
    if (!authorized() || !canOpen()) return empty();
    return {
      next: result.next,
      entries: result.entries.filter(row => (correction || row.recoveryBinding === binding)&&
        (!row.legacy||legacyConnected(row.scope)))
        .map(row => correction ? correctionEntry(row, show, canOpen) :
        workflow === 'inventory' ? inventoryEntry(row, show, canOpen) : outboundEntry(row, show, canOpen)),
    };
  }

  function inventoryEntry(row, show, canOpen) {
    const binding = row.recoveryBinding;
    const ready = () => canOpen() && (binding ? archiveRecoveryBinding() === binding : allowed());
    const { scope, workingReference } = row;
    const attached = matchingRun(scope);
    const labelsAllowed = binding || workingReference || attached;
    return {
      id: row.key, label: labelsAllowed ? scope.groupId : l('미완료 실사','Unfinished inventory count'),
      detail: labelsAllowed ? scope.box ?? l('Location 전체','Whole location') : l('기존 실사 기준 파일','Original inventory reference'),
      savedAt: labelsAllowed ? row.savedAt : undefined, progress: labelsAllowed ? count(row.progress) : undefined,
      state: row.expired ? 'expired' : workingReference || attached ? 'saved' : 'reconnect',
      resume: row.expired ? undefined : (still = () => true) => {
        const current = () => still() && ready();
        if (!current()) return false;
        // Open the chooser under the row's user activation, before any store reads.
        const reference = workingReference || attached ? null : chooseRecoveryReference();
        return exclusive('resume', () => openInventory(row, show, current, reference));
      },
      ...(!binding && workingReference && !row.expired ? { saveCopy: async (still = () => true) => {
        if (!still() || !ready()) return false;
        const checkpoint = await completions.currentInventoryCheckpoint(scope, row.revision);
        if (!still() || !ready() || !checkpoint?.reference || checkpoint.recoveryBinding) return false;
        saveInventoryCopy(scope, checkpoint);
        return true;
      } } : {}),
    };
  }

  function outboundEntry(row, show, canOpen) {
    const binding=row.recoveryBinding;
    const ready = () => canOpen() && (binding ? archiveRecoveryBinding(undefined,'outbound')===binding : allowed());
    const run=outboundCopyRun(row),labelsAllowed=row.localRecovery||binding;
    const attached=binding&&matchingOutboundRun(row);
    return {
      id: row.key, label: labelsAllowed ? row.order : l('미완료 출고 검수','Unfinished outbound inspection'),
      detail: labelsAllowed ? row.box : l('기존 피킹 결과 파일','Original picking results'),
      savedAt: labelsAllowed ? row.savedAt : undefined, progress: labelsAllowed ? count(row.progress) : undefined,
      state: row.localRecovery || attached ? 'saved' : 'reconnect',
      resume: (still = () => true) => {
        const current = () => still() && ready();
        if (!current()) return false;
        const reference = row.localRecovery || attached ? null : chooseRecoveryReference();
        return exclusive('resume', () => openOutbound(row, show, current, reference));
      },
      ...(row.localRecovery && run ? {saveCopy:async(still=()=>true)=>{
        const current=()=>still()&&ready()&&outboundCopyRun(row)?.generation===run.generation;
        if(!current())return false;
        const entry=await drafts.readSelected(row);
        const snapshot=entry&&outboundCopyBody(entry,run.generation);
        if(!snapshot||!current())return false;
        const digest=await outboundCopyDigest(snapshot);
        if(!await drafts.sealCopy(entry,run.generation,digest,current)||!current())return false;
        downloadOutboundCopy(snapshot);
        return true;
      }}:{}),
    };
  }

  function matchingOutboundRun(entry) {
    const source=work.reference('outbound'),run=persistence.run(source);
    if(!source||source.recoveryOnly||!entry.run||run?.referenceId!==entry.run.referenceId||run.runId!==entry.run.runId)return null;
    if(entry.recoveryBinding&&(!source.organizationAdmission||
       archiveRecoveryBinding(source.organizationAdmission,'outbound')!==entry.recoveryBinding))return null;
    return run;
  }

  function outboundCopyRun(entry) {
    return !work.reference('outbound')?.organizationAdmission ? matchingOutboundRun(entry) : null;
  }

  function correctionEntry(row, show, canOpen) {
    const {scope}=row,attached=connectedRun(scope);
    return {
      id:row.key,label:scope.groupId,
      detail:[scope.box??l('Location 전체','Whole location'),row.legacy?l('이전 재검수','Earlier reinspection'):null]
        .filter(Boolean).join(' · '),
      savedAt:row.savedAt,progress:count(row.progress),state:row.expired?'expired':attached?'saved':'reconnect',
      resume:row.expired?undefined:(still=()=>true)=>{
        const ready=()=>still()&&canOpen()&&correctionRecoveryAuthority(scope.workflow)===row.recoveryBinding&&
          (!row.legacy||legacyConnected(scope));
        if(!ready())return false;
        const reference=attached?null:chooseRecoveryReference();
        return exclusive('resume',()=>openCorrection(row,show,ready,reference));
      },
    };
  }

  function matchingRun(scope) {
    const source=work.reference(scope.workflow),run=persistence.run(source);
    const location=source?.index.groups.get(scope.groupId);
    return !!location&&(scope.box===null||location.boxes.has(scope.box))&&
      run?.referenceId===scope.referenceId&&run.runId===scope.runId&&run.generation===scope.generation;
  }

  const connectedRun = scope => matchingRun(scope) && !work.reference(scope.workflow).recoveryOnly;
  function legacyConnected(scope) {
    if(!allowed()||scope.workspaceId!==workspaceId||!connectedRun(scope))return false;
    const source=work.reference(scope.workflow);
    return !source.organizationAdmission&&persistence.run(source)?.workbookId===scope.workbookId;
  }

  async function referenceFile(kind, file, ready) {
    if(!file||!ready())return null;
    const {index,admission}=await readReference(kind,file);
    const candidate={index,organizationAdmission:admission};
    referenceIdentity.associate(candidate,file,kind);
    const reference=await referenceIdentity.reference(candidate);
    return ready()?{index,file,reference,admission}:null;
  }

  function selectionCurrent(authorized) {
    const before=version();
    return ()=>authorized()&&before===version();
  }

  async function openInventory(row,show,authorized,fileSelection) {
    const ready=selectionCurrent(authorized);
    const {scope}=row,attached=matchingRun(scope);
    const record=await completions.currentInventoryCheckpoint(scope,row.revision);
    if(!record||record.recoveryBinding!==row.recoveryBinding||!ready())return false;
    let candidate,index=attached?work.reference('inventory').index:null;
    if(!index&&fileSelection){
      candidate=await referenceFile('inventory',await fileSelection,ready);
      if(candidate?.reference.referenceId!==scope.referenceId||candidate.reference.workbookId!==scope.workbookId)return false;
      if(row.recoveryBinding&&(!candidate.admission||archiveRecoveryBinding(candidate.admission)!==row.recoveryBinding))return false;
      index=candidate.index;
    }else if(!index&&record.reference)index=inventoryRecoveryIndex(scope,record.reference);
    const target=index?.groups.get(scope.groupId);
    if(!target||(scope.box!==null&&!target.boxes.has(scope.box))||!await canReplace()||!ready())return false;
    const current=await completions.currentInventoryCheckpoint(scope,record.revision);
    if(!current||!ready()||show('inventory')===false)return false;
    return applyInventory(target,scope,record.revision,candidate,!attached&&!candidate?index:null);
  }

  async function openOutbound(row,show,authorized,fileSelection) {
    const ready=selectionCurrent(authorized),entry=await drafts.readSelected(row);
    if(!entry||entry.recoveryBinding!==row.recoveryBinding||!ready())return false;
    const source=work.reference('outbound'),baseline=draftCarton(entry);
    let target=matchingOutboundRun(entry)?
      matchingDraftCarton(source?.index,entry.order,entry.box,baseline):null;
    let candidate;
    if(!target&&fileSelection){
      candidate=await referenceFile('outbound',await fileSelection,ready);
      if(!candidate||(entry.run&&candidate.reference.referenceId!==entry.run.referenceId))return false;
      if(row.recoveryBinding&&(!entry.run||!candidate.admission||
         archiveRecoveryBinding(candidate.admission,'outbound')!==row.recoveryBinding))return false;
      target=matchingDraftCarton(candidate.index,entry.order,entry.box,baseline);
      if(!target||(!entry.run&&JSON.stringify(captureCarton(target,entry.box))!==JSON.stringify(entry.rows)))return false;
    }
    const detached=!target&&entry.localRecovery===true&&!row.recoveryBinding;
    if(detached)target=baseline;
    if(entry.scopedReference&&target&&await outboundWorkingReferenceDigest(captureCarton(target,entry.box))!==entry.scopedReference.before)return false;
    if(!target||!await canReplace()||!ready())return false;
    const index=detached?{groups:new Map([[entry.order,target]]),boxes:new Map([[entry.box,new Set([entry.order])]])}:
      candidate?.index??source?.index;
    const probe=createCartonWork();
    probe.connect('outbound','',index);
    if(!probe.restoreDraft(target,entry.box,entry)||work.locked('outbound',target,entry.box))return false;
    if(work.outboundActionCapture(target,entry.box)&&drafts.workId(target,entry.box)!==entry.jobId)return false;
    const current=await drafts.readSelected({...row,revision:entry.revision});
    if(!current||current.recoveryBinding!==entry.recoveryBinding||!ready()||show('outbound')===false)return false;
    return applyOutbound(target,entry,candidate,detached?index:null);
  }

  async function openCorrection(row,show,authorized,fileSelection) {
    const {scope}=row,kind=scope.workflow,ready=selectionCurrent(authorized);
    const read=()=>row.legacy?reinspection.readLegacy(scope,legacyConnected):reinspection.read(scope,row.recoveryBinding);
    const saved=await read();
    if(!saved.draft||(row.revision&&saved.draft.revision!==row.revision)||
       saved.draft.savedAt<=Date.now()-completionRetentionMs||!ready())return false;
    const attached=connectedRun(scope);
    const candidate=!attached&&fileSelection ? await referenceFile(kind,await fileSelection,ready):null;
    if(!attached&&(candidate?.reference.referenceId!==scope.referenceId||candidate.reference.workbookId!==scope.workbookId))return false;
    if(candidate&&row.recoveryBinding&&archiveRecoveryBinding(candidate.admission,kind)!==row.recoveryBinding)return false;
    const target=(attached?work.reference(kind).index:candidate.index).groups.get(scope.groupId);
    if(!target||(scope.box!==null&&!target.boxes.has(scope.box))||!await canReplace()||!ready())return false;
    const current=await read();
    if(current.draft?.revision!==saved.draft.revision||!ready()||show(kind)===false)return false;
    return applyCorrection(target,scope,current.draft.revision,candidate);
  }

  async function restoreCopy(file, canOpen = () => true) {
    const ready = () => allowed() && canOpen();
    if (!ready()) return false;
    const outbound=await readOutboundCopy(file,workspaceId);
    if(outbound)return restoreOutbound(outbound,ready);
    const { scope, record } = await readInventoryCopy(file, workspaceId);
    if (!ready() || !await canReplace()) return false;
    const index = inventoryRecoveryIndex(scope, record.reference);
    const probe = createCartonWork();
    probe.connect('inventory', '', index);
    if (!probe.restoreInventoryCheckpoint(index.groups.get(scope.groupId), scope.box, record.events, record.managedInventory,record.reference)) return false;
    const ask = await askToConfirm(l('이 실사 작업 사본을 가져올까요?','Restore this inventory work copy?'));
    if (!ask || !ready() || !await canReplace() || !ready()) return false;
    const existing = await completions.currentInventoryCheckpoint(scope);
    if (existing) return existing.revision === record.revision &&
      JSON.stringify(existing.events) === JSON.stringify(record.events) &&
      JSON.stringify(existing.reference) === JSON.stringify(record.reference) &&
      JSON.stringify(existing.managedInventory) === JSON.stringify(record.managedInventory);
    // A file is editable input. When replacing a missing body, require the
    // same independently connected interpretation before accepting its rows.
    const source = work.reference('inventory');
    const connected = connectedRun(scope) ?
      captureInventoryWorkingReference(source.index.groups.get(scope.groupId),scope.box) : null;
    if(!connected)return false;
    if(record.managedInventory?.version===2){
      const transition=record.managedInventory.audit.find(action=>action.kind==='reclassify');
      if(!transition||await inventoryWorkingReferenceDigest(connected)!==transition.reference.before)return false;
    }else if(JSON.stringify(connected)!==JSON.stringify(record.reference))return false;
    if (!ready()) return false;
    return completions.restoreInventoryCheckpoint(scope, record);
  }

  async function restoreOutbound({entry,actions,runGeneration,digest},authorized) {
    const ready=()=>authorized()&&outboundCopyRun(entry)?.generation===runGeneration;
    if(!ready()||!await canReplace()||!ready())return false;
    const source=work.reference('outbound'),target=source.index.groups.get(entry.order);
    if(!target?.boxes.has(entry.box)||JSON.stringify(captureCarton(target,entry.box))!==JSON.stringify(entry.rows))return false;
    const ask=await askToConfirm(l('이 출고 작업 사본을 가져올까요?','Restore this outbound work copy?'));
    if(!ask||!ready()||!await canReplace()||!ready())return false;
    return drafts.restoreCopy(entry,actions,runGeneration,digest,ready);
  }

  return { list, restoreCopy };
}
