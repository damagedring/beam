// @ts-check
import { decodeInspectionEvents, maxCompletionEvents, validCaseQuantity, validInnerBox } from '../../platform/inspection-completion-record.js';

export const outboundDraftVersion = 2;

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
  if (value.schemaVersion !== undefined && (value.schemaVersion !== outboundDraftVersion || value.workspaceId !== workspace)) return null;
  const run = value.run;
  if (run !== undefined && (!record(run) || !text(run.referenceId) || !run.referenceId || !text(run.runId) || !run.runId)) return null;
  const events = decodeInspectionEvents(value.events, 'outbound');
  if (!events || !Array.isArray(value.rows) || !value.rows.length || value.rows.length > maxCompletionEvents ||
      !value.rows.every(row => validRow(row, /** @type {string} */ (value.order), /** @type {string} */ (value.box)))) return null;
  return { ...value, key, events, order: value.order, box: value.box, revision: value.revision, savedAt: value.savedAt, rows: value.rows };
}
