import {
  createReturnLineage, finishReturnCorrection, openReturnCorrection,
  returnLineageKey, saveReturnCorrection,
} from './reinspection-lineage.js';

const kind = 'return-reinspection-lineage';
const validCheckpoint = entry => entry && typeof entry.key === 'string' && !!entry.key &&
  typeof entry.revision === 'string' && !!entry.revision && typeof entry.text === 'string';

// The linked checkpoint is always the *published* projection. A draft's
// editable events live only in the companion record so generic readers never
// see their quantities as completed work.
function matchesEffectiveCheckpoint(entry, lineage) {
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
      JSON.stringify(fromCheckpoint) === JSON.stringify(committed.events);
  } catch { return false; }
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
          if ((request.access&&owner.result.text!==request.previousText)||!matchesEffectiveCheckpoint(owner.result, lineage)) {
            finish({ status: 'invalid-effective-baseline' }); return;
          }
          const result = action === 'open' ? openReturnCorrection(lineage, decision, options)
            : action === 'save' ? saveReturnCorrection(lineage, decision, events)
              : finishReturnCorrection(lineage, decision, completion);
          if (['opened', 'saved', 'finished'].includes(result.status)) {
            if (!matchesEffectiveCheckpoint(checkpoint, result.lineage)) {
              finish({ status: 'invalid-effective-checkpoint' }); return;
            }
            const publish=(ok,proofKey=entry?.proofKey)=>{
              if(!ok){finish({status:'capacity'});return;}
              records.put({key,kind,lineage:result.lineage,...(proofKey?{proofKey}:{})});
              const { correction: _prior, ...clean } = checkpoint;
              records.put(result.status === 'finished' ? clean : { ...clean, correction: { key, revision: result.lineage.revision } });
              finish(result);
            };
            if(request.access||entry?.proofKey){
              if(!request.access?.current()||!entry?.proofKey||entry.proofKey!==request.parent?.key){
                finish({status:'stale'});return;
              }
              const proof=records.get(entry.proofKey);
              proof.onsuccess=()=>{
                if(!request.access.current()||!proof.result||proof.result.archive!==request.parent.archive||
                  proof.result.summary!==request.parent.summary||proof.result.hash!==request.parent.hash||
                  proof.result.packed?.digest!==request.parent.packed.digest||
                  JSON.stringify(proof.result.binding)!==JSON.stringify(request.access.binding)||
                  !proof.result.summaryAck||!proof.result.archiveAck){
                  finish({status:'stale'});return;
                }
                if(action==='finish')request.enroll(records,publish);
                else publish(true);
              };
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
            !matchesEffectiveCheckpoint(checkpoint, saved.lineage)) { finish(false); return; }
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
