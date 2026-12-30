// @ts-check
// Local action evidence is separate from the effective inspection events.
// No provider payload, recovery envelope or report is built from this stream.
import { validCaseQuantity, validCapturedProduct, validInnerBox } from './inspection-completion-record.js';

// Keep both the durable read and its glass-surface render bounded.
export const actionsPerPage = 25;
export const maxInspectionActions = 200_000;
export const actionBudget = 24 * 1024 * 1024;

/** @typedef {{id:string, sequence:number, at:number, timezone?:string}} ActionPosition */
/** @typedef {ActionPosition & ({kind:'scan', scanId:string, input:string, inputSource?:'camera',
 * unit:'each'|'case', quantity:number, product:import('./inspection-completion-record.js').CapturedProduct,
 * outcome:'accepted'|'excess'|'unexpected', innerBox?:number} |
 * {kind:'adjust', scanId:string, scanSequence?:number, before:number, quantity:number} |
 * {kind:'undo', scanId:string, scanSequence?:number, before:number} |
 * {kind:'box-open'|'box-close', innerBox:number} |
 * {kind:'reclassify',scanId:string,scanSequence:number,innerBox:number,product:import('./inspection-completion-record.js').CapturedProduct,outcome:'accepted',reference:{before:string,after:string}})} InspectionAction */
/** @typedef {{version:1 | 2, count:number, bytes:number, partial:boolean, capped:boolean, lastId:string|null}} ActionManifest */
/** @typedef {ActionManifest & {workId:string}} InspectionEvidence */
/** @typedef {{evidence: InspectionEvidence, actions: InspectionAction[]}} CapturedInspectionEvidence */

/** @param {unknown} value @returns {value is Record<string, any>} */
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value @param {number} [max] @returns {value is string} */
const text = (value, max = 200) => typeof value === 'string' && !!value.length && value.length <= max;
/** @param {unknown} value @returns {value is ActionManifest} */
export function isActionManifest(value) {
  return record(value) && [1,2].includes(value.version) && (value.version===1||!value.partial&&!value.capped&&value.count>0) && Number.isSafeInteger(value.count) &&
    value.count >= 0 && value.count <= maxInspectionActions && Number.isSafeInteger(value.bytes) &&
    value.bytes >= 0 && value.bytes <= actionBudget && typeof value.partial === 'boolean' && typeof value.capped === 'boolean' && (!value.capped || value.partial) && (value.count ? text(value.lastId) : value.lastId === null);
}

/** @param {unknown} value @returns {value is InspectionEvidence} */
export function isInspectionEvidence(value) {
  return record(value) && text(value.workId) && isActionManifest(value);
}

/** @param {unknown} value @param {number} sequence @returns {value is InspectionAction} */
export function isInspectionAction(value, sequence) {
  if (!record(value) || value.sequence !== sequence || !text(value.id) ||
      typeof value.at !== 'number' || !Number.isFinite(value.at) || Math.abs(value.at) > 8.64e15 ||
      (value.timezone !== undefined && !text(value.timezone, 100))) return false;
  if (value.kind === 'box-open' || value.kind === 'box-close') return validInnerBox(value.innerBox);
  if (!text(value.scanId) || value.scanId === value.id) return false;
  if (value.scanSequence !== undefined && (!Number.isSafeInteger(value.scanSequence) || value.scanSequence < 1 || value.scanSequence >= sequence)) return false;
  if(value.kind==='reclassify')return Number.isSafeInteger(value.scanSequence)&&value.scanSequence>=1&&value.scanSequence<sequence&&
    validInnerBox(value.innerBox)&&validCapturedProduct(value.product)&&value.product.known&&value.outcome==='accepted'&&
    record(value.reference)&&Object.keys(value.reference).sort().join(',')==='after,before'&&
    /^[a-f0-9]{64}$/u.test(value.reference.before)&&/^[a-f0-9]{64}$/u.test(value.reference.after)&&value.reference.before!==value.reference.after&&
    Object.keys(value).every(key=>['kind','id','sequence','at','timezone','scanId','scanSequence','innerBox','product','outcome','reference'].includes(key));
  if (value.kind === 'undo') return validCaseQuantity(value.before);
  if (value.kind === 'adjust') return validCaseQuantity(value.before) && validCaseQuantity(value.quantity) &&
    value.before !== value.quantity;
  return value.kind === 'scan' && text(value.input) && (value.unit === 'each' || value.unit === 'case') &&
    validCaseQuantity(value.quantity) && (value.unit !== 'each' || value.quantity === 1) &&
    validCapturedProduct(value.product) && ['accepted', 'excess', 'unexpected'].includes(value.outcome) &&
    (value.inputSource === undefined || value.inputSource === 'camera') &&
    (value.innerBox === undefined || (value.unit === 'each' && validInnerBox(value.innerBox)));
}

/** @param {InspectionAction} action */
export function actionSize(action) {
  const textSize = action.kind === 'scan'||action.kind==='reclassify'
    ? (action.kind==='scan'?action.input.length:128) + action.product.sku.length + action.product.barcode.length + action.product.name.length + (action.product.brand?.length || 0)
    : 0;
  // Conservative worst-case UTF-8/JSON budget, not a measurement of IDB allocation.
  return 384 + 6 * textSize;
}

/**
 * Validate linkage and effective quantities without consulting a new reference.
 * A partial capture may start with a pre-existing scan or omit its later actions.
 * @param {InspectionAction[]} actions @param {ActionManifest} manifest
 * @param {{id:string, unit?:string, qty?:number, caseUnitsOverride?:number, recordedCaseQuantity?:number,value?:string,at?:number,innerBox?:number,product?:import('./inspection-completion-record.js').CapturedProduct}[]} effective
 */
export function validateActionCoverage(actions, manifest, effective) {
  if (!isActionManifest(manifest) || actions.length !== manifest.count) return false;
  const ids = new Set(), seen = new Set();
  /** @type {Map<string, {quantity:number, unit:'each'|'case'}>} */
  const quantities = new Map();
  let bytes = 0,open=0,reclassified=false;
  /** @type {Map<string, {action:Extract<InspectionAction,{kind:'scan'}>, product:import('./inspection-completion-record.js').CapturedProduct}>} */
  const originals=new Map();
  const equalProduct=(/** @type {any} */ a,/** @type {any} */ b)=>!!a&&!!b&&a.known===b.known&&a.sku===b.sku&&a.barcode===b.barcode&&a.name===b.name&&(a.brand||'')===(b.brand||'');
  for (let index = 0; index < actions.length; index++) {
    const action = actions[index];
    if (!isInspectionAction(action, index + 1) || ids.has(action.id)) return false;
    ids.add(action.id);
    bytes += actionSize(action);
    if (action.kind === 'scan') {
      if (seen.has(action.scanId)) return false;
      seen.add(action.scanId);
      quantities.set(action.scanId, {quantity:action.quantity, unit:action.unit});
      originals.set(action.scanId,{action,product:action.product});
    } else if(action.kind==='box-open'||action.kind==='box-close'){
      if(manifest.version===2){
        if(action.kind==='box-open'){if(open)return false;open=action.innerBox;}
        else {if(open!==action.innerBox)return false;open=0;}
      }
    } else if(action.kind==='reclassify'){
      const source=originals.get(action.scanId),prior=quantities.get(action.scanId);
      if(manifest.version!==2||reclassified||!prior||prior.unit!=='each'||prior.quantity!==1||!source||source.product.known||
        source.action.sequence!==action.scanSequence||source.action.outcome!=='unexpected'||source.action.innerBox!==action.innerBox||open!==action.innerBox)return false;
      originals.set(action.scanId,{action:source.action,product:action.product});reclassified=true;
    } else if (action.kind === 'adjust' || action.kind === 'undo') {
      const prior = quantities.get(action.scanId);
      if (action.scanSequence !== undefined) {
        const source = actions[action.scanSequence-1];
        if (source?.kind !== 'scan' || source.scanId !== action.scanId) return false;
      }
      if ((!prior && (seen.has(action.scanId) || !manifest.partial)) ||
          (prior && (prior.quantity !== action.before || (action.kind === 'adjust' && prior.unit !== 'case')))) return false;
      if (action.kind === 'adjust') quantities.set(action.scanId, {quantity:action.quantity, unit:'case'});
      else { quantities.delete(action.scanId); seen.add(action.scanId); }
    }
  }
  if ((manifest.version===2)!==reclassified)return false;
  if (manifest.bytes !== bytes || (actions.at(-1)?.id ?? null) !== manifest.lastId) return false;
  if (manifest.partial) return true;
  if (quantities.size !== effective.length) return false;
  // Map iteration preserves the order of surviving observations, including time ties.
  return [...quantities].every(([id, action], index) => {
    const event = effective[index];
    const quantity = event.qty ?? event.caseUnitsOverride ?? event.recordedCaseQuantity ?? (event.unit === 'each' ? 1 : null);
    const original=originals.get(id);
    return event.id === id && event.unit === action.unit && quantity === action.quantity&&
      (manifest.version===1||!!original&&event.value===original.action.input&&event.at===original.action.at&&event.innerBox===original.action.innerBox&&equalProduct(event.product,original.product));
  });
}

/** @param {string} recordKey @param {string} revision @param {number} page */
export const inspectionActionPageKey = (recordKey, revision, page) => JSON.stringify(['inspection-action-page', recordKey, revision, page]);

/** @param {IDBObjectStore} store @param {string} key @param {string} revision @param {string} completedAt @param {CapturedInspectionEvidence} capture */
export function writeInspectionActionPages(store, key, revision, completedAt, capture) {
  for (let start = 0; start < capture.actions.length; start += actionsPerPage) {
    const page = start / actionsPerPage;
    store.put({
      key: inspectionActionPageKey(key, revision, page),
      kind: 'inspection-action-page', completedAt, revision, workId: capture.evidence.workId,
      actions: capture.actions.slice(start, start + actionsPerPage),
    });
  }
}

/** @param {unknown} raw @param {string} key @param {string} revision @param {InspectionEvidence} evidence @param {number} index */
export function decodeInspectionActionPage(raw, key, revision, evidence, index) {
  const start = index * actionsPerPage;
  if (!record(raw) || raw.key !== key || raw.kind !== 'inspection-action-page' || raw.revision !== revision ||
      raw.workId !== evidence.workId || !Array.isArray(raw.actions) ||
      raw.actions.length !== Math.min(actionsPerPage, evidence.count - start) ||
      !raw.actions.every((action, position) => isInspectionAction(action, start + position + 1)&&(evidence.version===2||action.kind!=='reclassify'))) return null;
  return /** @type {InspectionAction[]} */ (raw.actions);
}
