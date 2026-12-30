import { codeKey, matchCartonScan } from '../../domain/carton-verification.js';
import { maxCompletionEvents } from '../../platform/inspection-completion-record.js';

export const defaultNextBoxCode = 'NEXT BOX';

// Capacity is a target, not an inferred physical boundary. A command must never
// shadow any known product or carton identifier supplied by the caller.
export function looseBoxPreferences(capacity, command, occupied = []) {
  const code = codeKey(command);
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > maxCompletionEvents ||
      !code || code.length > 200 || /[\u0000-\u001f\u007f]/u.test(code) ||
      code === '[' || code === ']' || [...occupied].some(value => codeKey(value) === code)) return null;
  return {capacity, command:code};
}

const nonempty = value => typeof value === 'string' && !!value && value.length <= 200;
const sameBinding = (first, second) => first.workId === second?.workId &&
  first.cartonId === second.cartonId && first.revision === second.revision &&
  first.referenceRevision === second.referenceRevision && first.innerBox === second.innerBox;

// The caller supplies the projected exact active scope and the reviewed
// candidate reference; this pure plan never mutates the active reference,
// scan ledger, persistence, or closed boxes. Prior retained counts consume
// the candidate allowance. A reassignment of a known scan is not permitted.
export function planLooseBoxRecheck({binding, group, box, held, prior}) {
  if (!binding || ![binding.workId,binding.cartonId,binding.revision,binding.referenceRevision].every(nonempty) ||
      !Number.isSafeInteger(binding.innerBox) || binding.innerBox < 1 ||
      !Array.isArray(held) || !held.length || held.length > maxCompletionEvents ||
      !Array.isArray(prior) || prior.length + held.length > maxCompletionEvents) return null;
  const used = new Map(), ids = new Set(), plan = [];
  for (const event of prior) {
    if (!nonempty(event?.id) || ids.has(event.id) || !Number.isSafeInteger(event.qty) || event.qty < 1 ||
        event.innerBox === binding.innerBox) return null;
    ids.add(event.id);
    if (event.key == null) continue;
    const count = (used.get(event.key) || 0) + event.qty;
    if (!Number.isSafeInteger(count)) return null;
    used.set(event.key,count);
  }
  for (const event of held) {
    if (!nonempty(event?.id) || ids.has(event.id) || !nonempty(event.value) || event.qty !== 1 ||
        event.unit !== 'each' || event.innerBox !== binding.innerBox) return null;
    ids.add(event.id);
    const match = matchCartonScan(group,box,event.value);
    if (match.status === 'empty' || match.status === 'conflict' || match.status === 'wrong-unit' ||
        (event.key != null && match.key != null && event.key !== match.key)) return null;
    const amount = used.get(match.key) || 0;
    const keep = match.key != null && match.coverageEligible && amount < match.expected;
    if (keep) used.set(match.key,amount+1);
    plan.push(Object.freeze({id:event.id,value:event.value,key:keep?match.key:null,name:match.name||event.name||'',sku:match.sku||event.sku||'',barcode:match.barcode||event.barcode||event.value,action:keep?'keep':'separate'}));
  }
  return Object.freeze({binding:Object.freeze({...binding}),items:Object.freeze(plan),checked:Object.freeze([]),pending:null});
}

// Repeated legitimate identical barcodes consume distinct original evidence
// slots, never create additional evidence. Software cannot identify distinct
// physical units that share the same barcode.
export function scanLooseBoxRecheck(state, binding, input) {
  if (!state || !sameBinding(state.binding,binding)) return {status:'stale',state};
  if (state.pending) return {status:'separation-required',state};
  const value = codeKey(input), checked = new Set(state.checked);
  const item = state.items.find(entry => entry.value === value && !checked.has(entry.id));
  if (!item) return {status:'not-held-or-exhausted',state};
  if (item.action === 'separate') return {status:'separate',state:Object.freeze({...state,pending:item.id})};
  return {status:'accepted',state:Object.freeze({...state,checked:Object.freeze([...state.checked,item.id])})};
}

// This must be invoked by a deliberate physical-separation confirmation,
// not by ordinary scanner input or a scanner's Enter suffix.
export function confirmLooseBoxSeparation(state,binding,id) {
  if (!state || !sameBinding(state.binding,binding) || !id || state.pending !== id) return null;
  return Object.freeze({...state,pending:null,checked:Object.freeze([...state.checked,id])});
}

// A complete plan is only an input to a durable, exact-revision transaction.
// It is deliberately NOT an unlock flag.
export function looseBoxCommitPlan(state,binding) {
  if (!state || !sameBinding(state.binding,binding) || state.pending || state.checked.length !== state.items.length ||
      new Set(state.checked).size!==state.items.length || state.items.some(item=>!state.checked.includes(item.id))) return null;
  return {binding:state.binding,keep:state.items.filter(item=>item.action==='keep'),separate:state.items.filter(item=>item.action==='separate')};
}
