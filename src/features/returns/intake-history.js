import { intakeLocalDay, intakeWaybill } from './intake-model.js';
import { createIntakeCalendar } from './intake-calendar.js';

export function createIntakeHistory({ document, store, l, customerName, matchesContext }) {
  const $ = id => document.getElementById(id);
  const panel = $('returnIntakeHistory'), filter = $('returnIntakeFilter'), log = $('returnIntakeLog');
  const count = $('returnIntakeCount'), tip = $('returnIntakeReference');
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const locale = () => l('ko-KR', 'en-GB');
  const calendar = createIntakeCalendar({ document, locale, onSelect: () => refresh() });
  let context = null, visible = false, version = 0, language = '', next = null, shown = 0;
  let read = null, queued = null;
  let markerVersion = 0, dayCounts = new Map(), countsReady = false, markersReading = false;

  function time(entry, evidence = false) {
    const options = evidence ? { dateStyle: 'medium', timeStyle: 'medium' } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    const date = new Date(entry.at);
    let value;
    try { value = new Intl.DateTimeFormat(locale(), evidence ? { ...options, timeZone: entry.timezone } : options).format(date); }
    catch { value = new Intl.DateTimeFormat(locale(), options).format(date); }
    const element = node('time', value);
    element.dateTime = entry.at;
    if (evidence) element.title = entry.timezone || '';
    return element;
  }

  function renderRow(record, owner) {
    const detail = node('details'), summary = node('summary');
    const person = node('span', undefined, 'intake-record-person');
    const tags = node('span', undefined, 'intake-record-tags');
    tags.append(node('span', record.waybill, 'inspection-product-code intake-waybill-code'),
      node('span', record.receipt, 'inspection-product-code'));
    person.append(tags, node('strong', customerName(record) || l('고객명 확인 불가', 'Customer name unavailable')));
    const meta = node('span', undefined, 'intake-record-count');
    const quantity = node('strong', record.recorded.toLocaleString(locale()) + ' / ' + record.expected.toLocaleString(locale()) + ' EA');
    quantity.setAttribute('aria-label', l('입고 기록', 'Recorded') + ' ' + record.recorded + ', ' + l('ASN 반품 예정', 'ASN expected') + ' ' + record.expected);
    meta.append(quantity, time(record));
    summary.append(person, meta);
    detail.append(summary);
    detail.addEventListener('toggle', async () => {
      if (!detail.open || detail.childNodes.length > 1 || !matchesContext(owner)) return;
      const list = node('ol'), more = node('button', l('이전 스캔 더 보기', 'Show older scans'));
      more.type = 'button';
      more.hidden = true;
      const relevant = () => detail.isConnected && visible && matchesContext(owner);
      let before = null;
      const load = async () => {
        more.disabled = true;
        try {
          const page = await store.historyEvents(owner.profile, record, { before });
          if (!relevant()) return;
          for (const event of page.rows) {
            const line = node('li');
            line.append(event.code + ' · ', time(event, true));
            list.append(line);
          }
          before = page.next;
          more.hidden = before === null;
        } catch {
          if (relevant()) {
            list.append(node('li', l('이력을 열지 못했어요. 목록을 다시 확인해 주세요.', 'Could not open the scan history. Refresh the list.')));
            more.textContent = l('목록 다시 불러오기', 'Refresh list');
            more.hidden = false;
            more.onclick = () => refresh();
          }
        } finally { more.disabled = false; }
      };
      more.onclick = load;
      detail.append(list, more);
      await load();
    });
    return detail;
  }

  function refresh(after = null) {
    if (!visible || !panel.open || !context) return;
    const request = ++version, owner = context, day = calendar.day();
    const query = filter.value.trim().toUpperCase(), key = intakeWaybill(query);
    if (after === null) { shown = 0; next = null; count.textContent = ''; log.replaceChildren(); }
    const relevant = () => request === version && visible && panel.open && matchesContext(owner);
    const start = () => Promise.resolve().then(() => store.historyPage(owner.profile, { after, matches: record =>
      intakeLocalDay(record.at) === day && (!query || record.receipt.toUpperCase().includes(query) || (key && record.waybill.includes(key))) }))
      .then(result => {
        if (!relevant()) return;
        const rows = result.rows.map(record => renderRow(record, owner));
        shown += rows.length;
        next = result.next;
        log.querySelector('.intake-history-more')?.remove();
        log.append(...rows);
        if (!shown) log.append(node('p', l('표시할 입고 기록이 없어요.', 'No matching intake records.')));
        if (next !== null) {
          const more = node('button', l('이전 입고 기록 보기', 'Older intake records'), 'intake-history-more');
          more.type = 'button';
          more.onclick = () => { more.disabled = true; refresh(next); };
          log.append(more);
        }
        paintCount();
      }, () => {
        if (!relevant()) return;
        count.textContent = '';
        log.replaceChildren(node('p', l('이 기기의 입고 기록을 열지 못했어요.', 'Could not open intake records on this device.')));
      });
    queued = { start, relevant };
    drainRead();
  }

  function drainRead() {
    if (read || !queued) return;
    const { start, relevant } = queued;
    queued = null;
    if (!relevant()) return;
    read = start().finally(() => { read = null; drainRead(); });
  }

  function paintCount() {
    const value = !filter.value.trim() && countsReady ? String(dayCounts.get(calendar.day()) || 0) : String(shown) + (next !== null ? '+' : '');
    count.textContent = l(value + '건', value + (value === '1' ? ' record' : ' records'));
  }

  function readMarkers() {
    if (!visible || !context || markersReading || countsReady) return;
    const request = markerVersion, owner = context;
    markersReading = true;
    const relevant = () => request === markerVersion && visible && matchesContext(owner);
    void Promise.resolve().then(() => store.historyDayCounts(owner.profile, relevant)).then(result => {
      if (!relevant()) return;
      countsReady = true;
      dayCounts = result;
      calendar.setCounts(result);
      if (count.textContent) paintCount();
    }, () => {}).finally(() => {
      markersReading = false;
      if (request !== markerVersion) readMarkers();
    });
  }

  function invalidate() {
    version++;
    markerVersion++;
    countsReady = false;
  }

  function update(owner, show) {
    const changed = owner !== context;
    const entering = show && !visible;
    if (changed || entering || (visible && !show)) invalidate();
    context = owner;
    visible = show;
    if (!show) return;
    const translate = language !== locale();
    language = locale();
    calendar.refresh(entering && changed);
    if (changed || entering) {
      calendar.setCounts(new Map());
      calendar.reveal();
      readMarkers();
    }
    if (changed || entering || translate) {
      tip.textContent = l('이 기기에 30일간 보관 · 기기 시간 기준', 'Kept on this device for 30 days · Device time');
      filter.placeholder = l('반송장 / ASN', 'Waybill / ASN');
      refresh();
    }
  }

  panel.addEventListener('toggle', () => panel.open ? refresh() : version++);
  filter.oninput = () => refresh();
  return { update, invalidate };
}
