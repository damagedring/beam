import { showInspectionCompletion } from '../../components/inspection-console/completion-feedback.js';
import { watchScanDock } from '../../platform/scan-dock.js';
import { saveWorkCopy } from '../../platform/work-copy-file.js';
import { isInnerBoxCommand } from '../../domain/scanner-input.js';
import { updateInspectionContext } from '../../app/inspection-context.js';
import { createIntakeView } from './intake-view.js';
import { createIntakeHistory } from './intake-history.js';
import { createIntakeStamps } from './intake-stamps.js';
import { intakeWaybill, makeIntakeCatalog, makeIntakePlan, recoverIntakePlan, resolveIntakeScan, intakeRecordMatches } from './intake-model.js';

export function attachReturnIntake({ store, document, isEnglish, scope, archives, findWaybills, lookupRows, focus, refreshLookup, setIntakeNavigation = () => {}, allowed, isVisible, customerFor, historyCustomerFor = () => '', orderFacts, notifyComplete, openCompleted=()=>false }) {
  const $ = id => document.getElementById(id);
  const search = $('returnAsnLookup'), finder = $('beamFindFold'), panel = $('returnIntake'), form = $('returnIntakeForm'), field = $('returnIntakeScan');
  const title = $('returnIntakeTarget'), notice = $('returnIntakeNotice');
  const l = (ko, en) => isEnglish() ? en : ko;
  let enabled = false, active = null, busy = false, composing = false, dockLifetime;
  let inputSource;
  let lastContext = null, loadedCatalog = null, catalog = null, status = '', completed = 0;
  const current = () => enabled && isVisible();
  const storeFor = context => context?.intakeStore ?? store;
  const sameContext = (left,right) => !!left && left.raw===right.raw && left.catalog===right.catalog &&
    left.profile===right.profile && storeFor(left)===storeFor(right);
  const matchesContext = context => {
    const latest = scope();
    return lastContext === context && sameContext(latest,context);
  };

  const view = createIntakeView(document, l);
  function planFor(receipt, context, checkUnique = true) {
    if (!allowed(receipt)) return null;
    if (loadedCatalog !== context.catalog) {
      loadedCatalog = context.catalog;
      catalog = makeIntakeCatalog(loadedCatalog);
    }
    const rows = lookupRows(receipt);
    const label = rows.find(row => row.returnTracking)?.returnTracking;
    const waybill = intakeWaybill(label);
    if (!waybill) return null;
    if (checkUnique) {
      const matches = findWaybills(label);
      if (matches.length !== 1 || matches[0] !== receipt) return null;
    }
    return { ...makeIntakePlan(receipt, waybill, rows, catalog), label };
  }
  const stamps = createIntakeStamps({ storeFor, scope, planFor, current, document });

  const history = createIntakeHistory({ document, storeFor, l, matchesContext, archives, customerName(record) {
    if (!allowed(record.receipt)) return '';
    const matches = findWaybills(record.waybill);
    return matches.length === 1 && matches[0] === record.receipt ? historyCustomerFor(record.receipt) : '';
  } });
  function render() {
    const product = !!active;
    title.textContent = product ? l('상품 바코드 스캔', 'Scan product barcode') : l('반송장번호 스캔', 'Scan return waybill');
    field.placeholder = product ? l('상품 바코드 / SKU', 'Product barcode / SKU') : l('반송장번호', 'Return waybill');
    panel.setAttribute('aria-busy', String(busy));
    $('returnIntakeHistorySurface').hidden = product;
    $('returnIntakeCalendar').hidden = product;
    history.update(lastContext, current() && !product);
    setIntakeNavigation(true, product, busy);
    view.render(active, orderFacts);
    updateInspectionContext(document,{view:'search',key:active?.waybill||'intake',label:l('입고 기록','Intake log'),title:active?.label||active?.waybill||l('반품 입고','Return intake'),rows:active?[[l('ASN','ASN'),active.receipt],[l('입고 수량','Recorded quantity'),active.recorded+' / '+active.expected+' EA']]:[]});
    const messages = {
      changed: l('기준 데이터가 바뀌었어요. 반송장번호를 다시 스캔해 주세요.', 'Reference data changed. Scan the waybill again.'),
      revised: l('이전 입고 기록의 상품 또는 수량이 현재 기준과 달라요. ASN 조회에서 확인해 주세요.', 'The saved intake differs from the current products or quantities. Review the ASN.'),
      missing: l('연결된 기준 데이터에 해당 반송장번호가 없어요.', 'This waybill is not in the connected reference data.'),
      mixed: l('반송장에 여러 ASN이 연결되었거나 반송장이 둘 이상이에요. ASN 조회에서 확인해 주세요.', 'The waybill or ASN is shared. Review the order in ASN lookup.'),
      notB2c: l('B2C 반품으로 확인되지 않는 반송장입니다.', 'This waybill is not confirmed as a B2C return.'),
      mapping: l('ASN 또는 SKU 마스터에서 상품·포장재 구분과 바코드를 확인해 주세요. 기록하지 않았어요.', 'Review item types and barcodes in the ASN or SKU master. Nothing was recorded.'),
      empty: l('이 ASN에 기록할 상품이 없어요. 포장재는 기록하지 않아요.', 'This ASN has no products to record. Packaging is skipped.'),
      duplicate: l('이미 입고 기록을 완료한 반송장이에요.', 'Intake already completed for this waybill.'),
      packaging: l('포장재는 건너뛰었어요.', 'Packaging skipped.'),
      ambiguous: l('이 코드가 서로 다른 상품 또는 포장재와 겹쳐요. 다른 바코드나 SKU를 입력해 주세요. 기록하지 않았어요.', 'This code matches more than one item. Use a different barcode or SKU. Nothing was recorded.'),
      unknown: l('이 반송장에 예정된 상품 바코드가 아니에요. 기록하지 않았어요.', 'This item is not expected for this waybill. Nothing was recorded.'),
      excess: l('이 상품은 예정 수량을 모두 기록했어요.', 'Expected quantity already recorded for this item.'),
      saved: l('스캔을 기록했어요.', 'Scan recorded.'),
      done: l('입고 기록 완료 · 다음 반송장을 스캔해 주세요.', 'Intake complete. Scan the next waybill.'),
      left: l('반송장 기록을 닫았어요. 다음 반송장을 스캔해 주세요.', 'Waybill closed. Scan the next waybill.'),
      paused: l('기록을 보관했어요. 이어서 하려면 같은 반송장을 다시 스캔해 주세요.', 'Scans saved. Scan the same waybill to resume.'),
      advanced: l('다른 입력이 먼저 저장됐어요. 수량을 확인한 뒤 다시 스캔해 주세요.', 'An earlier input was saved first. Review the count, then rescan.'),
      storage: l('이 기기에 기록을 저장하지 못했어요. 다시 시도해 주세요.', 'Could not save the record on this device. Try again.'),
      'delivery-full': l('전송 대기열이 가득 찼어요. 대기 기록을 보낸 뒤 마지막 스캔을 다시 해 주세요.', 'The delivery queue is full. Send pending inspections and retry the last scan.'),
      'delivery-unavailable': l('인박스 설정을 확인한 뒤 마지막 스캔을 다시 해 주세요.', 'Check the inbox setup and retry the last scan.'),
      busy: l('저장 중이라 다음 스캔은 받지 못했어요. 현재 단계에서 다시 스캔해 주세요.', 'The next scan arrived during a save. Scan it again on this step.'),
      doneBusy: l('입고 기록 완료 · 저장 중에 스캔한 다음 반송장은 다시 스캔해 주세요.', 'Intake complete. Rescan the next waybill if scanned during the save.'),
    };
    notice.textContent = messages[status] || '';
    notice.classList.toggle('beam-sr', status === 'done');
  }

  function update() {
    const next = enabled;
    search.hidden = search.inert = next;
    if (finder) finder.dataset.intake = String(next);
    panel.hidden = panel.inert = !next;
    if (next && !dockLifetime) {
      dockLifetime = new AbortController();
      watchScanDock(form, panel, dockLifetime.signal);
    } else if (!next && dockLifetime) {
      dockLifetime.abort();
      dockLifetime = null;
    }
    if (!next) { history.update(lastContext, false); updateInspectionContext(document,{view:'search',key:''}); return false; }
    const nextContext = scope();
    if (lastContext && !sameContext(lastContext,nextContext)) {
      active = null; field.value = ''; status = 'changed'; completed = 0;
    }
    if (!sameContext(lastContext,nextContext)) lastContext = nextContext;
    render();
    return true;
  }

  function select(on) {
    enabled = on;
    setIntakeNavigation(on);
    if (!on) { if (!busy) active = null; field.value = ''; view.render(null, orderFacts); }
    update();
    if (on) {
      focus('returnIntakeScan', 'returnIntake');
    } else { refreshLookup(); focus('beamQuery', 'beamSearch'); }
  }

  async function scan(value, modeContext, source) {
    if (!active) {
      const waybill = intakeWaybill(value);
      if (!waybill) return 'missing';
      const ids = findWaybills(value);
      if (ids.length !== 1) return ids.length ? 'mixed' : 'missing';
      const id = ids[0];
      if (!allowed(id)) return 'notB2c';
      const plan = planFor(id, modeContext, false);
      if (!plan || plan.status !== 'ready') return plan?.status || 'missing';
      const previous = await storeFor(modeContext).read(modeContext.profile, plan);
      if (!matchesContext(modeContext) || !current()) return;
      if (previous && !intakeRecordMatches(plan, previous)) return 'revised';
      if (previous?.recorded === plan.expected) return 'duplicate';
      active = { ...plan, customer: customerFor(id) || id, recorded: previous?.recorded || 0,
        counts: new Map(previous?.counts), lastCode: '', runId: previous?.runId ?? null, revision: previous?.revision ?? 0 };
      return '';
    }
    const target = active;
    const { status, code } = resolveIntakeScan(target, value);
    if (status !== 'resolved') return status;
    const result = await storeFor(modeContext).append(modeContext.profile, target, code, {
      expected: { runId: target.runId, revision: target.revision },
      input: { value, source },
    });
    if (!matchesContext(modeContext) || active !== target) return;
    if (result.status === 'advanced') {
      const record = result.record;
      if (!record || !intakeRecordMatches(target, record)) { active = null; return 'changed'; }
      if (record.recorded === target.expected) { active = null; return 'duplicate'; }
      target.recorded = record.recorded;
      target.counts = new Map(record.counts);
      target.runId = record.runId;
      target.revision = record.revision;
      history.invalidate();
      return 'advanced';
    }
    if (result.status === 'complete') { active = null; return 'duplicate'; }
    if (result.status === 'changed') { active = null; return 'revised'; }
    if (result.status !== 'recorded') return result.status;
    active.recorded = result.record.recorded;
    active.runId = result.record.runId;
    active.revision = result.record.revision;
    active.counts = new Map(result.record.counts);
    active.lastCode = code;
    history.invalidate();
    if (active.recorded !== active.expected) return 'saved';
    completed = active.recorded;
    modeContext.intakeQueued?.();
    active = null;
    return 'done';
  }

  async function submit(event) {
    event.preventDefault();
    if (!current() || composing) return;
    const value = field.value.trim(), source = inputSource;
    if (!value) return;
    if (isInnerBoxCommand(value)) { field.value = ''; return; }
    if (busy) { field.value = ''; status = 'busy'; render(); return; }
    const previous = active; update();
    if (previous && !active) return;
    const capture = lastContext;
    let completion=null;
    field.value = ''; busy = true; status = ''; render();
    try {
      const response = await scan(value, capture, source);
      if (response !== undefined) status = status === 'busy' ? response === 'done' ? 'doneBusy' : status : response;
      if (response === 'done' && current()) {
        const quantity=completed.toLocaleString()+' / '+completed.toLocaleString()+' EA';
        const label=l('입고 기록 완료', 'Intake recorded');
        notifyComplete(label+' · '+quantity,panel);
        completion={scope:previous?.waybill,quantity,label,matched:true,next:()=>field.focus({preventScroll:true}),
          barcode:previous?.waybill,rows:[...(previous?.counts??[])].map(([code,count])=>[code,String(count)+' EA']),
          scanNextWaybill(value){
            if(!current()||!matchesContext(capture)||active||busy)return;
            field.value=value;inputSource=undefined;field.focus({preventScroll:true});form.requestSubmit();
          }};
      }
    } catch { if (matchesContext(capture)) status = 'storage'; }
    finally {
      busy = false;
      if (!current()) active = null;
      if (current()) {
        render();
        if(completion&&!openCompleted(completion,()=>current()&&matchesContext(capture)&&!active)){
          void showInspectionCompletion(form,completion);
        }
        // Scanner focus remains in the same input across product and waybill steps.
        if (document.activeElement === field || document.activeElement === form.querySelector('button[type=submit]')) field.focus({ preventScroll: true });
      }
    }
  }

  function open() { select(true); if(lastContext)void storeFor(lastContext).prune(lastContext.profile).catch(() => {}); }
  async function listRecovery({after, limit}, show, authorized, requestReference) {
    const context = scope();
    if (!authorized()) return {entries: [], next: null};
    const source = storeFor(context);
    const page = await source.historyPage(context.profile, {after, limit, matches: row => row.recorded < row.expected});
    if (!authorized() || scope().profile !== context.profile || storeFor(scope()) !== source) return {entries: [], next: null};
    return {
      next: page.next,
      entries: page.rows.map(summary => ({
        id: summary.id, label: summary.waybill, detail: summary.receipt, savedAt: summary.at,
        progress: summary.recorded + ' / ' + summary.expected + ' EA',
        state: !context.raw.length&&summary.offlineReady===false ? 'reconnect' : 'saved',
        resume: still => resumeSaved(summary, context.profile, source, show, () => authorized() && still(), requestReference),
        ...(!context.intakeStore&&summary.offlineReady?{saveCopy:async still=>{
          const current=()=>still()&&authorized()&&scope().profile===context.profile&&storeFor(scope())===source;
          const copy=await source.editableCopy(context.profile,summary,current);
          if(!copy||!current())return false;
          saveWorkCopy('beam-intake-work',copy);
          return true;
        }}:{}),
      })),
    };
  }
  async function resumeSaved(summary, profile, source, show, still, requestReference) {
    const context = scope();
    const unchanged = () => {
      const latest = scope();
      return still() && !busy && !active && latest.profile === profile && storeFor(latest) === source &&
        latest.raw === context.raw && latest.catalog === context.catalog;
    };
    if (!unchanged()) return false;
    const saved = await source.recoverySelection(profile, summary, unchanged);
    if (!saved || !unchanged()) return false;
    const {record, plan: snapshot, lastCode} = saved;
    if (snapshot?.status === 'missing' || snapshot?.status === 'unsupported') return false;
    if (!context.raw.length && ['legacy','omitted'].includes(snapshot?.status)) {
      return requestReference?.(() => resumeSaved(summary, profile, source, show, still)) ?? false;
    }
    const live = context.raw.length ? planFor(record.receipt, context) : null;
    const plan = context.raw.length ? live : recoverIntakePlan(record, snapshot);
    if (plan?.status !== 'ready' || !intakeRecordMatches(plan, record) || show() === false) return false;
    open();
    active = {...plan, customer: live ? customerFor(record.receipt) || record.receipt : record.receipt,
      recorded: record.recorded, counts: new Map(record.counts), lastCode,
      runId: record.runId, revision: record.revision};
    status = 'saved';
    render();
    focus('returnIntakeScan', 'returnIntake');
    return true;
  }
  function restoreWorkCopy(copy,still){
    const context=scope();
    const current=()=>still()&&sameContext(scope(),context)&&!busy&&!active;
    if(context.intakeStore||!current())return false;
    return store.restoreCopy(context.profile,copy,current);
  }
  form.onsubmit = submit;
  field.oncompositionstart = () => { composing = true; };
  field.oncompositionend = () => { composing = false; };
  field.onkeydown = event => { if (event.key === 'Enter' && (event.repeat || event.isComposing || event.keyCode === 229)) event.preventDefault(); };
  function back() {
    if (busy) return;
    if (!active) return select(false);
    status = active.recorded ? 'paused' : 'left';
    active = null;
    field.value = '';
    render();
    focus('returnIntakeScan', 'returnIntake');
  }
  function submitCamera(value) {
    if (!current() || busy || composing || field.value) return false;
    field.value = value;
    inputSource = 'camera';
    try { form.requestSubmit(); } finally { inputSource = undefined; }
    // Storage is asynchronous. Only the accepted record updates the shared readout.
    return false;
  }
  return { update, current, open, back, listRecovery, restoreWorkCopy, hasActiveProduct:()=>current()&&!!active, paintStamps: stamps.paint, leave: () => select(false),
    submitCamera, cameraScope: () => current() ? active ? 'intake:' + active.waybill : 'intake:waybill' : null };
}
