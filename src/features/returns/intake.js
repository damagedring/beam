import { watchScanDock } from '../../platform/scan-dock.js';
import { isInnerBoxCommand } from '../../domain/scanner-input.js';
import { updateInspectionContext } from '../../app/inspection-context.js';
import { createIntakeView } from './intake-view.js';
import { createIntakeStamps } from './intake-stamps.js';
import { intakeWaybill, makeIntakeCatalog, makeIntakePlan, resolveIntakeScan, intakeRecordMatches } from './intake-model.js';

export function attachReturnIntake({ store, document, isEnglish, scope, findWaybills, lookupRows, focus, refreshLookup, setIntakeNavigation = () => {}, allowed, isVisible, customerFor, orderFacts, notifyComplete }) {
  const $ = id => document.getElementById(id);
  const search = $('returnAsnLookup'), finder = $('beamFindFold'), panel = $('returnIntake'), form = $('returnIntakeForm'), field = $('returnIntakeScan');
  const title = $('returnIntakeTarget'), notice = $('returnIntakeNotice');
  const history = $('returnIntakeHistory'), filter = $('returnIntakeFilter'), log = $('returnIntakeLog');
  const referenceTip = $('returnIntakeReference');
  const l = (ko, en) => isEnglish() ? en : ko;
  let enabled = false, active = null, busy = false, composing = false, dockLifetime;
  let lastContext = null, loadedCatalog = null, catalog = null, records = [], loadVersion = 0, status = '', completed = 0;
  let historyRead = null, refreshRequested = false, nextHistory = null;
  const current = () => enabled && isVisible();
  const matchesContext = context => {
    const latest = scope();
    return lastContext === context && latest.raw === context.raw && latest.catalog === context.catalog && latest.profile === context.profile;
  };
  const node = (tag, text) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; return el; };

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
  const stamps = createIntakeStamps({ store, scope, planFor, current, document });

  function formatTime({ at, timezone }) {
    const date = new Date(at), locale = isEnglish() ? 'en-GB' : 'ko-KR';
    const options = { dateStyle: 'medium', timeStyle: 'medium' };
    try { return new Intl.DateTimeFormat(locale, { ...options, timeZone: timezone }).format(date); }
    catch { return new Intl.DateTimeFormat(locale, options).format(date); }
  }
  function render() {
    const product = !!active;
    title.textContent = product ? l('상품 바코드 스캔', 'Scan product barcode') : l('반송장번호 스캔', 'Scan return waybill');
    field.placeholder = product ? l('상품 바코드 / SKU', 'Product barcode / SKU') : l('반송장번호', 'Return waybill');
    panel.setAttribute('aria-busy', String(busy));
    $('returnIntakeHistorySurface').hidden = product;
    if (product && history.open) history.open = false;
    setIntakeNavigation(true, product, busy);
    view.render(active, status === 'done' || status === 'doneBusy', orderFacts);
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
      storage: l('이 기기에 기록을 저장하지 못했어요. 다시 시도해 주세요.', 'Could not save the record on this device. Try again.'),
      busy: l('저장 중이라 다음 스캔은 받지 못했어요. 현재 단계에서 다시 스캔해 주세요.', 'The next scan arrived during a save. Scan it again on this step.'),
      doneBusy: l('입고 기록 완료 · 저장 중에 스캔한 다음 반송장은 다시 스캔해 주세요.', 'Intake complete. Rescan the next waybill if scanned during the save.'),
    };
    notice.textContent = messages[status] || '';
    notice.classList.toggle('beam-sr', status === 'done');
    referenceTip.textContent = l('이 기기에 30일간 보관 · 기기 시간 기준', 'Kept on this device for 30 days · Device time');
    filter.placeholder = l('반송장 / ASN', 'Waybill / ASN');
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
    if (!next) { updateInspectionContext(document,{view:'search',key:''}); return false; }
    const nextContext = scope();
    if (lastContext && (lastContext.raw !== nextContext.raw || lastContext.catalog !== nextContext.catalog || lastContext.profile !== nextContext.profile)) {
      active = null; field.value = ''; status = 'changed'; completed = 0; records = []; nextHistory = null; loadVersion++; renderHistory();
    }
    if (!lastContext || lastContext.raw !== nextContext.raw || lastContext.catalog !== nextContext.catalog || lastContext.profile !== nextContext.profile) lastContext = nextContext;
    render();
    return true;
  }

  function select(on) {
    if (!on) loadVersion++;
    enabled = on;
    setIntakeNavigation(on);
    if (!on) { if (!busy) active = null; field.value = ''; view.render(null, false, orderFacts); }
    update();
    if (on) {
      focus('returnIntakeScan', 'returnIntake');
      refreshHistory();
    } else { refreshLookup(); focus('beamQuery', 'beamSearch'); }
  }

  async function scan(value, modeContext) {
    if (!active) {
      const waybill = intakeWaybill(value);
      if (!waybill) return 'missing';
      const ids = findWaybills(value);
      if (ids.length !== 1) return ids.length ? 'mixed' : 'missing';
      const id = ids[0];
      if (!allowed(id)) return 'notB2c';
      const plan = planFor(id, modeContext, false);
      if (!plan || plan.status !== 'ready') return plan?.status || 'missing';
      const previous = await store.read(modeContext.profile, plan);
      if (!matchesContext(modeContext) || !current()) return;
      if (previous && !intakeRecordMatches(plan, previous)) return 'revised';
      if (previous?.recorded === plan.expected) return 'duplicate';
      active = { ...plan, customer: customerFor(id) || id, recorded: previous?.recorded || 0,
        counts: new Map(previous?.counts), lastCode: '' };
      return '';
    }
    const target = active;
    const { status, code } = resolveIntakeScan(target, value);
    if (status !== 'resolved') return status;
    const result = await store.append(modeContext.profile, target, code);
    if (!matchesContext(modeContext) || active !== target) return;
    if (result.status === 'complete') { active = null; return 'duplicate'; }
    if (result.status === 'changed') { active = null; return 'revised'; }
    if (result.status !== 'recorded') return result.status;
    active.recorded = result.record.recorded;
    active.counts = new Map(result.record.counts);
    active.lastCode = code;
    const {key:id, runId, revision, waybill, receipt, at, timezone, expected, recorded}=result.record;
    const existing=records.findIndex(record=>record.id===id);
    if(existing>=0)records.splice(existing,1);
    if(historyMatches(result.record))records.unshift({id,runId,revision,waybill,receipt,at,timezone,expected,recorded});
    records=records.slice(0,100);
    loadVersion++;
    if (historyRead && history.open) refreshRequested = true;
    if (active.recorded !== active.expected) return 'saved';
    completed = active.recorded;
    active = null;
    return 'done';
  }

  async function submit(event) {
    event.preventDefault();
    if (!current() || composing) return;
    const value = field.value.trim();
    if (!value) return;
    if (isInnerBoxCommand(value)) { field.value = ''; return; }
    if (busy) { field.value = ''; status = 'busy'; render(); return; }
    const previous = active; update();
    if (previous && !active) return;
    const capture = lastContext;
    field.value = ''; busy = true; status = ''; render();
    try {
      const response = await scan(value, capture);
      if (response !== undefined) status = status === 'busy' ? response === 'done' ? 'doneBusy' : status : response;
      if (response === 'done' && current()) notifyComplete(l('입고 기록 완료', 'Intake recorded') + ' · ' + completed + ' / ' + completed + ' EA', panel);
    } catch { if (matchesContext(capture)) status = 'storage'; }
    finally {
      busy = false;
      if (!current()) active = null;
      if (current()) {
        render();
        if (history.open && (status === 'done' || status === 'doneBusy' || status === 'saved')) renderHistory();
        // Scanner focus remains in the same input across product and waybill steps.
        if (document.activeElement === field || document.activeElement === form.querySelector('button[type=submit]')) field.focus({ preventScroll: true });
      }
    }
  }

  function timestamp(entry) {
    const time = node('time', formatTime(entry)); time.dateTime = entry.at; time.title = entry.timezone || ''; return time;
  }

  function historyMatches(record, query=filter.value.trim().toUpperCase()) {
    const key=intakeWaybill(query);
    return !query || record.receipt.toUpperCase().includes(query) || (key && record.waybill.includes(key));
  }
  function renderHistory() {
    if (!history.open) return;
    const matches = records;
    log.replaceChildren();
    if (!matches.length) { log.append(node('p', l('표시할 입고 기록이 없어요.', 'No matching intake records.'))); return; }
    for (const record of matches.slice(0, 100)) {
      const detail = node('details'), label = node('summary');
      label.append(record.waybill + ' · ' + record.receipt + ' · ' + record.recorded + ' / ' + record.expected + ' EA · ', timestamp(record));
      detail.append(label);
      detail.addEventListener('toggle', async () => {
        if (!detail.open || detail.childNodes.length > 1 || !lastContext) return;
        const context = lastContext, list = node('ol');
        const more = node('button', l('이전 스캔 더 보기', 'Show older scans'));
        more.type = 'button'; more.hidden = true;
        const relevant = () => detail.isConnected && current() && matchesContext(context);
        let before = null;
        const load = async () => {
          more.disabled = true;
          try {
            const page = await store.historyEvents(context.profile, record, { before });
            if (!relevant()) return;
            for (const event of page.rows) {
              const line = node('li'); line.append(event.code + ' · ', timestamp(event)); list.append(line);
            }
            before = page.next; more.hidden = before === null;
          } catch {
            if (relevant()) {
              list.append(node('li', l('이력을 열지 못했어요. 목록을 다시 확인해 주세요.', 'Could not open the scan history. Refresh the list.')));
              more.textContent=l('목록 다시 불러오기','Refresh list');
              more.hidden=false;more.onclick=()=>refreshHistory();
            }
          } finally { more.disabled = false; }
        };
        more.onclick = load;
        detail.append(list, more);
        await load();
      });
      log.append(detail);
    }
    if (nextHistory !== null) {
      const next=node('button',l('이전 입고 기록 보기','Older intake records'));
      next.type='button';next.onclick=()=>{next.disabled=true;refreshHistory(nextHistory);};
      log.append(next);
    }
  }

  function refreshHistory(after = null) {
    if (!current() || !history.open || !lastContext) return;
    if (historyRead) { refreshRequested = true; return; }
    const version = loadVersion, context = lastContext, query = filter.value.trim().toUpperCase();
    const relevant = () => version === loadVersion && current() && matchesContext(context);
    historyRead = Promise.resolve().then(() => store.historyPage(context.profile,{after,matches:record=>historyMatches(record,query)})).then(result => {
      if (relevant()) { records = result.rows; nextHistory=result.next; renderHistory(); }
    }, () => {
      if (relevant()) log.replaceChildren(node('p', l('이 기기의 입고 기록을 열지 못했어요.', 'Could not open intake records on this device.')));
    }).finally(() => {
      historyRead = null;
      if (refreshRequested) { refreshRequested = false; refreshHistory(); }
    });
  }

  function open() { select(true); if(lastContext)void store.prune(lastContext.profile).catch(() => {}); }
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
  history.addEventListener('toggle', () => refreshHistory());
  filter.oninput = () => { loadVersion++; refreshHistory(); };
  function submitCamera(value) {
    if (!current() || busy || composing || field.value) return false;
    field.value = value;
    form.requestSubmit();
    // Storage is asynchronous. Only the accepted record updates the shared readout.
    return false;
  }
  return { update, current, open, back, paintStamps: stamps.paint, leave: () => select(false),
    submitCamera, cameraScope: () => current() ? active ? 'intake:' + active.waybill : 'intake:waybill' : null };
}
