import { intakeLocalDay, intakeWaybill } from './intake-model.js';
import { createIntakeCalendar } from './intake-calendar.js';

export function createIntakeHistory({ document, storeFor, l, customerName, matchesContext, archives }) {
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

  const formats=new Map();
  function time(entry, evidence = false) {
    const language=locale(), zone=evidence?entry.timezone:undefined;
    const key=[language,evidence,zone].join('|');
    if(!formats.has(key)){
      const options=evidence?{dateStyle:'medium',timeStyle:'medium'}:{hour:'2-digit',minute:'2-digit',hourCycle:'h23'};
      if(formats.size>=32)formats.clear();
      try{formats.set(key,{format:new Intl.DateTimeFormat(language,{...options,timeZone:zone}),zone});}
      catch{formats.set(key,{format:new Intl.DateTimeFormat(language,options)});}
    }
    const clock=formats.get(key);
    const element = node('time', clock.format.format(new Date(entry.at)));
    element.dateTime = entry.at;
    if (evidence) element.title = clock.zone || '';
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
      const planNote = node('p'), eventNote = node('p');
      planNote.hidden = eventNote.hidden = true;
      eventNote.setAttribute('role', 'status');
      let products;

      more.type = 'button';
      more.hidden = true;
      const relevant = () => detail.isConnected && visible && matchesContext(owner);
      let before = null;
      const load = async () => {
        more.disabled = true;
        try {
          const page = await storeFor(owner).historyEvents(owner.profile, record, { before });
          if (!relevant()) return;
          if (page.plan) {
            products = page.plan.products;
            planNote.hidden = false;
            planNote.textContent = page.plan.status === 'ready' ?
              l('입고 당시 상품 기록', 'Original product evidence') :
              l('당시 상품 정보가 없어 저장된 스캔 코드만 보여요.', 'Original product details unavailable. Showing captured codes only.');
          }
          if (page.integrity !== 'complete' || page.rows.some(event => event.inputOmitted)) {
            eventNote.hidden = false;
            eventNote.textContent = l('일부 스캔 정보가 없어요. 위의 입고 합계는 그대로예요.', 'Some scan evidence is unavailable. The recorded total is unchanged.');
          }
          for (const event of page.rows) {
            const item = products?.get(event.code);
            const line = node('li');
            line.value = event.sequence;
            const evidence = [item?.name, item?.sku, event.code].filter(Boolean);
            if (item) evidence.push(l('예정 ', 'Expected ') + item.expected + ' EA');
            if (event.input) evidence.push(l('입력 ', 'Input ') + event.input);
            line.append(evidence.join(' · ') + ' · ', time(event, true));
            list.append(line);
          }
          before = page.next;
          more.hidden = before === null;
        } catch (error) {
          if (relevant()) {
            const message = error.code === 'changed' ? l('기록이 바뀌었어요. 목록을 다시 열어 주세요.', 'The record changed. Refresh the list.') :
              error.code === 'expired' ? l('기록 보관 기간이 지났어요.', 'The record’s retention period ended.') :
              error.code === 'missing' ? l('이 기기에 이 기록이 없어요.', 'This record is missing from this device.') :
              l('이력을 열지 못했어요. 목록을 다시 확인해 주세요.', 'Could not open the scan history. Refresh the list.');
            list.append(node('li', message));
            more.textContent = l('목록 다시 불러오기', 'Refresh list');
            more.hidden = false;
            more.onclick = () => refresh();
          }
        } finally { more.disabled = false; }
      };
      more.onclick = load;
      list.reversed = true;
      detail.append(planNote, list, eventNote, more);
      if(record.recorded===record.expected&&archives?.enabled()){
        const exportButton=node('button',l('이 검수만 내보내기','Export this inspection'),'work-folder-tertiary');
        exportButton.type='button';exportButton.onclick=()=>archives.exportSelected(exportButton,
          options=>storeFor(owner).portableSelection(owner.profile,record,options),()=>relevant()&&detail.open);
        detail.append(exportButton);
      }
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
    const start = () => Promise.resolve().then(() => storeFor(owner).historyPage(owner.profile, { after, matches: record =>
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
    void Promise.resolve().then(() => storeFor(owner).historyDayCounts(owner.profile, relevant)).then(result => {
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
