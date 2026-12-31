// @ts-check
import {validEntryValues} from '../domain/legacy-return-limits.js';
import {decodeManagedInventoryState,managedInventoryComparisonMatches} from './managed-inventory-record.js';
import {decodeInventoryWorkingReference,managedInventoryReferenceMatchesArchive} from './inventory-working-reference.js';
import {decodeOutboundScopedReference} from './outbound-working-reference.js';
import { validInventoryObservation } from './inventory-observation.js';

/** @typedef {'outbound' | 'inventory'} InspectionWorkflow */
/** @typedef {{workspaceId: string, workflow: InspectionWorkflow, referenceId: string, workbookId: string, previousReferenceId?: string}} InspectionReference */
/** @typedef {InspectionReference & {runId: string, generation: string, legacy: boolean}} InspectionRun */
/** @typedef {InspectionRun & {groupId: string, box: string | null}} InspectionScope */
/** @typedef {{version: 1, rows: {sku: string, barcode: string, name: string, brand: string, qty: number}[]}} InventoryWorkingReference */
/** @typedef {NonNullable<ReturnType<typeof decodeOutboundScopedReference>>} ScopedOutboundReference */
/** @typedef {NonNullable<ReturnType<typeof decodeManagedInventoryState>>['managedInventory']} ManagedInventoryState */
/** @typedef {{revision: string, managedInventory?: ManagedInventoryState, events: InspectionEvent[], reference?: InventoryWorkingReference | null, recoveryBinding?: string}} InventoryCheckpoint */
/** @typedef {InventoryCheckpoint & {savedAt: number}} StoredInventoryCheckpoint */
/** @typedef {{key: string, scope: InspectionScope, revision?: string, savedAt?: number, progress?: number, expired?: boolean, workingReference?: boolean, recoveryBinding?: string}} InventoryCheckpointSummary */
/** @typedef {{sku: string, barcode: string, name: string, brand?: string, known: boolean}} CapturedProduct */
/** @typedef {{method:'field'|'camera'|'paste',recordedAt:number,physicalAt:number|null,importId:string|null,importRow:number|null,timeZone:string,result:'accepted'|'excess'|'unexpected',product:{sku:string,barcode:string,name:string}|null}} InventoryObservation */
/** @typedef {{id: string, value: string, at: number, unit: 'each' | 'case', grade?: string, entries?: Record<string,{name:string,value:string}>, caseUnitsOverride?: number, recordedCaseQuantity?: number, innerBox?: number, product?: CapturedProduct, observation?: InventoryObservation}} InspectionEvent */
/** @typedef {{covered: number, excess: number, unverified: number}} InspectionProgress */
/** @typedef {{key: string, revision: string}} DraftRevision */
/** @typedef {DraftRevision & {run?: {referenceId: string, runId: string, generation?: string}}} ScopedDraftRevision */
/** @typedef {{completed: Set<string>, retired: Set<string>}} OutboundDraftDisposition */
/** @typedef {{id: string, revision: string, completedAt: string, outcome: 'matched' | 'difference', events: InspectionEvent[], managedInventory?: ManagedInventoryState, managedReference?: InventoryWorkingReference, scopedReference?: ScopedOutboundReference, archive?: ReturnType<typeof import('./inspection-history.js').captureInspectionHistory>, snapshotStatus?: 'omitted' | 'invalid' | 'clipped', evidence?: import('./inspection-action-history.js').InspectionEvidence, drafts?: DraftRevision[], inventoryRevision?: string | null}} InspectionCompletion */
/** @typedef {InspectionCompletion & {schemaVersion: 2 | 3 | 4 | 5, key: string, status: 'complete'}} CompletionRecord */
/** @typedef {{schemaVersion: 2, key: string, groupId: string, box: string | null, revision: string, completedAt: string, progress: InspectionProgress, external?: string, scopedExpected?: number, evidence?: import('./inspection-action-history.js').InspectionEvidence}} CompletionSummary */
/** @typedef {{key: string, box: string | null, referenceId: string, eventPrefix: string}} LegacyScope */
/** @typedef {{status: 'missing'} | {status: 'unsupported'} | {status: 'ready', completion: InspectionCompletion}} DecodedCompletion */
/** @typedef {{record: CompletionRecord | null, summaries: CompletionSummary[], issue: 'stale' | 'invalid' | 'legacy-interpretation' | null}} InspectionRead */
/** @typedef {{enableCapture(): Promise<void>, resume(reference: InspectionReference): Promise<InspectionRun>, startNewRun(run: InspectionRun): Promise<InspectionRun | null>, legacyKeys(scope: InspectionScope): Promise<string[]>, inspect(scope: InspectionScope, legacy?: LegacyScope[], project?: (box: string | null, events: InspectionEvent[], previousInterpretation?: boolean) => InspectionProgress | null): Promise<InspectionRead>, summaries(run: InspectionRun): Promise<CompletionSummary[]>, readHistorical(scope: InspectionScope, legacy?: LegacyScope[]): Promise<CompletionRecord | null>, commit(scope: InspectionScope, completion: InspectionCompletion, progress: InspectionProgress, deliveries?: import('./completion-deliveries.js').DeliveryEntry[], capture?: import('./inspection-action-history.js').CapturedInspectionEvidence): Promise<'saved' | 'saved-without-delivery' | 'delivery-full' | 'archive-unavailable' | 'scope-conflict' | 'method-conflict' | 'stale'>, outboundDraftDisposition(workspaceId: string, drafts: ScopedDraftRevision[], options?: {requireCurrent?: boolean}): Promise<OutboundDraftDisposition>, associateFinishedDrafts(scope: InspectionScope, revision: string, drafts: DraftRevision[]): Promise<boolean>, acknowledgeDraftCleanup(workspaceId: string, draft: DraftRevision): Promise<void>, readInventoryCheckpoint(scope: InspectionScope): Promise<StoredInventoryCheckpoint|null>, currentInventoryCheckpoint(scope: InspectionScope, revision?: string): Promise<StoredInventoryCheckpoint|null>, listInventoryCheckpoints(workspaceId: string, page?: {after?: string, limit?: number}): Promise<{entries: InventoryCheckpointSummary[], next: string|null}>, restoreInventoryCheckpoint(scope: InspectionScope, checkpoint: StoredInventoryCheckpoint): Promise<boolean>, saveInventoryCheckpoint(scope: InspectionScope, expected: string|null, checkpoint: InventoryCheckpoint|null, recoveryBinding?: string): Promise<boolean>, inventoryCheckpointMethodConflict(scope: InspectionScope): Promise<boolean>, prune(): Promise<void>, clear(): Promise<void>}} InspectionCompletionRepository */

export const defaultInspectionWorkspace = '43fb3e9a-d22f-4d47-a697-975c28a30ff4';
export const completionSchemaVersion = 2;
export const managedInventoryCompletionVersion = 3;
export const scopedInventoryCompletionVersion = 4;
export const scopedOutboundCompletionVersion = 5;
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

/** Check the only new manifest version admitted by a scoped completion.
 * Full action coverage is verified by the action-history module at commit/read.
 * @param {unknown} value */
function scopedEvidence(value){
 return object(value)&&Object.keys(value).sort().join(',')==='bytes,capped,count,lastId,partial,version,workId'&&
   value.version===2&&value.partial===false&&value.capped===false&&
   typeof value.count==='number'&&Number.isSafeInteger(value.count)&&value.count>0&&value.count<=200_000&&
   typeof value.bytes==='number'&&Number.isSafeInteger(value.bytes)&&value.bytes>0&&value.bytes<=24*1024*1024&&
   nonempty(value.lastId)&&value.lastId.length<=200&&nonempty(value.workId)&&value.workId.length<=200;
}

/** @param {unknown} key */
export function scopedOutboundCompletionOwner(key){
 try{
  const scope=JSON.parse(typeof key==='string'?key:'');
  if(!Array.isArray(scope)||scope.length!==7||scope[0]!=='inspection-record'||scope[2]!=='outbound'||
   scope.slice(1).some(value=>!nonempty(value)))return null;
  return {order:scope[5],box:scope[6]};
 }catch{return null;}
}

/** @param {ScopedOutboundReference} reference @param {any} archive @param {InspectionEvent[]} events @param {string} outcome */
export function scopedOutboundReferenceMatchesArchive(reference,archive,events,outcome){
 if(!archive||Object.keys(archive).sort().join(',')!=='external,items,rules,version'||archive.version!==5||
  typeof archive.external!=='string'||archive.external.length>200||!Array.isArray(archive.items)||
  !archive.items.length||archive.items.length>maxCompletionEvents||!Array.isArray(archive.rules)||
  archive.rules.length!==archive.items.length||!['matched','difference'].includes(outcome))return false;
 const planned=new Map(), counts=new Map();
 /** @type {Map<string,number>} */ const unknown=new Map();
 let budget=2_000_000,difference=false;
 for(const row of reference.rows){
  const key=JSON.stringify([row.sku,row.barcode]);
  if(planned.has(key)||row.external!==archive.external)return false;
  planned.set(key,row);
 }
 for(const event of events){
  if(!event.product||!validCapturedProduct(event.product))return false;
  const qty=event.unit==='case'?event.caseUnitsOverride:1;
  if(!validCaseQuantity(qty))return false;
  if(!event.product.known){const next=(unknown.get(event.value)||0)+qty;if(!Number.isSafeInteger(next))return false;unknown.set(event.value,next);continue;}
  const key=JSON.stringify([event.product.sku,event.product.barcode]),row=planned.get(key),next=(counts.get(key)||0)+qty;
  if(!row||!Number.isSafeInteger(next))return false;counts.set(key,next);
 }
 for(let i=0;i<archive.items.length;i++){
  const item=archive.items[i],rule=archive.rules[i];
  if(!Array.isArray(item)||item.length!==6||item.slice(0,3).some((/** @type {any} */ v,/** @type {number} */ j)=>typeof v!=='string'||v.length>(j===2?1000:200))||
   !Number.isSafeInteger(item[3])||item[3]<0||!Number.isSafeInteger(item[4])||item[4]<0||!['','unknown'].includes(item[5]))return false;
  budget-=item[0].length+item[1].length+item[2].length+64;if(budget<0)return false;
  if(item[5]==='unknown'){
   if(item[0]||item[2]||item[3]!==0||rule!==null||!unknown.has(item[1])||unknown.get(item[1])!==item[4])return false;
   unknown.delete(item[1]);
  }else{
   const key=JSON.stringify(item.slice(0,2)),row=planned.get(key);
   if(!row||row.name!==item[2]||row.qty!==item[3]||(counts.get(key)||0)!==item[4])return false;
   /** @type {[string,number|null,number|null,number|null]} */
   const expected=[row.caseInput?.code??row.verification?.caseBarcode??'',row.caseInput?.hint??null,row.verification?.unit==='case'?row.verification.unitsPerCase:null,row.catalogPack??null];
   if(JSON.stringify(rule)!==JSON.stringify(expected))return false;
   budget-=expected[0].length;if(budget<0)return false;
   planned.delete(key);counts.delete(key);
  }
  if(item[3]!==item[4]||item[5])difference=true;
 }
 return !planned.size&&!counts.size&&!unknown.size&&difference===(outcome==='difference');
}

/** @param {any} archive @param {unknown} progress */
export function scopedOutboundProgressMatchesArchive(archive,progress){
 if(archive?.version!==5||!Array.isArray(archive.items)||!object(progress))return false;
 let covered=0,excess=0,unverified=0;
 for(const item of archive.items){
  if(!Array.isArray(item)||item.length!==6||!Number.isSafeInteger(item[3])||item[3]<0||!Number.isSafeInteger(item[4])||item[4]<0)return false;
  if(item[5]==='unknown')unverified+=item[4];
  else if(item[5]===''){covered+=Math.min(item[3],item[4]);excess+=Math.max(0,item[4]-item[3]);}
  else return false;
  if(![covered,excess,unverified].every(Number.isSafeInteger))return false;
 }
 return progress.covered===covered&&progress.excess===excess&&progress.unverified===unverified;
}

/** @param {unknown} summary @param {any} record */
export function scopedOutboundSummaryMatchesCompletion(summary,record){
 const owner=scopedOutboundCompletionOwner(record?.key),reference=record?.scopedReference;
 if(!owner||!reference||!Array.isArray(reference.rows)||!isCompletionSummary(summary)||
  summary.key!==record.key.replace('"inspection-record"','"inspection-summary"')||summary.groupId!==owner.order||summary.box!==owner.box||
  summary.revision!==record.revision||summary.completedAt!==record.completedAt||summary.external!==(record.archive?.external||undefined)||
  !scopedOutboundProgressMatchesArchive(record.archive,summary.progress)||!scopedEvidence(summary.evidence)||!scopedEvidence(record.evidence))return false;
 const expected=reference.rows.reduce((/** @type {number} */ total,/** @type {any} */ row)=>total+row.qty,0);
 if(!Number.isSafeInteger(expected)||summary.scopedExpected!==expected)return false;
 const a=/** @type {Record<string,any>} */ (summary.evidence),b=/** @type {Record<string,any>} */ (record.evidence);
 return ['bytes','capped','count','lastId','partial','version','workId'].every(field=>a[field]===b[field]);
}

/** @param {ScopedOutboundReference} reference @param {any[]} actions */
export function scopedOutboundActionMatchesReference(reference,actions){
 const transitions=actions.filter(action=>action?.kind==='reclassify');
 return transitions.length===1&&transitions[0].reference?.before===reference.before&&transitions[0].reference?.after===reference.after;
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
  const scopedOutbound=!legacy&&workflow==='outbound'&&object(raw)&&raw.schemaVersion===scopedOutboundCompletionVersion;
  if (!object(raw) || raw.status !== 'complete' ||
      (legacy ? raw.schemaVersion !== undefined || raw.revision !== 'v1' : (!managed&&!overlay&&!scopedOutbound&&raw.schemaVersion !== completionSchemaVersion)) ||
      (!managed&&!overlay&&raw.managedInventory!==undefined) ||
      (managed&&(!object(raw.managedInventory)||raw.managedInventory.version!==1)) || (overlay&&(!object(raw.managedInventory)||raw.managedInventory.version!==2)) ||
      (!overlay&&raw.managedReference!==undefined) || (!scopedOutbound&&raw.scopedReference!==undefined) ||
      (!scopedOutbound&&object(raw.evidence)&&raw.evidence.version===2) ||
      !nonempty(raw.revision) || !nonempty(raw.completedAt) || !Number.isFinite(Date.parse(raw.completedAt)) ||
      (raw.outcome !== 'matched' && raw.outcome !== 'difference') ||
      !Array.isArray(raw.events)) return { status: 'unsupported' };

  const resultId = legacy ? legacyPrefix : raw.id;
  if (!nonempty(resultId)) return { status: 'unsupported' };

  const managedState=managed||overlay?decodeManagedInventoryState(raw.managedInventory,raw.events,{completed:true}):null;
  const events = managed||overlay?managedState?.events:decodeInspectionEvents(raw.events, workflow, legacyPrefix);
  const reference=overlay?decodeInventoryWorkingReference(raw.managedReference):null;
  const owner=scopedOutbound?scopedOutboundCompletionOwner(raw.key):null;
  const scopedReference=owner?decodeOutboundScopedReference(raw.scopedReference,owner.order,owner.box):null;
  if(scopedOutbound&&(!scopedReference||!events||!scopedEvidence(raw.evidence)||
    !scopedOutboundReferenceMatchesArchive(scopedReference,raw.archive,events,raw.outcome)))return {status:'unsupported'};
  if (!events || (managed||overlay)&&!managedInventoryComparisonMatches(raw.archive,events,raw.outcome) ||
      overlay&&(!reference||!managedInventoryReferenceMatchesArchive(reference,raw.archive))) return { status: 'unsupported' };
  return {
    status: 'ready',
    completion: { id: resultId, revision: legacy ? legacyPrefix : raw.revision, completedAt: raw.completedAt, outcome: raw.outcome, events, ...(managedState?{managedInventory:managedState.managedInventory}:{}), ...(reference?{managedReference:reference}:{}), ...(scopedReference?{scopedReference}:{}) },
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
    if(!validEntryValues(entry.entries)||entry.grade!==undefined&&(typeof entry.grade!=="string"||entry.grade.length>40))return null;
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
    events.push({ id, ...(entry.entries?{entries:entry.entries}:{}), ...(entry.grade?{grade:entry.grade}:{}), value: entry.value, at: entry.at, unit, ...recorded, ...(units === undefined ? {} : {caseUnitsOverride:units}), ...(innerBox === undefined ? {} : {innerBox}), ...(product === undefined ? {} : {product}), ...(observation===undefined?{}:{observation:/** @type {InventoryObservation} */ (observation)}) });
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
  return { ...record, key, schemaVersion: completion.scopedReference?scopedOutboundCompletionVersion:completion.managedInventory?.version===2?scopedInventoryCompletionVersion:completion.managedInventory?managedInventoryCompletionVersion:completionSchemaVersion, status: 'complete' };
}

/** @param {string} key @param {InspectionScope} scope @param {InspectionCompletion} completion @param {InspectionProgress} progress @returns {CompletionSummary} */
export function completionSummary(key, scope, completion, progress) {
  return { key, schemaVersion: completionSchemaVersion, groupId: scope.groupId, box: scope.box, revision: completion.revision, completedAt: completion.completedAt, progress, ...(completion.archive?.external ? {external:completion.archive.external} : {}),
    ...(completion.evidence ? {evidence:completion.evidence} : {}),
    ...(completion.scopedReference?{scopedExpected:completion.scopedReference.rows.reduce((sum,row)=>sum+row.qty,0)}:{}) };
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
      !object(value.progress)||
      (value.scopedExpected!==undefined&&(!validCaseQuantity(value.scopedExpected)||!scopedEvidence(value.evidence)))||
      (object(value.evidence)&&value.evidence.version===2&&value.scopedExpected===undefined)) return false;
  const { covered, excess, unverified } = value.progress;
  return [covered, excess, unverified].every(amount => typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0);
}
