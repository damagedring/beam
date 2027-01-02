import {
  createReturnLineage, finishReturnCorrection, openReturnCorrection,
  returnLineageKey, saveReturnCorrection, validLineage,
} from './reinspection-lineage.js';
import {expiredReturnJournal, returnKey} from '../../platform/completion-deliveries.js';

const kind = 'return-reinspection-lineage';
const validCheckpoint = entry => entry && typeof entry.key === 'string' && !!entry.key &&
  typeof entry.revision === 'string' && !!entry.revision && typeof entry.text === 'string';

// The linked checkpoint is always the *published* projection. A draft's
// editable events live only in the companion record so generic readers never
// see their quantities as completed work.
function effectiveCheckpoint(entry, lineage) {
  try {
    const body = JSON.parse(entry.text);
    const envelope = body?.envelope;
    const { scope } = lineage, { batch, receipt, reference } = scope;
    if (body?.format !== 'beam-return-recovery' || body.version !== 2 ||
      body.workspaceId !== scope.workspace || body.source !== 'asn-baseline' ||
      envelope?.format !== 'logistics-work-delta' || envelope.version !== 1 ||
      envelope.reference?.root !== reference) return false;
    const work = envelope.work;
    const matches = [work, ...(work?.workSheets || [])].filter(sheet => sheet?.currentBatch === batch);
    if (matches.length !== 1) return false;
    const committed = lineage.history.at(-1), sheet = matches[0];
    const fromCheckpoint = sheet.scans?.filter(event => event.batch === batch && event.receipt === receipt);
    const confirmations = sheet.confirmations?.filter(record => record.batch === batch && record.receipt === receipt);
    const pending = sheet.pending?.filter(event => event.batch === batch);
    return confirmations?.length === 1 && pending?.length === 0 &&
      ['signature', 'at', 'outcome', 'originalBatch'].every(key => confirmations[0][key] === committed.completion[key]) &&
      JSON.stringify(fromCheckpoint) === JSON.stringify(committed.events) && {body,sheet,saved:confirmations[0]};
  } catch { return false; }
}

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const journal = 'return-completion-journal';
const headKey = scope => returnKey({workspaceId:scope.workspace,runId:scope.batch,receipt:scope.receipt});
const receiptIdentity = ({summaryAck,archiveAck,binding,hash}) => ({summaryAck,archiveAck,binding,hash});

// All inputs are from the same transaction during pruning and mutation. The
// async blob and signature checks happen on load, before entering IndexedDB.
export function linkedParent(owner, entry, head, proof) {
  try {
    const {lineage,proofKey} = entry;
    const {scope,draft,revision,history} = lineage;
    const {workspace,batch,receipt,reference} = scope;
    const pointer = owner.correction;
    if (!validCheckpoint(owner) || owner.kind !== 'returns-recovery' ||
      owner.key !== JSON.stringify(['returns-recovery',workspace]) ||
      entry.kind !== kind || entry.key !== returnLineageKey(scope) || !validLineage(lineage) ||
      (draft ? pointer?.key !== entry.key || pointer.revision !== revision || revision < 1 :
        pointer || expiredReturnJournal(proof,Date.now()))) return false;
    const effective = effectiveCheckpoint(owner,lineage);
    if (!effective) return false;
    const {completion} = history.at(-1);
    const {binding,packed,summaryAck,archiveAck} = proof;
    const event = JSON.parse(proof.summary);
    const [organization] = JSON.parse(binding.destination);
    const grant = archiveAck.binding;
    const {body,sheet,saved} = effective;
    const baseline = {assignment:sheet.assignment??'',rows:body.rows.filter(row=>row.receipt===receipt)};
    return head.kind===journal && head.key===headKey(scope) && head.at===completion.at &&
      head.proofKey===proofKey && proof.kind===journal && proof.key===proofKey &&
      proofKey===JSON.stringify(['return-proof',proof.revision]) && proof.at===completion.at &&
      binding.workspace===workspace && same(proof.baseline,baseline) && baseline.rows.length>0 &&
      same(saved.archive,completion.archive) && completion.archive.reference===reference &&
      proof.archive===JSON.stringify({version:1,record:completion.archive}) &&
      event.id===proof.revision && event.runId===batch && event.work===receipt &&
      event.workflow==='return' && event.reference===reference && event.at===completion.at &&
      event.outcome===completion.outcome && same(event.profile,binding.profile) &&
      summaryAck.id===proof.revision && summaryAck.fileId===JSON.parse(binding.destination)[5] &&
      packed.workflow==='returns' && packed.revision===completion.archive.revisionId &&
      binding.inbox===JSON.stringify([organization,grant.scope,grant.actor,grant.inbox,grant.destination]) &&
      same(grant.profile,binding.profile) && grant.workflows.includes('returns') &&
      archiveAck.id===proof.revision && archiveAck.workflow===packed.workflow &&
      archiveAck.revision===packed.revision && archiveAck.digest===packed.digest &&
      archiveAck.size===packed.body.size && Number.isFinite(Date.parse(archiveAck.receivedAt)) &&
      // Drafts opened before receipt snapshots already carry the proof key.
      (!Object.hasOwn(entry,'receipts') || same(entry.receipts,receiptIdentity(proof)));
  } catch { return false; }
}

function readParent(records, scope, entry, accept) {
  const head = records.get(headKey(scope));
  head.onsuccess = () => {
    const proof = records.get(entry.proofKey);
    proof.onsuccess = () => accept(head.result,proof.result);
  };
}

// Resolve pointers before sweeping either journal key. The write transaction
// serializes this decision with opening, saving and finishing a correction.
export function activeReturnJournals(records, done) {
  const live = new Set();
  const prefix = '["returns-recovery",';
  const scan = records.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
  scan.onsuccess = () => {
    const cursor = scan.result;
    if (!cursor) { done(live); return; }
    const owner = cursor.value, key = owner.correction?.key;
    if (owner.kind!=='returns-recovery' || typeof key!=='string') { cursor.continue(); return; }
    const source = records.get(key);
    source.onsuccess = () => {
      const entry = source.result;
      if (!entry?.lineage?.draft || typeof entry.proofKey!=='string' ||
        returnLineageKey(entry.lineage.scope)!==key) { cursor.continue(); return; }
      readParent(records,entry.lineage.scope,entry,(head,proof)=>{
        if (linkedParent(owner,entry,head,proof)) {
          live.add(head.key);
          live.add(proof.key);
        }
        cursor.continue();
      });
    };
  };
}

// The caller supplies the same Returns recovery store and an independently
// prepared, validated checkpoint for the proposed state, never a second store.
export function createReturnReinspectionStorage(store) {
  function read(scope) {
    const key = returnLineageKey(scope);
    return key ? store.read(key) : Promise.resolve(null);
  }

  function mutate(action, request) {
    const { scope, checkpoint, checkpointOwnerRevision, expected, snapshot, pending, options, events, completion } = request;
    const key = returnLineageKey(scope);
    if (!key || !validCheckpoint(checkpoint) || key === checkpoint.key ||
      typeof checkpointOwnerRevision !== 'string' || checkpointOwnerRevision === checkpoint.revision) {
      return Promise.resolve({ status: 'invalid' });
    }
    return store.transact('readwrite', (records, finish) => {
      const owner = records.get(checkpoint.key);
      owner.onsuccess = () => {
        if (owner.result?.revision !== checkpointOwnerRevision) { finish({ status: 'stale-checkpoint' }); return; }
        const pointer = owner.result.correction;
        if (pointer && pointer.key !== key) { finish({ status: 'different-active-lineage' }); return; }
        const existing = records.get(key);
        existing.onsuccess = () => {
          const entry = existing.result;
          if ((!entry && pointer) || (entry && (entry.kind !== kind || !entry.lineage ||
            (pointer ? entry.lineage.revision !== pointer.revision : !!entry.lineage.draft)))) { finish({ status: 'invalid' }); return; }
          if (!entry && action !== 'open') { finish({ status: 'stale' }); return; }
          let lineage = entry?.lineage, decision = expected;
          if (!lineage) {
            if (expected?.revision !== null || expected?.predecessor !== snapshot?.id) {
              finish({ status: 'stale' }); return;
            }
            const initial = createReturnLineage(scope, snapshot, pending);
            if (initial.status !== 'created') { finish({ status: initial.status }); return; }
            lineage = initial.lineage;
            decision = { scope, revision: 0, predecessor: snapshot.id };
          }
          if ((request.access&&owner.result.text!==request.previousText)||!effectiveCheckpoint(owner.result, lineage)) {
            finish({ status: 'invalid-effective-baseline' }); return;
          }
          const result = action === 'open' ? openReturnCorrection(lineage, decision, options)
            : action === 'save' ? saveReturnCorrection(lineage, decision, events)
              : finishReturnCorrection(lineage, decision, completion);
          if (['opened', 'saved', 'finished'].includes(result.status)) {
            if (!effectiveCheckpoint(checkpoint, result.lineage)) {
              finish({ status: 'invalid-effective-checkpoint' }); return;
            }
            const publish=(ok,proofKey=entry?.proofKey)=>{
              if(!ok){finish({status:'capacity'});return;}
              const receipts = request.access && result.lineage.draft ? receiptIdentity(request.parent) : null;
              records.put({key,kind,lineage:result.lineage,...(proofKey?{proofKey}:{}),...(receipts?{receipts}:{})});
              const { correction: _prior, ...clean } = checkpoint;
              records.put(result.status === 'finished' ? clean : { ...clean, correction: { key, revision: result.lineage.revision } });
              finish(result);
            };
            if(request.access||entry?.proofKey){
              if(!request.access?.current()||!entry?.proofKey||entry.proofKey!==request.parent?.key||
                checkpoint.key!==request.access.key||checkpoint.kind!=='returns-recovery'){
                finish({status:'stale'});return;
              }
              readParent(records,scope,entry,(head,proof)=>{
                if(!request.access.current() || !linkedParent(owner.result,entry,head,proof) ||
                  !same(proof.binding,request.access.binding) || proof.summary!==request.parent.summary ||
                  proof.archive!==request.parent.archive || !same(receiptIdentity(proof),receiptIdentity(request.parent))){
                  finish({status:'stale'});return;
                }
                if(action==='finish')request.enroll(records,publish);
                else publish(true);
              });
              return;
            }
            publish(true);return;
          }
          finish(result);
        };
      };
    });
  }

  // Normal work edits can keep saving while a correction for another ASN
  // waits, but cannot overwrite that ASN's published evidence or unlink it.
  async function writePublishedCheckpoint(checkpoint, expectedRevision) {
    if (!validCheckpoint(checkpoint)) return false;
    const known = await store.read(checkpoint.key);
    if (!known?.correction) return store.write(checkpoint, expectedRevision);
    return store.transact('readwrite', (records, finish) => {
      const owner = records.get(checkpoint.key);
      owner.onsuccess = () => {
        const current = owner.result, pointer = current?.correction;
        if (!pointer || current.revision !== expectedRevision) { finish(false); return; }
        const source = records.get(pointer.key);
        source.onsuccess = () => {
          const saved = source.result;
          if (saved?.kind !== kind || saved.lineage?.revision !== pointer.revision ||
            !effectiveCheckpoint(checkpoint, saved.lineage)) { finish(false); return; }
          records.put({ ...checkpoint, ...(current.kind?{kind:current.kind}:{}), correction: pointer });
          finish(true);
        };
      };
    });
  }

  return {
    read, writePublishedCheckpoint,
    open: request => mutate('open', request),
    save: request => mutate('save', request),
    finish: request => mutate('finish', request),
  };
}
