// @ts-check

import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { validIntakeEventEvidence } from './intake-evidence.js';

export const intakeSchemaVersion = 1;
// The old writer must not replace or prune a shipment with an attached plan.
export const intakeEvidenceSchemaVersion = 2;

/** @typedef {{kind: 'shipment' | 'event', workspaceId: string, profileId: string, waybill: string, receipt: string, sequence?: string}} IntakeOwner */

/** @param {string} workspaceId @param {'shipment' | 'event'} kind @param {string} profileId @param {...string} scope */
export function intakeKey(workspaceId, kind, profileId, ...scope) {
  return JSON.stringify(workspaceId === defaultInspectionWorkspace
    ? [kind, profileId, ...scope]
    : [`workspace-${kind}`, workspaceId, profileId, ...scope]);
}

/** @param {string} key @returns {IntakeOwner | null} */
function keyOwner(key) {
  let parts;
  try { parts = JSON.parse(key); } catch { return null; }
  if (!Array.isArray(parts) || JSON.stringify(parts) !== key) return null;
  const workspaceScoped = parts[0] === 'workspace-shipment' || parts[0] === 'workspace-event';
  const kind = workspaceScoped ? parts[0].slice('workspace-'.length) : parts[0];
  const workspaceId = workspaceScoped ? parts[1] : defaultInspectionWorkspace;
  const offset = workspaceScoped ? 2 : 1;
  if (!['shipment', 'event'].includes(kind) || parts.length !== offset + (kind === 'shipment' ? 3 : 4)) return null;
  const [profileId, waybill, receipt, sequence] = parts.slice(offset);
  if (![workspaceId, profileId, waybill, receipt].every(value => typeof value === 'string' && value.length)) return null;
  return { kind, workspaceId, profileId, waybill, receipt, sequence };
}

/** @param {unknown} value @returns {value is string} */
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
/** @param {unknown} value @returns {value is string} */
const nonempty = value => typeof value === 'string' && value.length > 0;
/** @param {unknown} value @returns {value is string | undefined} */
const timezone = value => value === undefined || typeof value === 'string';
/** @param {unknown} value @returns {value is number} */
const positiveInteger = value => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** @param {Record<string, unknown>} record @param {IntakeOwner} owner */
function shipmentValid(record, owner) {
  if (record.receipt !== owner.receipt || record.waybill !== owner.waybill ||
      !timestamp(record.startedAt) || !timestamp(record.at) || !timezone(record.timezone) ||
      !positiveInteger(record.expected) || !positiveInteger(record.recorded) || record.recorded > record.expected ||
      !nonempty(record.signature) || !Array.isArray(record.counts)) return false;
  let signature;
  try { signature = JSON.parse(record.signature); } catch { return false; }
  if (!Array.isArray(signature) || !signature.length) return false;
  /** @type {Map<string, number>} */
  const planned = new Map();
  let expected = 0;
  for (const item of signature) {
    if (!Array.isArray(item) || item.length !== 3 || !nonempty(item[0]) || typeof item[1] !== 'string' ||
        !Number.isSafeInteger(item[2]) || item[2] < 1 || planned.has(item[0])) return false;
    planned.set(item[0], item[2]);
    expected += item[2];
    if (!Number.isSafeInteger(expected)) return false;
  }
  if (expected !== record.expected) return false;
  let recorded = 0;
  const counted = new Set();
  for (const entry of record.counts) {
    if (!Array.isArray(entry) || entry.length !== 2 || !nonempty(entry[0]) || counted.has(entry[0]) ||
        !Number.isSafeInteger(entry[1]) || entry[1] < 1 || entry[1] > (planned.get(entry[0]) || 0)) return false;
    counted.add(entry[0]);
    recorded += entry[1];
    if (!Number.isSafeInteger(recorded)) return false;
  }
  return recorded === record.recorded;
}

/**
 * Decode without modifying the stored value or extending its retention.
 * @param {unknown} value
 */
export function decodeIntakeRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entry = /** @type {Record<string, unknown>} */ (value);
  if (typeof entry.key !== 'string') return null;
  const owner = keyOwner(entry.key);
  if (!owner) return null;
  const legacy = entry.schemaVersion === undefined;
  if (legacy && owner.workspaceId !== defaultInspectionWorkspace) return null;
  const captured = entry.schemaVersion === intakeEvidenceSchemaVersion;
  if (!legacy && ((!captured && entry.schemaVersion !== intakeSchemaVersion) || entry.kind !== owner.kind ||
      entry.workspaceId !== owner.workspaceId || entry.profileId !== owner.profileId ||
      !nonempty(entry.runId))) return null;

  if (owner.kind === 'shipment') {
    if (!shipmentValid(entry, owner) || (!legacy && (!Number.isSafeInteger(entry.revision) || entry.revision !== entry.recorded))) return null;
    return { owner, legacy, record: { ...entry, runId: legacy ? `legacy:${entry.startedAt}` : entry.runId, revision: legacy ? entry.recorded : entry.revision } };
  }
  if (!nonempty(entry.code) || !timestamp(entry.at) || !timezone(entry.timezone) ||
      !positiveInteger(entry.sequence) ||
      owner.sequence !== String(entry.sequence).padStart(16, '0') || !timestamp(entry.revision) ||
      (!legacy && entry.recordRevision !== entry.sequence) ||
      ((captured || entry.id !== undefined) && !validIntakeEventEvidence(entry))) return null;
  return { owner, legacy, record: { ...entry, runId: legacy ? `legacy:${entry.revision}` : entry.runId } };
}
