// @ts-check
import {decodeManagedInventoryState,managedInventoryComparisonMatches} from './managed-inventory-record.js';
import {decodeInventoryWorkingReference,managedInventoryReferenceMatchesArchive} from './inventory-working-reference.js';
import { validInventoryObservation } from './inventory-observation.js';

/** @typedef {'outbound' | 'inventory'} InspectionWorkflow */
/** @typedef {{workspaceId: string, workflow: InspectionWorkflow, referenceId: string, workbookId: string, previousReferenceId?: string}} InspectionReference */
/** @typedef {InspectionReference & {runId: string, generation: string, legacy: boolean}} InspectionRun */
/** @typedef {InspectionRun & {groupId: string, box: string | null}} InspectionScope */
/** @typedef {{version: 1, rows: {sku: string, barcode: string, name: string, brand: string, qty: number}[]}} InventoryWorkingReference */
/** @typedef {NonNullable<ReturnType<typeof decodeManagedInventoryState>>['managedInventory']} ManagedInventoryState */
/** @typedef {{revision: string, managedInventory?: ManagedInventoryState, events: InspectionEvent[], reference?: InventoryWorkingReference | null, recoveryBinding?: string}} InventoryCheckpoint */
/** @typedef {InventoryCheckpoint & {savedAt: number}} StoredInventoryCheckpoint */
/** @typedef {{key: string, scope: InspectionScope, revision?: string, savedAt?: number, progress?: number, expired?: boolean, workingReference?: boolean, recoveryBinding?: string}} InventoryCheckpointSummary */
/** @typedef {{sku: string, barcode: string, name: string, brand?: string, known: boolean}} CapturedProduct */
/** @typedef {{method:'field'|'camera'|'paste',recordedAt:number,physicalAt:number|null,importId:string|null,importRow:number|null,timeZone:string,result:'accepted'|'excess'|'unexpected',product:{sku:string,barcode:string,name:string}|null}} InventoryObservation */
/** @typedef {{id: string, value: string, at: number, unit: 'each' | 'case', caseUnitsOverride?: number, recordedCaseQuantity?: number, innerBox?: number, product?: CapturedProduct, observation?: InventoryObservation}} InspectionEvent */
/** @typedef {{covered: number, excess: number, unverified: number}} InspectionProgress */
/** @typedef {{key: string, revision: string}} DraftRevision */
/** @typedef {DraftRevision & {run?: {referenceId: string, runId: string, generation?: string}}} ScopedDraftRevision */
/** @typedef {{completed: Set<string>, retired: Set<string>}} OutboundDraftDisposition */
/** @typedef {{id: string, revision: string, completedAt: string, outcome: 'matched' | 'difference', events: InspectionEvent[], managedInventory?: ManagedInventoryState, managedReference?: InventoryWorkingReference, archive?: ReturnType<typeof import('./inspection-history.js').captureInspectionHistory>, snapshotStatus?: 'omitted' | 'invalid' | 'clipped', evidence?: import('./inspection-action-history.js').InspectionEvidence, drafts?: DraftRevision[], inventoryRevision?: string | null}} InspectionCompletion */
/** @typedef {InspectionCompletion & {schemaVersion: 2 | 3 | 4, key: string, status: 'complete'}} CompletionRecord */
/** @typedef {{schemaVersion: 2, key: string, groupId: string, box: string | null, revision: string, completedAt: string, progress: InspectionProgress, external?: string, evidence?: import('./inspection-action-history.js').InspectionEvidence}} CompletionSummary */
/** @typedef {{key: string, box: string | null, referenceId: string, eventPrefix: string}} LegacyScope */
/** @typedef {{status: 'missing'} | {status: 'unsupported'} | {status: 'ready', completion: InspectionCompletion}} DecodedCompletion */
/** @typedef {{record: CompletionRecord | null, summaries: CompletionSummary[], issue: 'stale' | 'invalid' | 'legacy-interpretation' | null}} InspectionRead */
/** @typedef {{enableCapture(): Promise<void>, resume(reference: InspectionReference): Promise<InspectionRun>, startNewRun(run: InspectionRun): Promise<InspectionRun | null>, legacyKeys(scope: InspectionScope): Promise<string[]>, inspect(scope: InspectionScope, legacy?: LegacyScope[], project?: (box: string | null, events: InspectionEvent[], previousInterpretation?: boolean) => InspectionProgress | null): Promise<InspectionRead>, summaries(run: InspectionRun): Promise<CompletionSummary[]>, readHistorical(scope: InspectionScope, legacy?: LegacyScope[]): Promise<CompletionRecord | null>, commit(scope: InspectionScope, completion: InspectionCompletion, progress: InspectionProgress, deliveries?: import('./completion-deliveries.js').DeliveryEntry[], capture?: import('./inspection-action-history.js').CapturedInspectionEvidence): Promise<'saved' | 'saved-without-delivery' | 'delivery-full' | 'archive-unavailable' | 'scope-conflict' | 'method-conflict' | 'stale'>, outboundDraftDisposition(workspaceId: string, drafts: ScopedDraftRevision[], options?: {requireCurrent?: boolean}): Promise<OutboundDraftDisposition>, associateFinishedDrafts(scope: InspectionScope, revision: string, drafts: DraftRevision[]): Promise<boolean>, acknowledgeDraftCleanup(workspaceId: string, draft: DraftRevision): Promise<void>, readInventoryCheckpoint(scope: InspectionScope): Promise<StoredInventoryCheckpoint|null>, currentInventoryCheckpoint(scope: InspectionScope, revision?: string): Promise<StoredInventoryCheckpoint|null>, listInventoryCheckpoints(workspaceId: string, page?: {after?: string, limit?: number}): Promise<{entries: InventoryCheckpointSummary[], next: string|null}>, restoreInventoryCheckpoint(scope: InspectionScope, checkpoint: StoredInventoryCheckpoint): Promise<boolean>, saveInventoryCheckpoint(scope: InspectionScope, expected: string|null, checkpoint: InventoryCheckpoint|null, recoveryBinding?: string): Promise<boolean>, inventoryCheckpointMethodConflict(scope: InspectionScope): Promise<boolean>, prune(): Promise<void>, clear(): Promise<void>}} InspectionCompletionRepository */

export const defaultInspectionWorkspace = '43fb3e9a-d22f-4d47-a697-975c28a30ff4';
export const completionSchemaVersion = 2;
export const managedInventoryCompletionVersion = 3;
export const scopedInventoryCompletionVersion = 4;
export const maxCompletionEvents = 200000;
/** @param {unknown} value @returns {value is number} */
export const validInnerBox = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maxCompletionEvents;
export const completionRetentionMs = 30 * 86_400_000;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {value is string} */
const nonempty = value => typeof value === 'string' && value.length > 0;

/** @param {unknown} value @returns {value is number} */
const eventTime = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8.64e15;

 /** @param {unknown} value @returns {value is CapturedProduct} */
export function validCapturedProduct(value) {
  return object(value) && typeof value.known === 'boolean' && typeof value.sku === 'string' && value.sku.length <= 200 &&
    typeof value.barcode === 'string' && value.barcode.length <= 200 && typeof value.name === 'string' && value.name.length <= 1000 &&
    (value.brand === undefined || (typeof value.brand === 'string' && value.brand.length <= 1000));
}

/**
 * A legacy scope supplies its own immutable event ID prefix. Occurrences are
 * identified by position so equal scans at the same time remain distinct.
 * @param {unknown} raw
 * @param {InspectionWorkflow} workflow
 * @param {string} [legacyPrefix]
 * @returns {DecodedCompletion}
 */
export function decodeInspectionCompletion(raw, workflow, legacyPrefix) {
  if (raw === undefined || raw === null) return { status: 'missing' };
  const legacy = legacyPrefix !== undefined;
  const managed=!legacy&&workflow==='inventory'&&object(raw)&&raw.schemaVersion===managedInventoryCompletionVersion;
  const overlay=!legacy&&workflow==='inventory'&&object(raw)&&raw.schemaVersion===scopedInventoryCompletionVersion;
  if (!object(raw) || raw.status !== 'complete' ||
      (legacy ? raw.schemaVersion !== undefined || raw.revision !== 'v1' : (!managed&&!overlay&&raw.schemaVersion !== completionSchemaVersion)) ||
      (!managed&&!overlay&&raw.managedInventory!==undefined) ||
      (managed&&(!object(raw.managedInventory)||raw.managedInventory.version!==1)) || (overlay&&(!object(raw.managedInventory)||raw.managedInventory.version!==2)) ||
      (!overlay&&raw.managedReference!==undefined) ||
      !nonempty(raw.revision) || !nonempty(raw.completedAt) || !Number.isFinite(Date.parse(raw.completedAt)) ||
      (raw.outcome !== 'matched' && raw.outcome !== 'difference') ||
      !Array.isArray(raw.events)) return { status: 'unsupported' };

  const resultId = legacy ? legacyPrefix : raw.id;
  if (!nonempty(resultId)) return { status: 'unsupported' };

  const managedState=managed||overlay?decodeManagedInventoryState(raw.managedInventory,raw.events,{completed:true}):null;
  const events = managed||overlay?managedState?.events:decodeInspectionEvents(raw.events, workflow, legacyPrefix);
  const reference=overlay?decodeInventoryWorkingReference(raw.managedReference):null;
  if (!events || (managed||overlay)&&!managedInventoryComparisonMatches(raw.archive,events,raw.outcome) ||
      overlay&&(!reference||!managedInventoryReferenceMatchesArchive(reference,raw.archive))) return { status: 'unsupported' };
  return {
    status: 'ready',
    completion: { id: resultId, revision: legacy ? legacyPrefix : raw.revision, completedAt: raw.completedAt, outcome: raw.outcome, events, ...(managedState?{managedInventory:managedState.managedInventory}:{}), ...(reference?{managedReference:reference}:{}) },
  };
}

/**
 * Decode the event ledger before either a draft or a completion can be replayed.
 * @param {unknown} entries
 * @param {InspectionWorkflow} workflow
 * @param {string} [legacyPrefix]
 * @returns {InspectionEvent[] | null}
 */
export function decodeInspectionEvents(entries, workflow, legacyPrefix) {
  if (!Array.isArray(entries) || !entries.length || entries.length > maxCompletionEvents) return null;
  const legacy = legacyPrefix !== undefined;
  /** @type {InspectionEvent[]} */
  const events = [];
  const ids = new Set();
  for (const entry of entries) {
    if (!object(entry) || !nonempty(entry.value) || !entry.value.trim() || entry.value.length > 200 || !eventTime(entry.at)) {
      return null;
    }
    const unit = legacy && entry.unit === undefined ? 'each' : entry.unit;
    if ((unit !== 'case' && unit !== 'each') || (unit === 'case' && workflow !== 'outbound')) return null;
    const id = legacy ? legacyPrefix + ':' + events.length : entry.id;
    if (!nonempty(id) || ids.has(id)) return null;
    ids.add(id);
    const units=entry.caseUnitsOverride;
    if (units !== undefined && (legacy || unit !== 'case' || !validCaseQuantity(units))) return null;
    const innerBox=entry.innerBox;
    if (innerBox !== undefined && (legacy || workflow !== 'outbound' || unit !== 'each' || !validInnerBox(innerBox))) return null;
    const product=entry.product;
    if (product !== undefined && (legacy || workflow !== 'outbound' || !validCapturedProduct(product) ||
        (unit === 'case' && units === undefined))) return null;
    const observation=entry.observation;
    if(observation!==undefined&&(legacy||workflow!=='inventory'||!validInventoryObservation(observation,entry.at)))return null;
    // Display evidence is optional and must never change replay interpretation.
    const captured=entry.recordedCaseQuantity;
    const recorded=!legacy && unit==='case' && units===undefined && validCaseQuantity(captured) ? {recordedCaseQuantity:captured} : {};
    events.push({ id, value: entry.value, at: entry.at, unit, ...recorded, ...(units === undefined ? {} : {caseUnitsOverride:units}), ...(innerBox === undefined ? {} : {innerBox}), ...(product === undefined ? {} : {product}), ...(observation===undefined?{}:{observation:/** @type {InventoryObservation} */ (observation)}) });
  }
  return events;
}

/** @param {unknown} value @returns {value is number} */
export function validCaseQuantity(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** @param {string} key @param {InspectionCompletion} completion @returns {CompletionRecord} */
export function encodeInspectionCompletion(key, completion) {
  const { drafts, inventoryRevision, ...record } = completion;
  return { ...record, key, schemaVersion: completion.managedInventory?.version===2?scopedInventoryCompletionVersion:completion.managedInventory?managedInventoryCompletionVersion:completionSchemaVersion, status: 'complete' };
}

/** @param {string} key @param {InspectionScope} scope @param {InspectionCompletion} completion @param {InspectionProgress} progress @returns {CompletionSummary} */
export function completionSummary(key, scope, completion, progress) {
  return { key, schemaVersion: completionSchemaVersion, groupId: scope.groupId, box: scope.box, revision: completion.revision, completedAt: completion.completedAt, progress, ...(completion.archive?.external ? {external:completion.archive.external} : {}),
    ...(completion.evidence ? {evidence:completion.evidence} : {}) };
}

/** @param {CompletionSummary[]} summaries @returns {'whole' | 'box' | 'conflict' | null} */
export function savedInventoryMethod(summaries) {
  const whole = summaries.some(summary => summary.box === null);
  const cartons = summaries.some(summary => summary.box !== null);
  return whole ? cartons ? 'conflict' : 'whole' : cartons ? 'box' : null;
}

/** @param {unknown} value @returns {value is CompletionSummary} */
export function isCompletionSummary(value) {
  if (!object(value) || value.schemaVersion !== completionSchemaVersion || !nonempty(value.key) ||
      !nonempty(value.groupId) || (value.box !== null && !nonempty(value.box)) ||
      !nonempty(value.revision) || !nonempty(value.completedAt) || !Number.isFinite(Date.parse(value.completedAt)) ||
      !object(value.progress)) return false;
  const { covered, excess, unverified } = value.progress;
  return [covered, excess, unverified].every(amount => typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0);
}
