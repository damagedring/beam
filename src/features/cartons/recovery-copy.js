import { decodeInventoryCheckpoint, decodeInventoryWorkingReference, inventoryWorkingReferenceDigest, inventoryCheckpointKey, inventoryCheckpointKind } from '../../platform/inventory-checkpoint-record.js';
import { createCartonIndex } from '../../domain/carton-verification.js';
import { readWorkCopy, saveWorkCopy } from '../../platform/work-copy-file.js';
import {outboundScopedReferenceProof,outboundScopedActionMatches} from '../../platform/outbound-working-reference.js';
import { decodeOutboundDraft, outboundDraftKey } from './draft-record.js';
import { isActionManifest, validateActionCoverage } from '../../platform/inspection-action-history.js';

const media = 'application/json';
const format = 'beam-inventory-work';
const scopedFormat='beam-scoped-inventory-work';
const managedFormat = 'beam-managed-inventory-work';
const maxCopyBytes = 32 * 1024 * 1024;
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const id = value => typeof value === 'string' && value.isWellFormed() && value.length > 0 && value.length <= 256;
const referenceByRows = new WeakMap();

export function captureInventoryWorkingReference(group, box) {
  const items = box === null ? group.totals : group.boxes.get(box);
  if (!referenceByRows.has(items)) {
    const reference = decodeInventoryWorkingReference({ version: 1, rows: [...items.values()].map(row => ({
      sku: row.sku, barcode: row.barcode, name: row.name, brand: row.brand || '', qty: row.expected,
    })) });
    referenceByRows.set(items, reference);
  }
  return referenceByRows.get(items);
}

export function inventoryRecoveryIndex(scope, reference) {
  return createCartonIndex(reference.rows.map(row => ({
    ...row, group: scope.groupId, box: scope.box, store: '', country: '', external: '',
  })), { inferBarcode: false });
}

export function saveInventoryCopy(scope, checkpoint) {
  const blob = new Blob([JSON.stringify({ format: checkpoint.managedInventory?.version===2?scopedFormat:checkpoint.managedInventory ? managedFormat : format, version: 1, scope, checkpoint })], { type: media });
  if (blob.size > maxCopyBytes) throw Error('Work copy is too large');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (checkpoint.managedInventory?.version===2?scopedFormat:checkpoint.managedInventory ? managedFormat : format) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readInventoryCopy(file, workspaceId) {
  if (!file || !file.size || file.size > maxCopyBytes) throw Error('Invalid work copy size');
  const value = JSON.parse(await file.text());
  const { scope: saved, checkpoint } = value || {};
  const scoped=value?.format===scopedFormat;
  const managed=value?.format===managedFormat||scoped;
  if ((!managed&&value?.format!==format) || value.version !== 1 || saved?.workflow !== 'inventory' ||
      saved.workspaceId !== workspaceId || !digest(saved.referenceId) || !digest(saved.workbookId) ||
      !id(saved.runId) || !id(saved.generation) || !id(saved.groupId) ||
      (saved.box !== null && !id(saved.box)) || typeof saved.legacy !== 'boolean' ||
      !id(checkpoint?.revision) || !Number.isSafeInteger(checkpoint.savedAt) ||
      checkpoint.savedAt <= 0 || checkpoint.savedAt > Date.now()) throw Error('Invalid work copy');
  const { referenceId, workbookId, runId, generation, groupId, box, legacy } = saved;
  const scope = { workspaceId, workflow: 'inventory', referenceId, workbookId, runId, generation, groupId, box, legacy };
  const record = decodeInventoryCheckpoint(scope, {
    ...checkpoint, key: inventoryCheckpointKey(scope), kind: inventoryCheckpointKind, schemaVersion: scoped?4:managed?3:2,
  });
  if(managed&&(!record.managedInventory||!record.reference||record.recoveryBinding!==undefined))throw Error('Invalid managed inventory work copy');
  if(scoped){
    const transition=record.managedInventory.audit.find(action=>action.kind==='reclassify');
    if(!transition||await inventoryWorkingReferenceDigest(record.reference)!==transition.reference.after)throw Error('Invalid scoped inventory work copy');
  }
  return { scope, record };
}

export const outboundCopyFormat = 'beam-outbound-work';
export const outboundCopyDigest = async body => Array.from(new Uint8Array(
  await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))),
  byte=>byte.toString(16).padStart(2,'0')).join('');

export function outboundCopyBody(entry, runGeneration) {
  const {actionCapture,historyRecovered,...draft}=entry;
  const manifest=actionCapture?.manifest;
  if(!runGeneration||entry.localRecovery!==true||!entry.run||historyRecovered||
     !isActionManifest(manifest)||manifest.partial||manifest.capped)return null;
  return {runGeneration,draft,actions:actionCapture.tail(0)};
}

export function downloadOutboundCopy(body) {
  saveWorkCopy(outboundCopyFormat,body);
}

export async function readOutboundCopy(file, workspaceId) {
  const {format,runGeneration,draft,actions}=await readWorkCopy(file);
  if(format!==outboundCopyFormat)return null;
  const key=outboundDraftKey(workspaceId,draft?.order,draft?.box);
  const entry=decodeOutboundDraft(draft,workspaceId,key);
  if(!id(runGeneration)||!entry?.localRecovery||!entry.run||!Array.isArray(actions)||
     !isActionManifest(entry.actionManifest)||entry.actionManifest.partial||entry.actionManifest.capped||
     !validateActionCoverage(actions,entry.actionManifest,entry.events)||
     entry.scopedReference&&(!await outboundScopedReferenceProof(entry.scopedReference,entry.rows)||
     !outboundScopedActionMatches(actions,entry.scopedReference)))throw Error('Invalid outbound work copy');
  return {entry,runGeneration,actions,digest:await outboundCopyDigest({runGeneration,draft,actions})};
}
