import { cartonRows, codeKey, matchCartonScan, matchCapturedCartonProduct, pieceVerificationEvidence } from '../../domain/carton-verification.js';
import { getIndex, masterInfo, quantityOutcome } from '../../domain/reconcile.js';
import { maxCompletionEvents, validCapturedProduct, validInnerBox, validCaseQuantity } from '../../platform/inspection-completion-record.js';
import { captureInventoryObservation, sameInventoryObservation, validInventoryObservation } from '../../platform/inventory-observation.js';
import { actionBudget, maxInspectionActions } from '../../platform/inspection-action-history.js';
import { createOutboundActionLedger } from './action-ledger.js';
import { planLooseBoxRecheck, looseBoxCommitPlan, looseBoxPreferences } from './loose-box-recheck.js';

const methodFor = box => box === null ? 'whole' : 'box';
const emptyCounts = () => ({ counts: new Map(), unknown: new Map() });
const emptyProgress = () => ({ covered: 0, excess: 0, unverified: 0 });
const emptyScope = () => ({ ...emptyCounts(), unknownCount: 0, events: [], progress: emptyProgress(), overages: [], innerOpen: 0, innerNext: 1, innerCounts: new Map(), fullCount: 0 });
const emptyJob = box => ({ method: methodFor(box), scopes: new Map(), events: [], totals: emptyCounts(), progress: emptyProgress(), done: new Set(), reviewed: new Set() });
const noMarkers = [];
const totalProgress = progress => progress.covered + progress.excess + progress.unverified;

// Product identity is a display lookup only; a known out-of-scope item still counts as unexpected.
export function createCartonProductReadout(getCatalog){
  let reference;
  return row=>{
    if(!row||(!row.unregistered&&row.result!=='unexpected'))return row;
    const sku=getCatalog();
    if(!sku?.length)return row;
    if(reference?.sku!==sku)reference={sku};
    const code=row.value||row.barcode;
    if(!code)return row;
    const product=masterInfo(reference,{kind:'code',barcode:code});
    if(!product.found||product.conflict)return row;
    return {...row,name:product.name||row.name,brand:product.brand||row.brand,sku:product.sku||row.sku,
      barcode:getIndex(reference).catalogBarcodes.get(product.sku)||row.barcode||(code===product.sku?'':code)};
  };
}


function addProgress(target, contribution, direction = 1) {
  for (const key of Object.keys(target)) target[key] += direction * contribution[key];
}

function tallyProgress(progress, event, delta) {
  if (!event.coverageEligible) progress.unverified += delta * event.qty;
  else {
    progress.covered += delta * event.covered;
    progress.excess += delta * (event.qty - event.covered);
  }
}

function tally(projection, event, delta) {
  const map = event.key === null ? projection.unknown : projection.counts;
  const key = event.key === null ? event.value : event.key;
  const count = (map.get(key) || 0) + delta * event.qty;
  if (count === 0) map.delete(key);
  else map.set(key, count);
}

function recordScan(current, active, mode, group, box, value, at, unit, identify, caseUnitsOverride, innerBox, product) {
  const match = product?matchCapturedCartonProduct(group,box,product,value,unit==='case'?caseUnitsOverride:1):
    matchCartonScan(group, box, value, 0, unit, caseUnitsOverride);
  if (match.status === 'conflict' || match.status === 'wrong-unit' || match.status === 'case-size') return match.status;
  if (match.status === 'empty') return null;
  // Carry the catalog-derived quantity with the event so replay retains the recorded count.
  const recordedUnits = caseUnitsOverride ?? match.catalogDefault;
  const qty = match.qty || 1, prior = match.key === null ? active.unknownCount : active.counts.get(match.key) || 0;
  const count = prior + qty, totals = match.key === null ? current.totals.unknown : current.totals.counts;
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger((totals.get(match.key ?? value) || 0) + qty) ||
      !Number.isSafeInteger(totalProgress(current.progress) + qty)) return null;
  const result = match.key === null ? 'unexpected' : quantityOutcome(prior, match.expected, qty);
  const event = {
    id: identify(), box, key: match.key, value: match.value, result, at, name: match.name, brand: match.brand, sku: match.sku,
    barcode: match.barcode, count, expected: match.expected, coverageEligible: match.coverageEligible, qty, unit,
    ...(recordedUnits === undefined ? {} : {caseUnitsOverride: recordedUnits}),
    ...(product ? {product} : {}),
    ...(innerBox === undefined ? {} : {innerBox}),
    covered: match.coverageEligible ? Math.min(qty, Math.max(0, match.expected - prior)) : 0,
  };
  if (innerBox !== undefined) {
    active.innerCounts.set(innerBox, (active.innerCounts.get(innerBox) || 0) + 1);
    active.innerNext = Math.max(active.innerNext, innerBox + 1);
  }
  if (unit === 'case') active.fullCount++;
  active.events.push(event);
  current.events.push(event);
  if (event.key === null) active.unknownCount++;
  tally(active, event, 1);
  tally(current.totals, event, 1);
  if (mode === 'outbound') {
    tallyProgress(active.progress, event, 1);
    tallyProgress(current.progress, event, 1);
    if (event.coverageEligible && result === 'excess') {
      active.overages.push({ covered: active.progress.covered, position: active.events.length, at: event.at,
        name: event.name, brand: event.brand, code: event.sku || event.barcode || event.value,
        actual: count, expected: match.expected, delta: count - match.expected });
    }
  }
  return result;
}

function replayCompletion(mode, group, box, events, draft = false) {
  if (!Array.isArray(events) || !events.length || events.length > maxCompletionEvents) return null;
  const replay = emptyJob(box), active = emptyScope(), ids = new Set();
  for (const event of events) {
    if (!event || typeof event.value !== 'string' || !event.value.trim() || event.value.length > 200 ||
        !Number.isFinite(event.at) || Math.abs(event.at) > 8.64e15 ||
        (event.unit !== undefined && event.unit !== 'each' && (event.unit !== 'case' || mode !== 'outbound')) ||
        (event.id !== undefined && (typeof event.id !== 'string' || !event.id || ids.has(event.id)))) return null;
    if (event.innerBox !== undefined && (mode !== 'outbound' || event.unit !== 'each' || !validInnerBox(event.innerBox))) return null;
    if(event.observation!==undefined&&(mode!=='inventory'||!validInventoryObservation(event.observation,event.at)))return null;
    if(event.product!==undefined&&(mode!=='outbound'||!validCapturedProduct(event.product)||
      (event.unit==='case'&&(!validCaseQuantity(event.caseUnitsOverride)))))return null;
    const id = event.id ?? 'legacy:' + replay.events.length;
    if (ids.has(id)) return null;
    ids.add(id);
    const result = recordScan(replay, active, mode, group, box, event.value, event.at, event.unit || 'each', () => id, event.caseUnitsOverride, event.innerBox, event.product);
    if (!result || result === 'conflict' || result === 'wrong-unit' || result === 'case-size') return null;
    if(event.observation)active.events.at(-1).observation=event.observation;
  }
  replay.scopes.set(box, active);
  if(!draft)replay.done.add(box);
  return replay;
}

export function projectCartonCompletion(mode, group, box, events, previousInterpretation = false) {
  if (previousInterpretation && mode === 'outbound') {
    const currentRows = group.boxes.get(box);
    if (!currentRows) return null;
    const previousRows = new Map([...currentRows].map(([key, { caseInput, catalogPack, ...row }]) => [key, row]));
    const previousGroup = { ...group, boxes: new Map([[box, previousRows]]) };
    for (const event of events) {
      if (event.unit !== 'case' || event.product) continue;
      const previous = matchCartonScan(previousGroup, box, event.value, 0, event.unit, event.caseUnitsOverride);
      const current = matchCartonScan(group, box, event.value, 0, event.unit, event.caseUnitsOverride);
      if (!previous.key || !current.key || previous.key !== current.key || previous.qty !== current.qty) return null;
    }
  }
  return replayCompletion(mode, group, box, events)?.progress ?? null;
}

export function createCartonWork(now = Date.now, newEventId = () => crypto.randomUUID()) {
  const sources = new Map(), ledger = createOutboundActionLedger();
  const actionsFor = active => active.actions ??= ledger.empty();
  const jobKey = (mode, group) => mode === 'outbound' ? JSON.stringify([group.id, group.external || '']) : group.id;
  const job = (mode, group) => sources.get(mode)?.jobs.get(jobKey(mode, group));
  function rememberJob(mode, group, work) {
    if (mode === 'outbound') work.order = { id: group.id, external: group.external };
    sources.get(mode).jobs.set(jobKey(mode, group), work);
  }
  const scope = (mode, group, box) => job(mode, group)?.scopes.get(box);

  function connect(mode, name, index, preserveJobs=false) {
    const jobs=preserveJobs?sources.get(mode)?.jobs:null;
    sources.set(mode, { reference: { name, index }, jobs:jobs||new Map() });
  }
  function canScan(mode, group, box) {
    const current = job(mode, group);
    return (!current?.events.length && !current?.done.size && !current?.reviewed.size) || current.method === methodFor(box);
  }
  function completed(mode, group, box) {
    return !!job(mode, group)?.done.has(box);
  }
  function locked(mode, group, box) {
    return completed(mode, group, box) || !!job(mode, group)?.reviewed.has(box);
  }
  const heldScope = active => !!(active?.managedLoose && active.innerOpen && active.looseHold);
  const looseHeld = (mode,group,box) => heldScope(scope(mode,group,box));
  function scan(mode, group, box, input, time = now(), unit = 'each', caseUnitsOverride, inputSource) {
    const value = codeKey(input);
    if (!value || value.length > 200 || !canScan(mode, group, box) || locked(mode, group, box) || looseHeld(mode,group,box)) return null;
    const current = job(mode, group) || emptyJob(box);
    const active = current.scopes.get(box) || emptyScope();
    if (mode === 'outbound' && unit === 'case' && active.innerOpen && !active.managedLoose) return null;
    const innerBox = mode === 'outbound' && unit === 'each' && active.innerOpen ? active.innerOpen : undefined;
    if(mode==='outbound'&&active.managedLoose){
      const match=matchCartonScan(group,box,value,0,unit,caseUnitsOverride),audit=actionsFor(active);
      const undoReserve=(active.innerCounts.get(active.innerOpen)||0)+Number(innerBox!==undefined)+2;
      const characters=value.length+(match.sku?.length||0)+(match.barcode?.length||0)+(match.name?.length||0)+(match.brand?.length||0);
      if(audit.partial||audit.actions.length+undoReserve+1>maxInspectionActions||
         audit.bytes+384*(undoReserve+1)+6*characters>actionBudget)return 'managed-capacity';
    }
    const result = recordScan(current, active, mode, group, box, value, time, mode === 'outbound' ? unit : 'each', newEventId, mode === 'outbound' ? caseUnitsOverride : undefined, innerBox);
    if (result && result !== 'conflict' && result !== 'wrong-unit' && result !== 'case-size') {
      if (current.events.length === 1 && !current.done.size && !current.reviewed.size) current.method = methodFor(box);
      const event=active.events.at(-1);
      if(active.managedLoose&&event.innerBox===active.innerOpen&&result==='unexpected')active.looseHold=true;
      if (mode === 'outbound') ledger.scan(actionsFor(active), event, inputSource);
      else event.observation=captureInventoryObservation(event,inputSource);
      current.scopes.set(box, active);
      rememberJob(mode, group, current);
    }
    return result;
  }
  function undo(mode, group, box) {
    const current = job(mode, group), active = scope(mode, group, box);
    if (!active?.events.length || locked(mode, group, box) || heldScope(active)) return false;
    const event = active.events.pop();
    if (mode === 'outbound') ledger.append(actionsFor(active), 'undo', now(), {scanId:event.id,before:event.qty});
    if (event.unit === 'case') active.fullCount--;
    if (event.innerBox !== undefined) {
      const remaining = active.innerCounts.get(event.innerBox) - 1;
      if (remaining) active.innerCounts.set(event.innerBox, remaining);
      else active.innerCounts.delete(event.innerBox);
    }
    current.events.splice(current.events.lastIndexOf(event), 1);
    tally(active, event, -1);
    if (mode === 'outbound') {
      tallyProgress(active.progress, event, -1);
      tallyProgress(current.progress, event, -1);
      if (event.coverageEligible && event.result === 'excess') active.overages.pop();
    }
    if (event.key !== null) tally(current.totals, event, -1);
    else {
      active.unknownCount--;
      // Preserve the order of the surviving unknown scans.
      current.totals.unknown.clear();
      for (const entry of current.events) if (entry.key === null) tally(current.totals, entry, 1);
    }
    if (!current.events.length && !current.done.size && !current.reviewed.size && ![...current.scopes.values()].some(entry => entry.innerOpen || entry.actions?.scanned)) sources.get(mode).jobs.delete(jobKey(mode, group));
    return true;
  }
  function reviseCaseUnits(group, box, id, quantity) {
    const mode = 'outbound', current = job(mode, group), active = scope(mode, group, box);
    const target = active?.events.find(event => event.id === id);
    if (!target || target.unit !== 'case' || locked(mode, group, box) || heldScope(active) || !validCaseQuantity(quantity)) return false;
    if (target.qty === quantity) return true;
    const total = totalProgress(current.progress) - target.qty + quantity;
    const skuTotal = (current.totals.counts.get(target.key) || 0) - target.qty + quantity;
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(skuTotal)) return false;
    const snapshot = completionSnapshot(mode, group, box).map(event => event.id === id ? { ...event, caseUnitsOverride: quantity } : event);
    const replay = replayCompletion(mode, group, box, snapshot);
    if (!replay) return false;
    addProgress(current.progress, active.progress, -1);
    addProgress(current.progress, replay.progress);
    for (const event of active.events) tally(current.totals, event, -1);
    for (const event of replay.events) tally(current.totals, event, 1);
    const replacement = new Map(replay.events.map(event => [event.id, event]));
    current.events = current.events.map(event => event.box === box ? replacement.get(event.id) : event);
    const updated = replay.scopes.get(box);
    updated.innerOpen = active.innerOpen;updated.innerNext = active.innerNext;updated.managedLoose=active.managedLoose;updated.looseBoxSettings=active.looseBoxSettings;
    updated.actions = actionsFor(active);
    ledger.append(updated.actions, 'adjust', now(), {scanId:id,before:target.qty,quantity});
    current.scopes.set(box, updated);
    return true;
  }
  function completionSnapshot(mode, group, box, captureQuantity = false) {
    return scope(mode, group, box)?.events.map(({ id, value, at, unit, qty, caseUnitsOverride, innerBox, product, observation }) => ({ id, value, at, unit,
      ...(captureQuantity && unit === 'case' && caseUnitsOverride === undefined ? { recordedCaseQuantity: qty } : {}),
      ...(caseUnitsOverride === undefined ? {} : {caseUnitsOverride}), ...(innerBox === undefined ? {} : {innerBox}), ...(product ? {product} : {}), ...(observation ? {observation} : {}) })) || [];
  }
  function inventoryCheckpoint(group, box) {
    const active = scope('inventory', group, box);
    return active?.events.length ? () => active.events.map(({ id, value, at, unit, observation }) => ({ id, value, at, unit, ...(observation?{observation}:{}) })) : null;
  }
  function restoreInventoryCheckpoint(group, box, events) {
    if (scope('inventory', group, box)?.events.length || locked('inventory', group, box) || !canScan('inventory', group, box)) return false;
    const replay = replayCompletion('inventory', group, box, events, true);
    if (!replay) return false;
    const current = job('inventory', group) || emptyJob(box);
    current.scopes.set(box, replay.scopes.get(box));
    for (const event of replay.events) { current.events.push(event); tally(current.totals, event, 1); }
    rememberJob('inventory', group, current);
    return true;
  }
  function activateInventoryCorrection(group, box, events) {
    const mode='inventory',current=job(mode,group);
    if (!current?.done.has(box)||current.reviewed.has(box)||current.method!==methodFor(box)) return false;
    const replay=events.length?replayCompletion(mode,group,box,events,true):emptyJob(box);
    if(!replay)return false;
    evictCompletion(mode,group,box);
    current.done.delete(box);
    current.scopes.set(box,replay.scopes.get(box)??emptyScope());
    for(const event of replay.events){current.events.push(event);tally(current.totals,event,1);}
    return true;
  }
  function snapshotDraft(active) {
    return {innerOpen:active.innerOpen,innerNext:active.innerNext, ...(active.managedLoose?{managedLoose:true,looseBoxSettings:active.looseBoxSettings}:{}), actionCapture:ledger.checkpoint(actionsFor(active)), events:active.events.map(e=>({
      id:e.id,value:e.value,at:e.at,unit:e.unit,...(e.unit==='case'?{caseUnitsOverride:e.qty}:{}),
      ...(e.innerBox===undefined?{}:{innerBox:e.innerBox}),
      product:e.product??{known:e.key!==null,sku:e.sku||'',barcode:e.barcode||'',name:e.name||'',...(e.brand?{brand:e.brand}:{})},
    }))};
  }
  function draftCheckpoint(group, box) {
    const active = scope('outbound', group, box);
    return active && (active.events.length || active.actions?.scanned) ? () => snapshotDraft(active) : null;
  }
  function draftSnapshot(group, box) {
    return draftCheckpoint(group, box)?.() ?? null;
  }
  function* outboundDrafts(){
    for (const current of sources.get('outbound')?.jobs.values() || []) {
      for (const [box, active] of current.scopes) {
        const order = current.order;
        if ((active.events.length || active.actions?.scanned) && !locked('outbound', order, box)) yield { order, box, state: draftSnapshot(order, box) };
      }
    }
  }
  function removeScope(group,box) {
    const current=job('outbound',group),active=scope('outbound',group,box);
    if(!active)return;
    addProgress(current.progress,active.progress,-1);
    for(const event of active.events)tally(current.totals,event,-1);
    current.events=current.events.filter(event=>event.box!==box);
    current.scopes.delete(box);
  }
  function restoreDraft(group,box,draft,correction=false) {
    const completed=job('outbound',group);
    if(!group.boxes.has(box)||(correction?(!completed?.done.has(box)||completed.reviewed.has(box)):locked('outbound',group,box)))return false;
    const captured = ledger.restore(draft);
    if (!captured) return false;
    const replay=draft.events.length ? replayCompletion('outbound',group,box,draft.events,true) : emptyJob(box);
    if(!replay)return false;
    const current=job('outbound',group)||emptyJob(box);
    const old=scope('outbound',group,box);
    if(!Number.isSafeInteger(totalProgress(current.progress)-totalProgress(old?.progress||emptyProgress())+totalProgress(replay.progress)))return false;
    removeScope(group,box);
    if(correction)current.done.delete(box);
    const active=replay.scopes.get(box) ?? emptyScope();
    active.actions = captured;
    active.managedLoose = draft.managedLoose === true;
    active.looseBoxSettings = draft.looseBoxSettings;
    active.innerOpen=validInnerBox(draft.innerOpen)?draft.innerOpen:0;
    active.looseHold=active.managedLoose&&!!active.innerOpen&&active.events.some(event=>event.innerBox===active.innerOpen&&event.result==='unexpected');
    active.innerNext=Math.max(active.innerNext,active.innerOpen+1,validInnerBox(draft.innerNext)?draft.innerNext:1);
    current.scopes.set(box,active);
    for(const event of active.events){current.events.push(event);tally(current.totals,event,1);}
    addProgress(current.progress,replay.progress);
    rememberJob('outbound', group, current);
    return true;
  }
  function moveDraft(previousOrder, group, box, draft) {
    if (!restoreDraft(group, box, draft)) return false;
    if (jobKey('outbound', previousOrder) !== jobKey('outbound', group)) removeScope(previousOrder, box);
    return true;
  }
  function sameCapturedProduct(first, second) {
    const a = first.product, b = second.product;
    // Earlier saves carried no captured-product payload. Their identity is
    // compared through the verified replay under this reference.
    if (!a || !b) return true;
    return a.known === b.known && a.sku === b.sku && a.barcode === b.barcode &&
      a.name === b.name && (a.brand || '') === (b.brand || '');
  }
  function matchesCompletion(mode, group, box, events) {
    const local = scope(mode, group, box)?.events;
    if (!local || local.length !== events.length) return false;
    const persisted = replayCompletion(mode, group, box, events)?.events;
    if (!persisted) return false;
    return local.every((event, i) => {
      const saved = persisted[i];
      return event.id === saved.id && event.value === saved.value && event.at === saved.at &&
        event.unit === saved.unit && event.qty === saved.qty && event.innerBox === saved.innerBox &&
        event.key === saved.key && event.sku === saved.sku && event.barcode === saved.barcode &&
        event.name === saved.name && event.brand === saved.brand && event.coverageEligible === saved.coverageEligible &&
        sameCapturedProduct(event, saved) && sameInventoryObservation(event.observation,saved.observation);
    });
  }
  function restoreCompletion(mode, group, box, events) {
    if (scope(mode, group, box)?.events.length || !canScan(mode, group, box)) return false;
    const replay = replayCompletion(mode, group, box, events);
    if (!replay) return false;
    const current = job(mode, group);
    if (!current) {
      rememberJob(mode, group, replay);
      return true;
    }
    if (!Number.isSafeInteger(totalProgress(current.progress) + totalProgress(replay.progress))) return false;
    for (const kind of ['counts', 'unknown']) {
      for (const [key, count] of replay.totals[kind]) {
        if (!Number.isSafeInteger((current.totals[kind].get(key) || 0) + count)) return false;
      }
    }
    current.scopes.set(box, replay.scopes.get(box));
    current.done.add(box);
    addProgress(current.progress, replay.progress);
    for (const event of replay.events) {
      current.events.push(event);
      tally(current.totals, event, 1);
    }
    return true;
  }
  function evictCompletion(mode, group, box) {
    const current = job(mode, group), detail = scope(mode, group, box);
    if (!current?.done.has(box) || !detail?.events.length) return false;
    addProgress(current.progress, detail.progress, -1);
    for (const event of detail.events) tally(current.totals, event, -1);
    current.events = current.events.filter(event => event.box !== box);
    current.scopes.delete(box);
    return true;
  }
  function completionDetailBytes(mode, group, box) {
    const detail = scope(mode, group, box);
    if (!detail?.events.length) return 0;
    // Conservative resident estimate: UTF-16 storage, objects, indexes and
    // duplicate references. Estimate once per admission; never on a scan.
    return 512 + detail.events.length * 512 +
      4 * JSON.stringify(detail.events).length + 4 * JSON.stringify(detail.overages).length;
  }
  function innerBoxCommand(group, box, command) {
    const mode = 'outbound', source = sources.get(mode);
    if (!source || !box || locked(mode, group, box) || looseHeld(mode,group,box) || !['[', ']'].includes(command)) return null;
    const current = job(mode, group) || emptyJob(box), active = current.scopes.get(box) || emptyScope();
    if (command === '[') {
      if (active.innerOpen) return 'already-open';
      if (!validInnerBox(active.innerNext)) return null;
      active.innerOpen = active.innerNext++;active.looseHold=false;
      ledger.append(actionsFor(active), 'box-open', now(), {innerBox:active.innerOpen});
      current.scopes.set(box, active);rememberJob(mode, group, current);
      return 'opened';
    }
    if (!active.innerOpen) return 'not-open';
    ledger.append(actionsFor(active), 'box-close', now(), {innerBox:active.innerOpen});
    active.innerOpen = 0;active.looseHold=false;
    if (!current.events.length && !current.done.size && !current.reviewed.size &&
      ![...current.scopes.values()].some(entry => entry.innerOpen || entry.actions?.scanned)) source.jobs.delete(jobKey(mode, group));
    return 'closed';
  }
  // Managed loose cartons deliberately opt in; legacy bracket workflows keep
  // their existing behaviour. Existing FULL records are untouched.
  function startManagedLoose(group,box,settings) {
    const active=scope('outbound',group,box);
    if (active?.innerOpen) return active.managedLoose===true;
    if (active?.actions?.partial || active?.actions?.capped) return false;
    const prefs=active?.looseBoxSettings||looseBoxPreferences(settings?.capacity,settings?.command);
    if(!prefs)return false;
    if (innerBoxCommand(group,box,'[')!=='opened') return false;
    scope('outbound',group,box).managedLoose=true;
    scope('outbound',group,box).looseBoxSettings=prefs;
    return true;
  }
  function nextManagedLoose(group,box) {
    const active=scope('outbound',group,box);
    if (!active?.managedLoose || heldScope(active) || !active.innerOpen || !active.innerCounts.get(active.innerOpen) ||
        !validInnerBox(active.innerNext) || active.actions?.partial ||
        active.actions.actions.length+2>maxInspectionActions || active.actions.bytes+768>actionBudget) return false;
    return innerBoxCommand(group,box,']')==='closed' && innerBoxCommand(group,box,'[')==='opened';
  }
  function managedLoose(group,box) { return scope('outbound',group,box)?.managedLoose===true; }
  function managedLooseSettings(group,box) {return scope('outbound',group,box)?.looseBoxSettings;}
  function beginManagedRecheck(group,box,binding) {
    const active=scope('outbound',group,box);
    if (!heldScope(active) || binding.innerBox!==active.innerOpen) return null;
    return planLooseBoxRecheck({binding,group,box,held:active.events.filter(event=>event.innerBox===active.innerOpen),
      prior:active.events.filter(event=>event.innerBox!==active.innerOpen)});
  }
  // Build a replacement draft, including undo audit actions for separated
  // units, without mutating the currently held model. Caller must atomically
  // write and verify the returned snapshot before activating it.
  function stageManagedRecheck(group,box,state,binding) {
    const active=scope('outbound',group,box), baseline=beginManagedRecheck(group,box,binding);
    const plan=looseBoxCommitPlan(state,binding);
    if (!baseline || !plan || JSON.stringify(baseline.items)!==JSON.stringify(state.items)) return null;
    const draft=snapshotDraft(active), audit=ledger.restore(draft);
    if (!audit || audit.partial) return null;
    const remove=new Set(plan.separate.map(entry=>entry.id));
    if (!remove.size) return null; // Existing reference cannot explain away the unknown.
    for (const event of active.events) {
      if (remove.has(event.id)) ledger.append(audit,'undo',now(),{scanId:event.id,before:event.qty});
    }
    if (audit.partial) return null;
    const staged={...draft,events:draft.events.filter(event=>!remove.has(event.id)),actionCapture:ledger.checkpoint(audit)};
    if (!ledger.restore(staged)) return null;
    return staged;
  }
  function innerBoxCounts(group, box) {
    const active = scope('outbound', group, box);
    return { open:active?.innerOpen || 0, full:active?.fullCount || 0, grouped:active ? active.innerCounts.size - Number(active.innerCounts.has(active.innerOpen)) : 0 };
  }
  function clearSavedCompletions() {
    for (const source of sources.values()) {
      for (const current of source.jobs.values()) {
        for (const box of current.done) current.reviewed.add(box);
        current.done.clear();
      }
    }
  }
  function outboundOrderProgress(group, saved = []) {
    const current = job('outbound', group), progress = emptyProgress();
    for(const [box,active] of current?.scopes||[])if(group.boxes.has(box))addProgress(progress,active.progress);
    for (const summary of saved) {
      if(!group.boxes.has(summary.box))continue;
      const local = current?.scopes.get(summary.box)?.progress;
      if (local) addProgress(progress, local, -1);
      addProgress(progress, summary.progress);
    }
    return progress;
  }
  return {
    innerBoxUnitCount:(group,box,n)=>scope('outbound',group,box)?.innerCounts.get(n)||0,
    connect, reset: mode => sources.get(mode)?.jobs.clear(), canScan, locked, scan, undo, reviseCaseUnits, innerBoxCommand, innerBoxCounts, startManagedLoose, nextManagedLoose, managedLoose, managedLooseSettings, looseHeld, beginManagedRecheck, stageManagedRecheck, completionSnapshot, inventoryCheckpoint, restoreInventoryCheckpoint, activateInventoryCorrection, draftSnapshot, draftCheckpoint, outboundDrafts, restoreDraft, moveDraft, matchesCompletion, restoreCompletion, evictCompletion, completionDetailBytes, clearSavedCompletions, outboundOrderProgress,
    activateOutboundCorrection:(group,box,draft)=>restoreDraft(group,box,draft,true),
    reference: mode => sources.get(mode)?.reference,
    hasManagedWork: () => [...sources.get('outbound')?.jobs.values()||[]].some(job=>[...job.scopes].some(([box,active])=>active.managedLoose&&!job.done.has(box)&&!job.reviewed.has(box))),
    hasManagedHold: () => [...sources.get('outbound')?.jobs.values()||[]].some(job=>[...job.scopes.values()].some(heldScope)),
    hasUnfinishedWork: () => [...sources.values()].some(source => [...source.jobs.values()].some(job =>
      [...job.scopes].some(([box, scope]) => !job.done.has(box) && (scope.events.length || scope.innerOpen)))),
    hasJobs: mode => !!sources.get(mode)?.jobs.size,
    hasScans: mode => [...sources].some(([kind,source]) => (!mode||kind===mode)&& [...source.jobs.values()].some(work => work.events.some(event => !work.done.has(event.box) && !work.reviewed.has(event.box)))),
    outboundCompletionActionCapture: (group,box) => {
      const active=scope('outbound',group,box);
      if(!active||heldScope(active))return null;
      if(!active.managedLoose||!active.innerOpen)return ledger.checkpoint(actionsFor(active));
      // Finish's final physical boundary is staged, not applied to the live
      // draft. A failed completion keeps the original active loose box.
      const draft=snapshotDraft(active),staged=ledger.restore(draft);
      if(!staged||staged.partial)return null;
      ledger.append(staged,'box-close',now(),{innerBox:active.innerOpen});
      return staged.partial?null:ledger.checkpoint(staged);
    },
    outboundActionCapture: (group, box) => {
      const active = scope('outbound', group, box);
      return active ? ledger.checkpoint(actionsFor(active)) : null;
    },
    finish: (mode, group, box) => {
      if (looseHeld(mode,group,box)) return false;
      job(mode, group)?.done.add(box);
      const active = scope(mode, group, box);
      if (active) {if(active.managedLoose)active.innerOpen=0;delete active.actions;}
    },
    scopeProgress: (mode, group, box) => scope(mode, group, box)?.progress ?? emptyProgress(),
    outboundPieceEvidence: (group, box) => pieceVerificationEvidence(group, box, scope('outbound', group, box)?.events || []),
    printScans: (mode, group, box) => (scope(mode, group, box)?.events || []).map(({key,qty,at})=>({key,qty,at})),
    outboundOverages: (group, box) => scope('outbound', group, box)?.overages || noMarkers,
    latest: (mode, group, box) => scope(mode, group, box)?.events.at(-1),
    recent: (mode, group, box, limit=8) => {
      const list = mode === 'inventory' && box === null ? job(mode, group)?.events : scope(mode, group, box)?.events;
      return list?.slice(-limit).reverse() || [];
    },
    activityEvents:(mode,group,box)=>(mode==='inventory'&&box===null?job(mode,group)?.events:scope(mode,group,box)?.events)??noMarkers,
    scanCount: (mode, group, box) => (mode==='inventory'&&box===null ? job(mode,group)?.events : scope(mode,group,box)?.events)?.length || 0,
    rows: (mode, group, box) => cartonRows(group, box, box === null ? job(mode, group)?.totals : scope(mode, group, box)),
  };
}
