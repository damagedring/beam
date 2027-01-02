// @ts-check

import { correctionDraftKind, correctionDraftSummaryKind, correctionHeadKind, readEffectiveHead, correctionRecordKey, correctionScope, originalSummaryKey, validCorrectionHead } from './carton-completion-lineage.js';
import { createIndexedRecoveryStore } from './indexed-recovery.js';
import { completionDatabase, expiredReturnJournal, isDeliveryState, requiresDeliveryAdmission, writeCompletionDeliveries } from './completion-deliveries.js';
import { completionRetentionMs, completionSummary, decodeInspectionCompletion, defaultInspectionWorkspace, encodeInspectionCompletion, isCompletionSummary, savedInventoryMethod, scopedOutboundActionMatchesReference, scopedOutboundProgressMatchesArchive, scopedOutboundSummaryMatchesCompletion } from './inspection-completion-record.js';

import {decodeManagedInventoryState,managedInventoryComparisonMatches} from './managed-inventory-record.js';
import {inventoryWorkingReferenceDigest,managedInventoryReferenceMatchesArchive} from './inventory-working-reference.js';
import {outboundScopedReferenceProof} from './outbound-working-reference.js';
/** @param {any} row */
const isManagedCheckpoint=row=>[3,4].includes(row?.schemaVersion);
/** @param {any} state */
const overlayAction=state=>state?.version===2?state.audit.find((/** @type {any} */ a)=>a.kind==='reclassify'):null;
/** @param {any} state @param {any} reference */
async function overlayProof(state,reference){
 const action=overlayAction(state);
 return !!action&&await inventoryWorkingReferenceDigest(reference)===action.reference.after;
}
import { actionsPerPage, decodeInspectionActionPage, inspectionActionPageKey, isInspectionEvidence, validateActionCoverage, writeInspectionActionPages } from './inspection-action-history.js';
import { decodeInventoryCheckpoint, deleteInventoryCheckpoint, inventoryCheckpointExpired, inventoryCheckpointKey, inventoryCheckpointKind, inventoryCheckpointRetirementKey, inventoryCheckpointRetirementKind, inventoryCheckpointScope, inventoryCheckpointSummaryKey, inventoryCheckpointSummaryKind, readOppositeInventoryCheckpoint } from './inventory-checkpoint-record.js';

/** @typedef {(records: IDBObjectStore, done: (keys: Set<string>) => void) => void} ResolveLiveJournals */

export { completionRetentionMs };

/** @typedef {import('./inspection-completion-record.js').InspectionCompletionRepository} InspectionCompletionRepository */

/** @typedef {import('./inspection-completion-record.js').DraftRevision} DraftRevision */
/** @typedef {import('./inspection-completion-record.js').ScopedDraftRevision} ScopedDraftRevision */
/** @typedef {import('./inspection-completion-record.js').OutboundDraftDisposition} OutboundDraftDisposition */
/** @typedef {import('./inspection-completion-record.js').InspectionReference} InspectionReference */
/** @typedef {import('./inspection-completion-record.js').InspectionRun} InspectionRun */
/** @typedef {import('./inspection-completion-record.js').InspectionScope} InspectionScope */
/** @typedef {import('./inspection-completion-record.js').InspectionRead} InspectionRead */
/** @typedef {import('./inspection-completion-record.js').InspectionProgress} InspectionProgress */
/** @typedef {import('./inspection-completion-record.js').InspectionEvent} InspectionEvent */
/** @typedef {import('./inspection-completion-record.js').InventoryCheckpoint} InventoryCheckpoint */
/** @typedef {import('./inspection-completion-record.js').StoredInventoryCheckpoint} StoredInventoryCheckpoint */
/** @typedef {import('./inspection-completion-record.js').InventoryCheckpointSummary} InventoryCheckpointSummary */
/** @typedef {import('./inspection-completion-record.js').InspectionCompletion} InspectionCompletion */
/** @typedef {import('./inspection-completion-record.js').CompletionSummary} CompletionSummary */
/** @typedef {import('./inspection-completion-record.js').LegacyScope} LegacyScope */
/** @typedef {Record<string, unknown>} StoredValue */
/** @param {StoredValue} entry */
function isBlindReturnState(entry) {
  if (entry.kind === 'physical-return-count' || entry.kind === 'blind-return-lineage') return true;
  if (typeof entry.key !== 'string') return false;
  if (entry.version === 1 && entry.key.startsWith('physical-return-v1:')) return true;
  return ['beam-history-summary-v1','beam-history-summary-cursor-v1','beam-history-summary-pointer-v1']
    .some(type => String(entry.key).startsWith(JSON.stringify([type,'physical-returns']).slice(0,-1)+','));
}

/** @param {StoredValue} entry */
function isIntakeState(entry) {
  const key=entry.key;
  if(typeof key!=='string')return false;
  const scope='archive-intake:';
  const planPrefix=JSON.stringify(['intake-plan','["workspace-shipment","'+scope]).slice(0,-2);
  return key.startsWith('["workspace-shipment","'+scope)||key.startsWith('["workspace-event","'+scope)||
    key.startsWith(planPrefix)||['beam-history-summary-v1','beam-history-summary-cursor-v1','beam-history-summary-pointer-v1']
      .some(type=>key.startsWith(JSON.stringify([type,'intake:']).slice(0,-2)));
}

/** @typedef {(value: StoredValue) => boolean} ExpirationCheck */
/**
 * @typedef {{
 *   transact: <Result>(mode: 'readonly' | 'readwrite', run: (store: IDBObjectStore, finish: (result: Result) => void) => void) => Promise<Result>,
 *   readCurrent(key: string, expired: ExpirationCheck): Promise<unknown>,
 *   prune(expired: ExpirationCheck, resolveLive?: ResolveLiveJournals): Promise<void>,
 *   clear(): Promise<void>,
 * }} CompletionStorage
 */

/** @param {InspectionReference} reference */
const runKey = reference => JSON.stringify(['inspection-run', reference.workspaceId, reference.workflow, reference.referenceId]);
/** @param {string} type @param {InspectionRun} run */
const ownedByRun = (type, run) => [type, run.workspaceId, run.workflow, run.referenceId, run.runId];
/** @param {string} type @param {InspectionScope} scope */
const scopeKey = (type, scope) => JSON.stringify([...ownedByRun(type, scope), scope.groupId, scope.box]);
/** @param {string} key */
const migrationKey = key => JSON.stringify(['inspection-migrated', key]);
/** @param {string} workspaceId @param {DraftRevision} draft */
const draftReceiptKey = (workspaceId, draft) => JSON.stringify(['outbound-draft-completed', workspaceId, draft.revision]);
/** @template T @param {IDBRequest<T>} request @param {(result: T) => void} accept */
const apply = (request, accept) => { request.onsuccess = () => accept(request.result); };

/**
 * @param {{store?: CompletionStorage, activeReturnJournals?: ResolveLiveJournals, now?: () => number, newId?: () => string, keyRange?: (lower: string, upper: string) => IDBKeyRange}} [options]
 * @returns {InspectionCompletionRepository & {read(key: string): Promise<unknown>}}
 */
export function createInspectionCompletionStore({
  store = /** @type {CompletionStorage} */ (createIndexedRecoveryStore(undefined, completionDatabase)),
  activeReturnJournals,
  now = Date.now,
  newId = () => crypto.randomUUID(),
  keyRange = (lower, upper) => IDBKeyRange.bound(lower, upper),
} = {}) {
  /** @param {string[]} parts */
  function prefix(parts) {
    const lower = JSON.stringify(parts).slice(0, -1) + ',';
    return keyRange(lower, lower + '\uffff');
  }

  /** @returns {ExpirationCheck} */
  function expirationCheck() {
    const cutoff = now() - completionRetentionMs;
    return entry => {
      const timestamp = typeof entry.completedAt === 'string' ? Date.parse(entry.completedAt) : NaN;
      if (Number.isFinite(timestamp)) return timestamp <= cutoff;
      // A migrated legacy Blind completion retains its exact original v1
      // payload at the waybill key; it is evidence, not an orphaned carton.
      if (isBlindReturnState(entry)||isIntakeState(entry)) return false;
      return !entry.kind && entry.schemaVersion === undefined && !(typeof entry.key === 'string' && entry.key.startsWith('["v1",'));
    };
  }

  /** @param {InspectionReference} reference @param {boolean} allowLegacy @returns {InspectionRun} */
  function createRun(reference, allowLegacy) {
    const generation = newId();
    return {
      workspaceId: reference.workspaceId,
      workflow: reference.workflow,
      referenceId: reference.referenceId,
      workbookId: reference.workbookId,
      ...(reference.previousReferenceId ? { previousReferenceId: reference.previousReferenceId } : {}),
      runId: allowLegacy ? 'legacy:' + reference.referenceId : generation,
      generation,
      legacy: allowLegacy,
    };
  }

  // The active run pointer is created in one serialized read/write transaction.
  /** @param {InspectionReference} reference @returns {Promise<InspectionRun>} */
  function resume(reference) {
    const key = runKey(reference);
    return store.transact('readwrite', (records, finish) => {
      apply(records.get(key), existing => {
        if (existing) {
          if (existing.kind !== 'run' || !existing.run?.generation) throw Error('Unsupported inspection run');
          finish(existing.run);return;
        }
        const run = createRun(reference, reference.workspaceId === defaultInspectionWorkspace);
        records.add({ key, kind: 'run', run });
        finish(run);
      });
    });
  }

  /** @param {InspectionRun} previous @returns {Promise<InspectionRun | null>} */
  function startNewRun(previous) {
    const key = runKey(previous);
    return store.transact('readwrite', (records, finish) => {
      apply(records.get(key), existing => {
        if (existing?.run?.generation !== previous.generation) { finish(null); return; }
        const run = createRun(previous, false);
        const legacyGeneration = previous.legacy ? previous.generation : existing.legacyGeneration;
        const range = prefix(ownedByRun(correctionDraftKind, previous));
        apply(records.getAll(range), drafts => {
          if(drafts.some(row=>row.kind===correctionDraftKind&&row.generation===previous.generation&&row.savedAt>now()-completionRetentionMs)){
            finish(null);return;
          }
          const advance=()=>{records.put({ key, kind: 'run', run, legacyGeneration });finish(run);};
          if(previous.workflow!=='inventory'){advance();return;}
          apply(records.getAll(prefix([inventoryCheckpointKind,previous.workspaceId,previous.referenceId,previous.runId])),checkpoints=>{
            if(checkpoints.some(row=>isManagedCheckpoint(row)&&!inventoryCheckpointExpired(row,now()))){finish(null);return;}
            advance();
          });
        });
      });
    });
  }

  /** @param {InspectionScope} scope @returns {Promise<string[]>} */
  function legacyKeys(scope) {
    if (!scope.legacy) return Promise.resolve([]);
    return store.transact('readonly', (records, finish) => {
      apply(records.getAllKeys(prefix(['v1', scope.workflow, scope.workbookId, scope.groupId])), keys => finish(keys.filter(key => typeof key === 'string')));
    });
  }

  /** @param {IDBObjectStore} records @param {InspectionRun} run @param {ExpirationCheck} expired @param {(rows: CompletionSummary[]) => void} accept @param {string} [groupId] */
  function listSummaries(records, run, expired, accept, groupId) {
    const parts = ownedByRun('inspection-summary', run);
    if (groupId !== undefined) parts.push(groupId);
    const heads = ownedByRun(correctionHeadKind, run);
    if (groupId !== undefined) heads.push(groupId);
    apply(records.getAll(prefix(parts)), rows => {
      const original = new Map(rows.filter(isCompletionSummary).filter(row => !expired(row)).map(row => [row.key,row]));
      apply(records.getAll(prefix(heads)), corrections => {
        let count = corrections.length;
        if (!count) { accept([...original.values()]); return; }
        for (const head of corrections) {
          const scoped=correctionScope(head);
          if(scoped)original.delete(originalSummaryKey(scoped));
          const done = () => { if (--count === 0) accept([...original.values()]); };
          if (!scoped || !validCorrectionHead(head,scoped) || head.generation !== run.generation || expired(head)) { done(); continue; }
          apply(records.get(head.effectiveSummary), summary => {
            if (isCompletionSummary(summary) && summary.key === head.effectiveSummary && summary.groupId === scoped.groupId &&
                summary.box === scoped.box && summary.revision === head.revision && !expired(summary)) original.set(summary.key,summary);
            done();
          });
        }
      });
    });
  }

  /** @param {InspectionRun} run @returns {Promise<CompletionSummary[]>} */
  function summaries(run) {
    return store.transact('readonly', (records, finish) => listSummaries(records, run, expirationCheck(), finish));
  }

  /** @param {InspectionScope} scope @param {LegacyScope} candidate */
  function matchesLegacyReference(scope, candidate) {
    if (candidate.referenceId !== scope.referenceId) return false;
    try {
      const key = JSON.parse(candidate.key);
      return Array.isArray(key) && key.length === 6 && key[0] === 'v1' && key[1] === scope.workflow &&
        key[2] === scope.workbookId && key[3] === scope.groupId && key[4] === candidate.box &&
        typeof key[5] === 'string' && /^[0-9a-f]{64}$/.test(key[5]);
    } catch {
      return false;
    }
  }

  /** @param {IDBObjectStore} records @param {InspectionScope} scope @param {(entry: any, invalid?: boolean) => void} accept */
  function effectiveRecord(records, scope, accept) {
    readEffectiveHead(records, scope, (/** @type {any} */ head) => {
      if (head === undefined) { accept(null,true); return; }
      const key = head ? correctionRecordKey(scope,head.attempt) : scopeKey('inspection-record',scope);
      apply(records.get(key), entry => {
        if (head && (!entry || entry.revision !== head.revision)) { accept(null,true); return; }
        accept(entry);
      });
    });
  }

  /** @param {import('./inspection-completion-record.js').CompletionRecord} record */
  async function verifyScopedOutbound(record){
    const reference=record.scopedReference,evidence=record.evidence;
    if(!reference||!isInspectionEvidence(evidence)||evidence.version!==2||!await outboundScopedReferenceProof(reference))return false;
    const exactEvidence=/** @type {import('./inspection-action-history.js').InspectionEvidence} */ (evidence);
    /** @type {import('./inspection-action-history.js').InspectionAction[]|null} */
    const actions=await store.transact('readonly',(records,finish)=>{
      apply(records.get(record.key), current=>{
        if(!current||current.revision!==record.revision||JSON.stringify(current.evidence)!==JSON.stringify(evidence)||
          JSON.stringify(current.scopedReference)!==JSON.stringify(reference)||JSON.stringify(current.events)!==JSON.stringify(record.events)||
          JSON.stringify(current.archive)!==JSON.stringify(record.archive)){finish(null);return;}
        /** @type {import('./inspection-action-history.js').InspectionAction[]} */const collected=[];
        /** @param {number} page */
        function read(page){
          if(page>=Math.ceil(exactEvidence.count/actionsPerPage)){finish(collected);return;}
          const key=inspectionActionPageKey(record.key,record.revision,page);
          apply(records.get(key),raw=>{
            const decoded=decodeInspectionActionPage(raw,key,record.revision,exactEvidence,page);
            if(!decoded){finish(null);return;}collected.push(...decoded);read(page+1);
          });
        }
        const summaryKey=record.key.replace('"inspection-record"','"inspection-summary"');
        apply(records.get(summaryKey),summary=>{
          if(!scopedOutboundSummaryMatchesCompletion(summary,record)){finish(null);return;}
          read(0);
        });
      });
    });
    return !!actions&&validateActionCoverage(actions,evidence,record.events)&&scopedOutboundActionMatchesReference(reference,actions);
  }

  /** @param {InspectionScope} scope @param {LegacyScope[]} [candidates] @returns {ReturnType<InspectionCompletionRepository['readHistorical']>} */
  async function readHistorical(scope, candidates = []) {
    const expired = expirationCheck();
    const key = scopeKey('inspection-record', scope);
    /** @type {import('./inspection-completion-record.js').CompletionRecord|null} */
    const result=await store.transact('readonly', (records, finish) => {
      function readRecord() {
        effectiveRecord(records, scope, (record, invalid) => {
          if (invalid) { finish(null); return; }
          if (record) {
            finish(!expired(record) && decodeInspectionCompletion(record, scope.workflow).status === 'ready' ? record : null);
            return;
          }
          const candidate = scope.legacy && candidates.find(entry => entry.box === scope.box && matchesLegacyReference(scope, entry));
          if (!candidate) { finish(null); return; }
          apply(records.get(migrationKey(candidate.key)), marker => {
            if (marker) { finish(null); return; }
            apply(records.get(candidate.key), source => {
              if (!source || expired(source)) { finish(null); return; }
              const decoded = decodeInspectionCompletion(source, scope.workflow, candidate.eventPrefix);
              finish(decoded.status === 'ready' ? encodeInspectionCompletion(key, decoded.completion) : null);
            });
          });
        });
      }

      if (!scope.legacy) { readRecord(); return; }
      if (scope.workspaceId !== defaultInspectionWorkspace || scope.runId !== 'legacy:' + scope.referenceId) {
        finish(null);
        return;
      }
      apply(records.get(runKey(scope)), current => {
        // Switching runs preserves the legacy generation. Clearing the store
        // removes it, so an old scope cannot read a new generation's records.
        const generation = current?.run?.legacy ? current.run.generation : current?.legacyGeneration;
        if (generation === scope.generation) readRecord();
        else finish(null);
      });
    });
    if(result?.managedInventory?.version===2&&!await overlayProof(result.managedInventory,result.managedReference))return null;
    if(result?.scopedReference&&!await verifyScopedOutbound(result))return null;
    return result;
  }

  /** @param {IDBObjectStore} records @param {InspectionScope} scope @param {InspectionCompletion} completion @param {InspectionProgress} progress */
  function writeCompletion(records, scope, completion, progress) {
    const record = encodeInspectionCompletion(scopeKey('inspection-record', scope), completion);
    records.put(record);
    records.put(completionSummary(scopeKey('inspection-summary', scope), scope, completion, progress));
    return record;
  }

  /** @param {InspectionScope} scope @param {LegacyScope[]} [candidates] @param {(box: string | null, events: InspectionEvent[], previousInterpretation?: boolean) => InspectionProgress | null} [project] @returns {Promise<InspectionRead>} */
  async function inspect(scope, candidates = [], project = () => null) {
    const legacy = scope.legacy && scope.workspaceId === defaultInspectionWorkspace ?
      candidates.filter(candidate => matchesLegacyReference(scope, candidate)) : [];
    /** @type {InspectionRead} */
    const result=await store.transact('readwrite', (records, finish) => {
      const expired = expirationCheck();
      apply(records.get(runKey(scope)), current => {
        if (current?.run?.generation !== scope.generation) {
          finish({ record: null, summaries: [], issue: 'stale' });
          return;
        }
        let invalid = false, incompatible = false;
        // Re-read the legacy source here. A list of keys from before a clear is
        // only a set of candidates and cannot re-create missing records.
        /** @type {{ key: string, box: string | null, eventPrefix?: string }[]} */
        const candidates = [...legacy];
        /** @param {number} index */
        function migrate(index) {
          if (index >= candidates.length) {
            effectiveRecord(records, scope, (entry, headInvalid) => {
              if (headInvalid) invalid = true;
              const record = entry && !expired(entry) ? entry : null;
              if (record && decodeInspectionCompletion(record, scope.workflow).status !== 'ready') invalid = true;
              listSummaries(records, scope, expired, summaries => finish({
                record: invalid ? null : record, summaries: invalid ? summaries.filter(row => row.box !== scope.box) : summaries,
                issue: invalid ? 'invalid' : !record && incompatible ? 'legacy-interpretation' : null,
              }), scope.groupId);
            });
            return;
          }
          const candidate = candidates[index];
          const next = () => migrate(index + 1);
          const destination = { ...scope, box: candidate.box };
          const markerKey = migrationKey(candidate.key);
          apply(records.get(markerKey), marker => {
            if (marker) { next(); return; }
            apply(records.get(candidate.key), source => {
              if (!source || expired(source)) { next(); return; }
              const decoded = decodeInspectionCompletion(source, scope.workflow, candidate.eventPrefix);
              const previous = candidate.eventPrefix === undefined;
              // Scoped references are bound to the original run/scope and their
              // action pages, never migrated to a different interpretation.
              const progress = decoded.status === 'ready'&&!decoded.completion.scopedReference ? project(candidate.box, decoded.completion.events, previous) : null;
              if (!progress || decoded.status !== 'ready') {
                if (scope.box === candidate.box) {
                  if (previous) incompatible = true;
                  else invalid = true;
                }
                next();
                return;
              }
              apply(records.get(scopeKey('inspection-record', destination)), existing => {
                if (!existing || expired(existing)) {
                  writeCompletion(records, destination, decoded.completion, progress);
                  records.add({ key: markerKey, completedAt: decoded.completion.completedAt });
                }
                next();
              });
            });
          });
        }
        if (!scope.legacy || !scope.previousReferenceId) {
          migrate(0);
          return;
        }
        const previousReference = { ...scope, referenceId: scope.previousReferenceId };
        apply(records.get(runKey(previousReference)), pointer => {
          if (!pointer?.run || pointer.run.workbookId !== scope.workbookId) {
            migrate(0);
            return;
          }
          const previous = /** @type {InspectionRun} */ (pointer.run);
          listSummaries(records, previous, expired, summaries => {
            for (const summary of summaries) {
              candidates.push({
                key: scopeKey('inspection-record', { ...previous, groupId: scope.groupId, box: summary.box }),
                box: summary.box,
              });
            }
            migrate(0);
          }, scope.groupId);
        });
      });
    });
    if(result.record?.managedInventory?.version===2&&!await overlayProof(result.record.managedInventory,result.record.managedReference)||
       result.record?.scopedReference&&(!result.summaries.some(row=>scopedOutboundSummaryMatchesCompletion(row,result.record))||!await verifyScopedOutbound(result.record)))return {...result,record:null,issue:'invalid',summaries:result.summaries.filter(row=>row.box!==scope.box)};
    return result;
  }

  /** @param {InspectionScope} scope */
  async function readInventoryCheckpoint(scope) {
    const entry = await store.readCurrent(inventoryCheckpointKey(scope), row => inventoryCheckpointExpired(row, now()));
    const record=entry?decodeInventoryCheckpoint(scope,entry):null;
    if(record?.managedInventory?.version===2&&!await overlayProof(record.managedInventory,record.reference))throw Error('Invalid scoped reference digest');
    return record;
  }

  /** @param {InspectionScope} scope @param {string} [revision] @returns {Promise<StoredInventoryCheckpoint|null>} */
  async function currentInventoryCheckpoint(scope, revision) {
    /** @type {StoredInventoryCheckpoint|null} */
    const record=await store.transact('readonly', (records, finish) => {
      apply(records.get(runKey(scope)), pointer => {
        if (pointer?.run?.generation !== scope.generation || pointer.run.runId !== scope.runId ||
            pointer.run.workbookId !== scope.workbookId) { finish(null); return; }
        apply(records.get(inventoryCheckpointKey(scope)), entry => {
          if (!entry || inventoryCheckpointExpired(entry, now()) ||
              (revision !== undefined && entry.revision !== revision)) { finish(null); return; }
          try { finish(decodeInventoryCheckpoint(scope, entry)); }
          catch { records.transaction.abort(); }
        });
      });
    });
    if(record?.managedInventory?.version===2&&!await overlayProof(record.managedInventory,record.reference))throw Error('Invalid scoped reference digest');
    return record;
  }

  /** @param {string} workspaceId @param {{after?: string, limit?: number}} [page] */
  function listInventoryCheckpoints(workspaceId, { after, limit = 10 } = {}) {
    const validAfter = after && inventoryCheckpointScope(after)?.workspaceId === workspaceId ? after : null;
    const lower = JSON.stringify([inventoryCheckpointKind, workspaceId]).slice(0, -1) + ',';
    const cap = Math.min(50, Math.max(1, Math.trunc(limit) || 1));
    return store.transact('readonly', (records, finish) => {
      const cursor = records.openKeyCursor(keyRange(validAfter || lower, lower + '\uffff'));
      /** @type {InventoryCheckpointSummary[]} */
      const entries = [];
      const at = now();
      let last = validAfter;
      let visited = 0;
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) { finish({ entries, next: null }); return; }
        if (entries.length >= cap || visited >= cap * 8) { finish({ entries, next: last }); return; }
        if (typeof row.key !== 'string' || row.key === last) { row.continue(); return; }
        const key = last = row.key;
        visited++;
        const selected = inventoryCheckpointScope(key);
        if (!selected) { row.continue(); return; }
        const { groupId, box, runId } = selected;
        apply(records.get(runKey({ ...selected, workflow: 'inventory', workbookId: '' })), pointer => {
          const run = pointer?.run;
          if (run?.runId !== runId || !run.generation) { row.continue(); return; }
          const scope = { ...run, groupId, box };
          apply(records.get(inventoryCheckpointSummaryKey(scope)), summary => {
            if (summary?.kind === inventoryCheckpointSummaryKind && typeof summary.revision === 'string' &&
                Number.isFinite(summary.savedAt) && Number.isSafeInteger(summary.progress)) {
              entries.push({ key, scope, revision: summary.revision, savedAt: summary.savedAt,
                progress: summary.progress, expired: inventoryCheckpointExpired(summary, at),
                workingReference: summary.workingReference === true,
                recoveryBinding: typeof summary.recoveryBinding === 'string' ? summary.recoveryBinding : undefined });
            } else {
              // Legacy entries have no directory metadata. The scope key is
              // sufficient to offer a verified reconnect without opening the body.
              entries.push({ key, scope });
            }
            row.continue();
          });
        });
      };
    });
  }

  /** @param {InspectionScope} scope */
  function inventoryCheckpointMethodConflict(scope) {
    return store.transact('readonly', (records, finish) =>
      readOppositeInventoryCheckpoint(records, scope, keyRange, now(), finish));
  }

  /** @param {InspectionScope} scope @param {string|null} expected @param {InventoryCheckpoint|null} checkpoint @param {number} [copySavedAt] @param {string} [recoveryBinding] */
  async function writeInventoryCheckpoint(scope, expected, checkpoint, copySavedAt, recoveryBinding) {
    const managed=checkpoint?.managedInventory?decodeManagedInventoryState(checkpoint.managedInventory,checkpoint.events):null;
    if(checkpoint?.managedInventory&&!managed)return false;
    const overlay=overlayAction(managed?.managedInventory);
    if(overlay&&(recoveryBinding!==undefined||!await overlayProof(managed?.managedInventory,checkpoint?.reference)))return false;
    // Hash the old body before opening the transaction; the exact revision and
    // old reference are rebound inside the transaction, preventing a stale comparison.
    /** @type {any} */
    const observed=overlay&&expected?await store.readCurrent(inventoryCheckpointKey(scope),row=>inventoryCheckpointExpired(row,now())):null;
    const observedDigest=observed?.reference?await inventoryWorkingReferenceDigest(observed.reference):null;
    /** @type {string|undefined} */
    let managedDigest;
    if(managed){
      const bytes=new TextEncoder().encode(JSON.stringify(['beam-managed-inventory-checkpoint-v1',scope.workspaceId,scope.referenceId,
        scope.runId,scope.groupId,scope.box,checkpoint?.revision,checkpoint?.reference??null,managed.events,managed.managedInventory]));
      managedDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    return store.transact('readwrite', (records, finish) => {
      const key = inventoryCheckpointKey(scope);
      const at = now(), expired = expirationCheck();
      apply(records.get(runKey(scope)), pointer => {
        if (pointer?.run?.generation !== scope.generation || pointer?.run?.runId !== scope.runId ||
            pointer.run.workbookId !== scope.workbookId) { finish(false); return; }
        apply(records.get(key), entry => {
          const live = entry && !inventoryCheckpointExpired(entry, at);
          if ((live ? entry.revision : null) !== expected) { finish(false); return; }
          if(overlay&&copySavedAt===undefined&&(!live||!isManagedCheckpoint(entry))){finish(false);return;}
          if (live && entry.recoveryBinding && entry.recoveryBinding !== recoveryBinding) { finish(false); return; }
          if(live&&isManagedCheckpoint(entry)){
            const prior=decodeManagedInventoryState(entry.managedInventory,entry.events);
            const next=checkpoint?.managedInventory;
            if(!prior||!next||next.workId!==prior.managedInventory.workId||
              JSON.stringify(next.settings)!==JSON.stringify(prior.managedInventory.settings)||
              next.audit.length<prior.managedInventory.audit.length||
              prior.managedInventory.audit.some((action,i)=>JSON.stringify(action)!==JSON.stringify(next.audit[i]))){finish(false);return;}
            if(prior.managedInventory.version===2){
              if(next.version!==2||JSON.stringify(entry.reference)!==JSON.stringify(checkpoint.reference)){finish(false);return;}
            }else if(next.version===2){
              if(!prior.held||next.audit.length!==prior.managedInventory.audit.length+2||!observed||observed.revision!==entry.revision||
                 JSON.stringify(observed.reference)!==JSON.stringify(entry.reference)||observedDigest!==overlay?.reference.before){finish(false);return;}
            }
          }
          if (!checkpoint) {
            if (live) {
              deleteInventoryCheckpoint(records, scope);
              records.put({ key: inventoryCheckpointRetirementKey(scope), kind: inventoryCheckpointRetirementKind, savedAt: at });
            }
            finish(true);
            return;
          }
          if (copySavedAt !== undefined) {
            if (entry || copySavedAt <= at - completionRetentionMs) { finish(false); return; }
            apply(records.get(inventoryCheckpointRetirementKey(scope)), retirement => {
              if (retirement) { finish(false); return; }
              apply(records.get(inventoryCheckpointSummaryKey(scope)), summary => {
                if (summary && summary.revision !== checkpoint.revision || managed&&summary?.managedDigest!==managedDigest) { finish(false); return; }
                save();
              });
            });
          } else save();
        });
      });
      function save() {
        if (!checkpoint) { finish(false); return; }
        effectiveRecord(records, scope, (completed, invalid) => {
          if (invalid || (completed && !expired(completed))) { finish(false); return; }
          listSummaries(records, scope, expired, entries => {
            const method = savedInventoryMethod(entries);
            if (method && method !== (scope.box === null ? 'whole' : 'box')) { finish(false); return; }
            readOppositeInventoryCheckpoint(records, scope, keyRange, at, (/** @type {boolean} */ conflict) => {
              if (conflict) { finish(false); return; }
              const { reference, revision, events,managedInventory } = checkpoint;
              if(managedInventory&&!decodeManagedInventoryState(managedInventory,events)){finish(false);return;}
              const savedAt = copySavedAt ?? at;
              records.put({ key, kind: inventoryCheckpointKind, schemaVersion: managedInventory?.version===2?4:managedInventory?3:reference?2:1, savedAt, revision, events,
                ...(managedInventory?{managedInventory}:{}),
                ...(reference ? { reference } : {}), ...(recoveryBinding ? { recoveryBinding } : {}) });
              records.put({ key: inventoryCheckpointSummaryKey(scope), kind: inventoryCheckpointSummaryKind,
                revision, savedAt, progress: events.length, workingReference: !!reference,
                ...(managedDigest?{managedDigest}:{}),
                ...(recoveryBinding ? { recoveryBinding } : {}) });
              finish(true);
            });
          }, scope.groupId);
        });
      }
    });
  }

  /** @param {InspectionScope} scope @param {StoredInventoryCheckpoint} checkpoint */
  function restoreInventoryCheckpoint(scope, checkpoint) {
    return writeInventoryCheckpoint(scope, null, checkpoint, checkpoint.savedAt);
  }

  /** @param {InspectionScope} scope @param {string|null} expected @param {InventoryCheckpoint|null} checkpoint @param {string} [recoveryBinding] */
  function saveInventoryCheckpoint(scope, expected, checkpoint, recoveryBinding) {
    return writeInventoryCheckpoint(scope, expected, checkpoint, undefined, recoveryBinding);
  }

  /** @param {InspectionScope} scope @param {InspectionCompletion} completion @param {InspectionProgress} progress @param {import('./completion-deliveries.js').DeliveryEntry[]} [deliveries] @param {import('./inspection-action-history.js').CapturedInspectionEvidence} [capture] @returns {ReturnType<InspectionCompletionRepository['commit']>} */
  async function commit(scope, completion, progress, deliveries=[], capture) {
    if(completion.managedInventory?.version===2&&(!await overlayProof(completion.managedInventory,completion.managedReference)||!managedInventoryReferenceMatchesArchive(completion.managedReference,completion.archive)))return Promise.reject(Error('Invalid scoped reference evidence'));
    if(completion.managedInventory&&(scope.workflow!=='inventory'||!decodeManagedInventoryState(completion.managedInventory,completion.events,{completed:true})||!managedInventoryComparisonMatches(completion.archive,completion.events,completion.outcome)))
      return Promise.reject(Error('Invalid managed Inventory evidence'));
    const scoped=completion.scopedReference;
    if(scoped&&(!capture||capture.evidence.version!==2||capture.evidence.partial||capture.evidence.capped||
       !completion.drafts?.length||requiresDeliveryAdmission(deliveries)||!scopedOutboundProgressMatchesArchive(completion.archive,progress)||
       decodeInspectionCompletion(encodeInspectionCompletion(scopeKey('inspection-record',scope),{...completion,evidence:capture.evidence}),scope.workflow).status!=='ready'||
       !await outboundScopedReferenceProof(scoped)||!scopedOutboundActionMatchesReference(scoped,capture.actions))||
       !scoped&&capture?.evidence.version===2)return Promise.reject(Error('Invalid scoped Outbound evidence'));
    if (capture && (scope.workflow !== 'outbound' || !isInspectionEvidence(capture.evidence) ||
        !validateActionCoverage(capture.actions, capture.evidence, completion.events))) {
      return Promise.reject(Error('Invalid inspection action evidence'));
    }
    return store.transact('readwrite', (records, finish) => {
      const expired = expirationCheck();
      apply(records.get(runKey(scope)), current => {
        if (current?.run?.generation !== scope.generation || scoped&&(current.run.runId!==scope.runId||current.run.workbookId!==scope.workbookId)) { finish('stale'); return; }
        effectiveRecord(records, scope, (existing, invalid) => {
          if (invalid || (existing && !expired(existing))) { finish('scope-conflict'); return; }
          listSummaries(records, scope, expired, entries => {
            const method = scope.workflow === 'inventory' ? savedInventoryMethod(entries) : null;
            if (method && method !== (scope.box === null ? 'whole' : 'box')) { finish('method-conflict'); return; }
            const persist = () => writeCompletionDeliveries(records,deliveries,enrolled=>{
              if(!enrolled&&requiresDeliveryAdmission(deliveries)){finish('delivery-full');return;}
              if (capture) {
                const accepted = writeCompletion(records, scope, { ...completion, evidence:capture.evidence }, progress);
                writeInspectionActionPages(records, accepted.key, accepted.revision, accepted.completedAt, capture);
              } else writeCompletion(records, scope, completion, progress);
              if (scope.workflow === 'outbound') writeDraftReceipts(records, scope, completion.drafts || []);
              else deleteInventoryCheckpoint(records, scope);
              finish(enrolled?'saved':'saved-without-delivery');
            });
            if (scope.workflow !== 'inventory') { persist(); return; }
            apply(records.get(inventoryCheckpointKey(scope)), draft => {
              const revision = draft && !inventoryCheckpointExpired(draft, now()) ? draft.revision : null;
              if (revision !== (completion.inventoryRevision ?? null)) { finish('stale'); return; }
              if(!!completion.managedInventory!==!!(revision&&isManagedCheckpoint(draft))){finish('stale');return;}
              if(completion.managedInventory){
                const prior=decodeManagedInventoryState(draft.managedInventory,draft.events),next=completion.managedInventory;
                if(!prior||prior.held||prior.managedInventory.version!==next.version||
                   next.version===2&&JSON.stringify(draft.reference)!==JSON.stringify(completion.managedReference)||prior.managedInventory.workId!==next.workId||
                   JSON.stringify(prior.events)!==JSON.stringify(completion.events)||
                   JSON.stringify(prior.managedInventory.settings)!==JSON.stringify(next.settings)||
                   prior.managedInventory.innerNext!==next.innerNext||
                   next.audit.length!==prior.managedInventory.audit.length+Number(!!prior.managedInventory.innerOpen)||
                   prior.managedInventory.audit.some((action,i)=>JSON.stringify(action)!==JSON.stringify(next.audit[i]))){finish('stale');return;}
              }
              if (revision&&draft.recoveryBinding&&!deliveries.some(entry=>
                entry.route.provider==='archive-inbox'&&entry.route.generation===draft.recoveryBinding)) {
                finish('archive-unavailable');return;
              }
              readOppositeInventoryCheckpoint(records, scope, keyRange, now(), (/** @type {boolean} */ conflict) => {
                if (conflict) finish('method-conflict');
                else persist();
              });
            });
          }, scope.groupId);
        });
      });
    });
  }

  /** @param {IDBObjectStore} records @param {InspectionScope} scope @param {DraftRevision[]} drafts */
  function writeDraftReceipts(records, scope, drafts) {
    for (const draft of drafts) {
      records.put({ key: draftReceiptKey(scope.workspaceId, draft), kind: 'draft-receipt' });
    }
  }

  /**
   * Bind another tab's already-proven equivalent draft to the exact completion
   * revision before requesting its separate checkpoint deletion.
   * @param {InspectionScope} scope
   * @param {string} revision
   * @param {DraftRevision[]} drafts
   * @returns {Promise<boolean>}
   */
  function associateFinishedDrafts(scope, revision, drafts) {
    if (scope.workflow !== 'outbound') return Promise.resolve(false);
    if (!drafts.length) return Promise.resolve(true);
    return store.transact('readwrite', (records, finish) => {
      apply(records.get(runKey(scope)), current => {
        if (current?.run?.generation !== scope.generation) { finish(false); return; }
        apply(records.get(scopeKey('inspection-record', scope)), saved => {
          if (saved?.revision !== revision || expirationCheck()(saved)) { finish(false); return; }
          writeDraftReceipts(records, scope, drafts);
          finish(true);
        });
      });
    });
  }

  /**
   * @param {string} workspaceId
   * @param {ScopedDraftRevision[]} drafts
   * @param {{requireCurrent?: boolean}} [options]
   * @returns {Promise<OutboundDraftDisposition>}
   */
  function outboundDraftDisposition(workspaceId, drafts, {requireCurrent=false}={}) {
    /** @type {OutboundDraftDisposition} */
    const disposition = { completed: new Set(), retired: new Set() };
    if (!drafts.length) return Promise.resolve(disposition);
    return store.transact('readonly', (records, finish) => {
      let remaining = drafts.length;
      function next() {
        if (--remaining === 0) finish(disposition);
      }
      for (const draft of drafts) {
        apply(records.get(draftReceiptKey(workspaceId, draft)), receipt => {
          if (receipt?.kind === 'draft-receipt') {
            disposition.completed.add(draft.revision);
            next();
          } else if (draft.run) {
            const draftRun = draft.run;
            const key = runKey({ workspaceId, workflow:'outbound', referenceId:draftRun.referenceId, workbookId:'' });
            apply(records.get(key), pointer => {
              if ((pointer?.run && pointer.run.runId !== draftRun.runId) ||
                  (requireCurrent && (!pointer?.run || pointer.run.generation !== draftRun.generation))) disposition.retired.add(draft.revision);
              next();
            });
          } else next();
        });
      }
    });
  }

  /** @param {string} workspaceId @param {DraftRevision} draft @returns {Promise<void>} */
  function acknowledgeDraftCleanup(workspaceId, draft) {
    return store.transact('readwrite', (records, finish) => {
      records.delete(draftReceiptKey(workspaceId, draft));
      finish(undefined);
    });
  }

  function clear() {
    return store.transact('readwrite', (records, finish) => {
      const at = now();
      apply(records.getAll(prefix([correctionDraftKind])), drafts => {
       if(drafts.some(row=>row.kind===correctionDraftKind&&row.savedAt>at-completionRetentionMs)){
        records.transaction.abort();return;
       }
       clearCompletions();
      });
      function clearCompletions(){
       const request = records.openCursor();
       request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(undefined); return; }
        const entry = cursor.value;
        if (entry.kind === 'draft-receipt' || entry.kind === inventoryCheckpointKind || entry.kind === inventoryCheckpointSummaryKind ||
            entry.kind === inventoryCheckpointRetirementKind || isDeliveryState(entry) || isBlindReturnState(entry) || isIntakeState(entry)) {
          cursor.continue(); return;
        }
        const run = entry.kind === 'run' ? entry.run : null;
        if (run?.workflow !== 'inventory') { cursor.delete(); cursor.continue(); return; }
        // Preserve a draft's durable scope but invalidate an old tab's pending completion.
        const drafts = records.openCursor(prefix([inventoryCheckpointKind, run.workspaceId, run.referenceId, run.runId]));
        drafts.onsuccess = () => {
          const draft = drafts.result;
          if (draft && inventoryCheckpointExpired(draft.value, at)) { draft.continue(); return; }
          if (draft) cursor.update({ ...entry, run: { ...run, generation: newId() } });
          else cursor.delete();
          cursor.continue();
        };
       };
      }
    });
  }

  return {
    enableCapture: () => store.transact('readonly',(_records,finish)=>finish(undefined)),
    resume, startNewRun, legacyKeys, inspect, summaries, readHistorical, commit, outboundDraftDisposition,
    associateFinishedDrafts, acknowledgeDraftCleanup,
    readInventoryCheckpoint, currentInventoryCheckpoint, listInventoryCheckpoints, restoreInventoryCheckpoint,
    saveInventoryCheckpoint, inventoryCheckpointMethodConflict,
    read: key => store.readCurrent(key, expirationCheck()),
    prune: () => {
      const expired=expirationCheck(),at=now();
      return store.prune(entry=>expiredReturnJournal(entry,at)||inventoryCheckpointExpired(entry,at)||
        ([correctionDraftKind,correctionDraftSummaryKind].includes(String(entry.kind))&&
          typeof entry.savedAt==='number'&&entry.savedAt<=at-completionRetentionMs)||expired(entry),activeReturnJournals);
    },
    clear,
  };
}
