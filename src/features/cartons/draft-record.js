// @ts-check
import { decodeInspectionEvents, maxCompletionEvents, validCaseQuantity, validInnerBox } from '../../platform/inspection-completion-record.js';

import { looseBoxPreferences } from './loose-box-recheck.js';
import {decodeOutboundScopedReference,decodeOutboundWorkingRows} from '../../platform/outbound-working-reference.js';
import { isActionManifest } from '../../platform/inspection-action-history.js';

export const outboundDraftVersion = 2;
// A 0.16a tab must not claim an action-backed checkpoint: its old discard
// only removes the parent and cannot retire the accompanying action rows.
export const outboundActionDraftVersion = 3;
export const managedLooseDraftVersion = 4;
export const scopedOutboundDraftVersion = 5;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const record = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @param {number} [max] @returns {value is string} */
const text = (value, max = 200) => typeof value === 'string' && value.length <= max;

/** @param {string} workspace @param {string} order @param {string} box */
export const outboundDraftKey = (workspace, order, box) => JSON.stringify(['outbound-draft', workspace, order, box]);

/** @param {unknown} row @param {string} order @param {string} box */
function validRow(row, order, box) {
  if (!record(row) || row.group !== order || row.box !== box || !validCaseQuantity(row.qty) ||
      !text(row.sku) || !text(row.barcode) || !(row.sku || row.barcode) || !text(row.name, 1000) ||
      !text(row.external) || !text(row.store, 300) || !text(row.country, 100) ||
      (row.brand != null && !text(row.brand, 1000)) || (row.das !== undefined && !text(row.das))) return false;
  if (row.caseInput !== undefined) {
    const item = row.caseInput;
    if (!record(item) || !text(item.code) || !item.code || (item.hint !== null && !validCaseQuantity(item.hint))) return false;
  }
  if (row.verification !== undefined) {
    const plan = row.verification;
    if (!record(plan) || (plan.unit !== 'each' &&
        (plan.unit !== 'case' || !validCaseQuantity(plan.unitsPerCase) ||
          (plan.caseBarcode !== undefined && !text(plan.caseBarcode))))) return false;
  }
  return row.catalogPack === undefined || validCaseQuantity(row.catalogPack);
}

/**
 * Old checkpoints used the same workspace-bound key without a version or an explicit run.
 * The decoder leaves the original revision and save time intact.
 * @param {unknown} value
 * @param {string} workspace
 * @param {IDBValidKey} key
 */
export function decodeOutboundDraft(value, workspace, key) {
  if (!record(value) || !text(value.order) || !value.order || !text(value.box) || !value.box ||
      value.key !== key || key !== outboundDraftKey(workspace, value.order, value.box) ||
      !text(value.revision) || !value.revision || !text(value.jobId) || !value.jobId ||
      typeof value.savedAt !== 'number' || !Number.isFinite(value.savedAt) ||
      !(value.innerOpen === 0 || validInnerBox(value.innerOpen)) ||
      !(validInnerBox(value.innerNext) || value.innerNext === maxCompletionEvents + 1)) return null;
  const scoped=value.schemaVersion===scopedOutboundDraftVersion;
  const managed = scoped||value.schemaVersion === managedLooseDraftVersion;
  const actionBacked = managed || value.schemaVersion === outboundActionDraftVersion;
  if (managed ? value.managedLoose !== true : value.managedLoose !== undefined) return null;
  if(managed){
    const prefs=value.looseBoxSettings;
    if(!record(prefs)||!looseBoxPreferences(prefs.capacity,prefs.command))return null;
  }else if(value.looseBoxSettings!==undefined)return null;
  if (value.schemaVersion !== undefined && ((!actionBacked && value.schemaVersion !== outboundDraftVersion) ||
      value.workspaceId !== workspace)) return null;
  if (value.localRecovery !== undefined && typeof value.localRecovery !== 'boolean') return null;
  if (value.recoveryBinding !== undefined && (value.localRecovery || !text(value.recoveryBinding,64) ||
      !/^[a-f0-9]{64}$/u.test(value.recoveryBinding))) return null;
  if (value.scanUnit !== undefined && value.scanUnit !== 'each' && value.scanUnit !== 'case') return null;
  const run = value.run;
  if(scoped&&(value.localRecovery!==true||value.recoveryBinding!==undefined||!run||!isActionManifest(value.actionManifest)||
    value.actionManifest.version!==2||value.actionManifest.partial||value.actionManifest.capped))return null;
  if(!scoped&&(value.scopedReference!==undefined||record(value.actionManifest)&&value.actionManifest.version===2))return null;
  if (run !== undefined && (!record(run) || !text(run.referenceId) || !run.referenceId || !text(run.runId) || !run.runId)) return null;
  const events = Array.isArray(value.events) && !value.events.length &&
    isActionManifest(value.actionManifest) && (value.actionManifest.count || value.actionManifest.partial)
    ? [] : decodeInspectionEvents(value.events, 'outbound');
  if (!events || !Array.isArray(value.rows) || !value.rows.length || value.rows.length > maxCompletionEvents ||
      !value.rows.every(row => validRow(row, /** @type {string} */ (value.order), /** @type {string} */ (value.box)))) return null;
  const scopedReference=scoped?decodeOutboundScopedReference(value.scopedReference,value.order,value.box):null;
  if(scoped&&(!scopedReference||!decodeOutboundWorkingRows(value.rows,value.order,value.box)||scopedReference.rows[0].external!==value.rows[0].external))return null;
  return { ...value,...(scopedReference?{scopedReference}:{}), ...(actionBacked && value.actionManifest === undefined ? {actionManifest:null} : {}), key, events, order: value.order, box: value.box, revision: value.revision, savedAt: value.savedAt, rows: value.rows };
}
