// Pure transitions. The persistence owner must apply these under a scoped CAS
// and publish the new revision with its work checkpoint in one transaction.

import { splitCompletionMatches } from './split-completion.js';

const text = value => typeof value === 'string' && value.length > 0;
const stamp = value => text(value) && Number.isFinite(Date.parse(value));
const copy = value => structuredClone(value);
const version = 1;
const validRevision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;

function validScope(scope) {
  return scope && ['workspace', 'reference', 'batch', 'receipt'].every(key => text(scope[key]));
}

function sameScope(a, b) {
  return validScope(a) && validScope(b) && ['workspace', 'reference', 'batch', 'receipt'].every(key => a[key] === b[key]);
}

function validEvents(events, scope) {
  if (!Array.isArray(events)) return false;
  const ids = new Set();
  for (const event of events) {
    if (!event || !text(event.id) || ids.has(event.id) || event.receipt !== scope.receipt ||
      event.batch !== scope.batch || !Number.isSafeInteger(event.qty ?? 1) || (event.qty ?? 1) < 1) return false;
    ids.add(event.id);
  }
  return true;
}

function validCompletion(entry, scope) {
  return entry && entry.batch === scope.batch && entry.receipt === scope.receipt &&
    text(entry.signature) && stamp(entry.at) && ['matched', 'difference'].includes(entry.outcome);
}

function validAttempt(attempt, scope) {
  return attempt && text(attempt.id) && validCompletion(attempt.completion, scope) &&
    validEvents(attempt.events, scope);
}

export function validLineage(lineage) {
  if (lineage?.version !== version || !validRevision(lineage.revision) || !validScope(lineage.scope) ||
    !Array.isArray(lineage.history) || !lineage.history.length) return false;
  const ids = new Set();
  for (const attempt of lineage.history) {
    if (!validAttempt(attempt, lineage.scope) || ids.has(attempt.id) ||
      !sealMatches(attempt.completion, lineage.scope, attempt.events)) return false;
    ids.add(attempt.id);
  }
  const { draft, history, scope } = lineage;
  return draft === null || (
    draft && text(draft.id) && !ids.has(draft.id) && draft.predecessor === history.at(-1).id &&
    ['seed', 'recount'].includes(draft.mode) && validEvents(draft.events, scope)
  );
}

export function returnLineageKey(scope) {
  return validScope(scope)
    ? JSON.stringify(['return-reinspection', scope.workspace, scope.reference, scope.batch, scope.receipt])
    : null;
}

// Admit only the exact historical evidence originally signed off. Pending
// allocations need their own preserved projection before that case is enabled.
export function createReturnLineage(scope, snapshot, pending) {
  if (!validScope(scope) || !validAttempt(snapshot, scope) ||
    !Array.isArray(pending) || pending.length ||
    !sealMatches(snapshot.completion, scope, snapshot.events)) return { status: 'invalid' };
  return { status: 'created', lineage: copy({ version, scope, revision: 0, history: [snapshot], draft: null }) };
}

function sealMatches(completion, scope, events) {
  return /^[a-f0-9]{64}$/.test(scope.reference) && splitCompletionMatches({
    ...completion, originalBatch: completion.originalBatch || scope.batch,
  }, scope.reference, events, []);
}

function authorize(lineage, expected) {
  if (!validLineage(lineage) || !sameScope(lineage.scope, expected?.scope) || !validRevision(expected?.revision)) return 'invalid';
  if (lineage.revision !== expected.revision || lineage.history.at(-1).id !== expected.predecessor) return 'stale';
  return null;
}

export function openReturnCorrection(lineage, expected, { id, mode } = {}) {
  const denied = authorize(lineage, expected);
  if (denied) return { status: denied };
  if (lineage.draft) return { status: 'resume', lineage: copy(lineage) };
  if (!text(id) || lineage.history.some(attempt => attempt.id === id) || !['seed', 'recount'].includes(mode)) {
    return { status: 'invalid' };
  }
  const source = lineage.history.at(-1);
  const draft = { id, mode, predecessor: source.id, events: mode === 'seed' ? copy(source.events) : [] };
  return { status: 'opened', lineage: copy({ ...lineage, revision: lineage.revision + 1, draft }) };
}

export function saveReturnCorrection(lineage, expected, events) {
  const denied = authorize(lineage, expected);
  if (denied) return { status: denied };
  if (!lineage.draft || lineage.draft.id !== expected.attempt) return { status: 'stale' };
  if (!validEvents(events, lineage.scope)) return { status: 'invalid' };
  const draft = { ...lineage.draft, events };
  return { status: 'saved', lineage: copy({ ...lineage, revision: lineage.revision + 1, draft }) };
}

// Call only after the regular comparison and completion evidence checks.
export function finishReturnCorrection(lineage, expected, completion) {
  if (validLineage(lineage) && sameScope(lineage.scope, expected?.scope) && text(expected?.attempt) &&
    lineage.history.some(attempt => attempt.id === expected.attempt)) return { status: 'already-finished' };
  const denied = authorize(lineage, expected);
  if (denied) return { status: denied };
  if (!lineage.draft || lineage.draft.id !== expected.attempt) return { status: 'stale' };
  if (!validCompletion(completion, lineage.scope) || !lineage.draft.events.length ||
    completion.originalBatch || !sealMatches(completion, lineage.scope, lineage.draft.events)) return { status: 'invalid' };
  const history = [...lineage.history, { id: lineage.draft.id, completion, events: lineage.draft.events }];
  return { status: 'finished', lineage: copy({ ...lineage, revision: lineage.revision + 1, history, draft: null }) };
}

// The caller supplies the same work's current events. Only the exact logical
// ASN is replaced (never union version history into effective counts).
export function effectiveReturnEvents(lineage, scope, workEvents) {
  if (!validLineage(lineage) || !sameScope(lineage.scope, scope) || !Array.isArray(workEvents)) return null;
  const { batch, receipt } = scope;
  const selected = event => event?.batch === batch && event?.receipt === receipt;
  const accepted = copy(lineage.history.at(-1).events);
  const byId = new Map(accepted.map(event => [event.id, event]));
  const result = [];
  const ids = new Set();
  for (const event of workEvents) {
    if (!text(event?.id) || ids.has(event.id)) return null;
    ids.add(event.id);
    if (!selected(event)) {
      if (byId.has(event.id)) return null;
      result.push(event);
    } else if (byId.has(event.id)) {
      result.push(byId.get(event.id));
      byId.delete(event.id);
    }
  }
  return [...result, ...byId.values()];
}
