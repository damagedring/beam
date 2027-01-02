import {guardFocusedAction} from '../../ui/action-confirmation.js';
import { capturePortableReturns,returnArchiveMatchesConfirmation } from '../../inspection-archive/returns.js';
import { reconcile } from '../../domain/reconcile.js';
import { frozenReturnReference, matchesFrozenReturnScope } from './recovery.js';
import { splitCompletionMatches } from './split-completion.js';
import { effectiveReturnEvents, returnLineageKey } from './reinspection-lineage.js';
import { createReturnReinspectionStorage } from './reinspection-storage.js';

export function attachReturnReinspection(api) {
  const {$, l, document, store, getState, getReference, authorized, validate, makeId} = api;

  const panel = $('returnRecheckPanel');
  const status = $('returnCorrectionNotice');
  const buttons = ['returnRecheckClose', 'returnRecheckStart', 'returnRecountStart', 'returnCorrectionFinish'];
  let active, busy = false;
  const locationKey='beam-return-correction-location';
  function rememberLocation(value){
    if(events()===null)return false;
    try{
      document.defaultView.sessionStorage.setItem(locationKey,JSON.stringify([active.lineage.draft.id,value]));
    }catch{/* View remains usable when session storage is unavailable. */}
    return true;
  }
  function readLocation(attempt){
    try{
      const value=JSON.parse(document.defaultView.sessionStorage.getItem(locationKey));
      return value?.[0]===attempt&&typeof value[1]==='boolean'?value[1]:undefined;
    }catch{return undefined;}
  }
  const scopeKey = scope => JSON.stringify(scope);
  function currentScope(frozen=active?.frozen) {
    const state = getState(), reference = frozen ? frozenReturnReference(state.data)?.root : getReference();
    const {receipt,currentBatch:batch}=state;
    return authorized() && reference && receipt && batch ? { workspace: api.workspace(), reference, batch, receipt } : null;
  }

  const owner = state => [state, ...(state?.workSheets || [])].find(sheet => sheet?.currentBatch === active.scope.batch);
  const value = checkpoint => JSON.parse(checkpoint.text);
  const bound = () => active && (!active.access||active.access.current()) && scopeKey(active.scope) === scopeKey(currentScope()) && api.unchanged(active.state);
  const events = () => !panel.hidden && bound() ? active.lineage?.draft?.events ?? null : null;
  function hide() {
    active = null;panel.hidden = true;$('returnCorrectionFinish').hidden=true;status.textContent = '';
  }
  function sync() {if(active && !bound())hide();}
  function pause(restoreFocus=true) {
    if(panel.hidden)return false;
    if(!busy){hide();api.render();if(restoreFocus)$('returnInspectionCount').parentElement.focus({preventScroll:true});}
    return true;
  }
  const failure = () => { status.textContent = l('저장된 검수와 현재 작업이 일치하지 않아요. 작업을 복구한 뒤 다시 열어 주세요.',
    'The current work does not match the saved inspection. Restore the work, then try again.'); };

  function originalReferenceNeeded() {
    status.textContent = l(
      '이 복구본만으로는 완료 당시 기준을 확인할 수 없어요. 당시 RAW를 연결하고 재검수를 다시 열어 주세요. 검수 기록은 그대로예요.',
      'This recovery cannot verify the original reference. Connect the original RAW, then reopen reinspection. Your inspection is unchanged.');
  }
  function paint() {
    const { lineage } = active, draft = lineage?.draft;
    $('returnCorrectionEntry').hidden = !!draft;
    $('returnCorrectionDraft').hidden = !draft;
    for (const id of buttons) $(id).disabled = busy;
    $('returnCorrectionFinish').hidden = !draft;
    $('returnCorrectionHistory').hidden = !lineage;
    $('returnCorrectionHistoryList').replaceChildren(...(lineage?.history || []).map(attempt => {
      const group = document.createElement('div');
      const title = document.createElement('p');
      title.textContent = new Date(attempt.completion.at).toLocaleString();
      const events = document.createElement('ul');
      const total = attempt.events.reduce((sum, scan) => sum + (scan.qty ?? 1), 0);
      title.textContent += ' · ' + total + ' EA';
      for (const scan of attempt.events.slice(-12)) {
        const row = document.createElement('li');
        row.textContent = api.eventCode(scan) + ' × ' + (scan.qty ?? 1);
        events.append(row);
      }
      group.append(title, events);
      return group;
    }));
    if (!draft) return;
    const scans = draft.events;
    $('returnCorrectionTotal').textContent = scans.reduce((sum, scan) => sum + (scan.qty ?? 1), 0).toLocaleString() + ' EA';
    $('returnCorrectionFinish').disabled = busy || !scans.length;
  }

  async function load(recovered) {
    if (busy) return;
    if(recovered&&!frozenReturnReference(getState().data)&&!getReference())await api.readyReference();
    active = null;
    $('returnRecheckClose').disabled=false;
    if(!recovered)panel.hidden = false;
    $('returnCorrectionFinish').hidden = true;
    $('returnCorrectionEntry').hidden = true;
    $('returnCorrectionDraft').hidden = true;
    $('returnCorrectionHistory').hidden = true;
    $('returnCorrectionScope').textContent = '';
    $('returnCorrectionFrozen').hidden=true;
    if (api.organization()&&!authorized()) {
      panel.hidden=false;
      status.textContent=l('원래 작업자 계정과 반품 인박스 연결을 확인하세요. 기존 완료 기록은 그대로예요.',
        'Check the original worker account and Returns inbox connection. The completion is unchanged.');
      return;
    }
    if (!authorized()) {
      status.textContent = l('Drive에 연결된 작업은 아직 여기서 재검수할 수 없어요. 기존 완료 기록은 그대로예요.',
        'Reinspection is not available for Drive-connected work yet. The completed record is unchanged.');
      return;
    }
    const frozen=!!frozenReturnReference(getState().data)&&!api.saved();
    const scope = currentScope(frozen);
    if (!scope) return originalReferenceNeeded();
    if (recovered && recovered.correction?.key !== returnLineageKey(scope)) return;
    const access=api.organization()?api.connected.lease():null;
    if(api.organization()&&!access)return failure();
    const storage=store(), repo=createReturnReinspectionStorage(storage);
    const requesting = { scope, frozen, state: api.capture(), access, storage, repo };
    active = requesting;
    $('returnCorrectionScope').textContent = api.label(scope.receipt);
    status.textContent = '';
    if(!recovered)await api.flush();
    const checkpoint = await storage.read(access?.key??api.recoveryKey);
    const saved = await repo.read(scope);
    if (active !== requesting || !recovered&&panel.hidden) return;
    if (recovered && (checkpoint?.revision!==recovered.revision || !saved?.lineage?.draft)) {
      panel.hidden=false;
      return failure();
    }
    if(recovered)panel.hidden=false;
    if (!bound() || !checkpoint) return failure();
    const snapshot = value(checkpoint), sheet = owner(snapshot.envelope.work);
    const live = getState();
    const events = live.scans.filter(event => event.receipt === scope.receipt && event.batch === scope.batch);
    if ((live.pending || []).some(event => event.batch === scope.batch)) {
      status.textContent = l('보류된 스캔이 있는 작업은 아직 재검수할 수 없어요. 기존 완료 기록은 그대로예요.',
        'Reinspection is not available when the work has pending scans. The completed record is unchanged.');
      return;
    }
    if (!sheet ||
      JSON.stringify(sheet.scans?.filter(event => event.receipt === scope.receipt)) !== JSON.stringify(events)) return failure();
    const completion = frozen ? api.savedEvidence() : api.saved();
    if (!completion||snapshot.envelope.reference.root!==scope.reference) return originalReferenceNeeded();
    if (frozen && (!matchesFrozenReturnScope(live.data,snapshot,scope) ||
      !splitCompletionMatches({...completion,originalBatch:completion.originalBatch||scope.batch},scope.reference,events,[]) ||
      api.outcome(scope,events)!==completion.outcome)) return originalReferenceNeeded();
    if(access){
      const parent=await api.connected.predecessor(access,scope,checkpoint,saved,completion);
      if(active!==requesting||!bound())return;
      if(!parent){
        status.textContent=l('원래 완료본과 두 전송 영수증을 확인할 수 없어요. 전송 상태와 기준 자료를 확인하세요.',
          'Could not verify the original completion and both receipts. Check delivery status and reference data.');
        return;
      }
      active.parent=parent;
    }
    Object.assign(active, { checkpoint, snapshot: { id: completion.at, completion: completion.archive?{...completion,archive:completion.archive}:completion, events }, lineage: saved?.lineage });
    $('returnCorrectionFrozen').hidden=!frozenReturnReference(live.data);
    const location=readLocation(active.lineage?.draft?.id);
    if(typeof location==='boolean'){
      live.availabilityEnabled=location;
      // The fast correction render redraws scans, not global switch chrome.
      api.syncLocation();
    }
    paint();api.render();
    if (active.lineage?.draft) api.focusScan();
    else if (panel.contains(document.activeElement)||document.activeElement===document.body) $('returnRecheckStart').focus({preventScroll:true});
  }

  function request() {
    const {scope, checkpoint, lineage, snapshot} = active;
    return { scope, snapshot, pending: (getState().pending || []).filter(event => event.batch === scope.batch),
      checkpointOwnerRevision: checkpoint.revision,
      checkpoint: { ...checkpoint, revision: makeId(), savedAt: new Date().toISOString() },
      expected: { scope, revision: lineage?.revision ?? null, predecessor: lineage?.history.at(-1)?.id ?? snapshot.id,
        attempt: lineage?.draft?.id } };
  }

  async function change(action, build) {
    if (busy || !active?.checkpoint || !bound()) return failure();
    busy = true;
    const attempt=active;
    paint();api.render();
    try {
      const spec = request();
      if (!build(spec)) return failure();
      if(attempt.access){
        spec.previousText=attempt.checkpoint.text;
        spec.access=attempt.access;
        spec.parent=attempt.parent;
        if(action==='finish'){
          spec.enroll=await api.connected.prepare(spec.scope,spec.checkpoint,spec.completion,
            attempt.lineage.draft.events,spec.access,spec.parent);
          if(active!==attempt||!bound())return failure();
        }
      }
      const result = await attempt.repo[action](spec);
      if(result.status==='capacity'){
        status.textContent=l('전송 공간이 부족해요. 재검수 초안은 유지돼요.','Delivery storage is full. The draft is kept.');
        return;
      }
      if(attempt.access&&result.status==='finished')api.queued(true,attempt.access.routes);
      if (attempt !== active || !bound() || !result.lineage) return failure();
      active.lineage = result.lineage;
      const checkpoint = await attempt.storage.read(spec.checkpoint.key);
      if (attempt !== active || !bound() || checkpoint?.revision !== spec.checkpoint.revision) return failure();
      active.checkpoint=checkpoint;
      if (action !== 'finish') api.adopt(active.checkpoint, spec.checkpointOwnerRevision);
      if (action === 'finish' && result.status === 'finished') {
        try{document.defaultView.sessionStorage.removeItem(locationKey);}catch{}
        hide();
        await api.restore(checkpoint);
        api.completed(spec.completion);
      }
      status.textContent = '';
      return true;
    } catch {
      failure();
    } finally {
      busy = false;
      if (active?.checkpoint && bound()) paint();
      api.render();
    }
  }

  function open(mode) {
    return change('open', spec => { spec.options = { mode, id: makeId() }; return true; });
  }

  for(const id of buttons)guardFocusedAction($(id));
  $('returnRecheckClose').onclick = pause;
  $('returnRecheckStart').onclick = async () => { if(await open('seed')) api.focusScan(); };
  $('returnRecountStart').onclick = async () => { if(await open('recount')) api.focusScan(); };
  async function undo() {
    if (!events()?.length || busy) return false;
    const saved=await change('save', spec => {
      spec.events = active.lineage.draft.events.slice(0, -1);
      return true;
    });
    if(saved)api.focusScan();
    return saved;
  }
  async function scan(barcode) {
    if (!events() || !barcode || busy || barcode==='[' || barcode===']') return false;
    let outcome;
    const saved=await change('save', spec => {
      const events = active.lineage.draft.events;
      const next = api.scan(spec.scope, barcode, events);
      if (!next) return false;
      outcome=next.scanOutcome;spec.events = [...events, next];
      return true;
    });
    if(saved){api.scanSaved(outcome);api.focusScan();}
    return saved;
  }
  $('returnCorrectionFinish').onclick = () => {
    if($('barcode').value.trim()){
      status.textContent=l('입력란에 남은 제품부터 기록해 주세요.', 'Record the product still in the input first.');
      api.focusScan();return;
    }
    if(active?.access&&active.lineage?.draft?.mode==='seed'&&
      JSON.stringify(events())===JSON.stringify(active.lineage.history.at(-1).events)){
      status.textContent=l('스캔이 이전 완료본과 같아요. 변경한 뒤 완료하세요.','Scans are unchanged. Edit the draft before finishing.');
      return;
    }
    return change('finish', finish);
  };
  function finish(spec) {
    const { scope, lineage, checkpoint } = active;
    const events = lineage.draft.events, outcome = api.outcome(scope, events);
    if (!outcome) return false;
    spec.completion = {
      batch: scope.batch, receipt: scope.receipt, at: new Date().toISOString(), outcome,
      signature: 'v2:sha256-chunks:' + JSON.stringify([scope.reference, scope.batch, scope.receipt, events, []]),
    };
    const record = value(checkpoint), sheet = owner(record.envelope.work);
    const prior=sheet?.confirmations?.find(saved=>saved.receipt===scope.receipt)?.archive;
    // A legacy confirmation cannot gain an invented historical plan from
    // today's workbook. A known predecessor can keep the exact comparison.
    if(prior&&prior.reference===scope.reference){
      const archived=capturePortableReturns({confirmation:spec.completion,reference:scope.reference,
        rows:reconcile(getState().data,scope.receipt,events),assigned:events,prior,
        store:prior.store,waybills:{physical:prior.physicalWaybill,asn:prior.asnWaybill},revisionId:makeId()});
      if(returnArchiveMatchesConfirmation(spec.completion,archived))spec.completion.archive=archived;
    }
    if(active.access&&(!spec.completion.archive||!prior||
      JSON.stringify(prior)!==JSON.stringify(lineage.history.at(-1).completion.archive)))return false;
    const {availabilityEnabled}=getState();
    if(typeof availabilityEnabled==='boolean')record.envelope.work.availabilityEnabled=availabilityEnabled;
    const projected = { ...lineage, history: [...lineage.history, {
      id: lineage.draft.id, events, completion: spec.completion,
    }], draft: null };
    const scans = effectiveReturnEvents(projected, scope, sheet.scans);
    if (!scans) return false;
    sheet.scans = scans;
    sheet.confirmations = [...sheet.confirmations.filter(item => item.receipt !== scope.receipt), spec.completion];
    validate(record.envelope);
    spec.checkpoint.text = JSON.stringify(record);
    if (new TextEncoder().encode(spec.checkpoint.text).byteLength > 50e6) return false;
    return true;
  }
  return { events, scan, undo, sync, rememberLocation, pause, isBusy:()=>busy,
    resume: checkpoint => { void load(checkpoint).catch(()=>{panel.hidden=false;failure();}); },
    open: () => { api.closeResults();void load().catch(failure); } };
}
