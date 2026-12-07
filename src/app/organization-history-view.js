import {docsHistoryUnits, historyBytes, isDriveId, maxHistoryRows, validOrganizationEvent} from '../platform/organization-history.js';

const pageSize = 20;
const sourcesPerPage = 2;
const maxSources = 100;
const sourceIssues = ['denied', 'unavailable', 'malformed'];
const capacityLimits = new Map([['events',maxHistoryRows],['utf8-bytes',historyBytes],['utf16-units',docsHistoryUnits]]);
function projectCapacity(worker, capacity) {
  if (!['near-full','full'].includes(capacity?.state) || !Array.isArray(capacity.measures) ||
      capacity.measures.length < 2 || capacity.measures.length > 3) return null;
  const valid = row => capacityLimits.get(row?.unit) === row?.limit && Number.isSafeInteger(row?.used) &&
    row.used >= 0 && row.used <= row.limit;
  if (!capacity.measures.every(valid) || new Set(capacity.measures.map(row=>row.unit)).size!==capacity.measures.length) return null;
  const key = capacity.measures.reduce((a,b)=>a.used/a.limit >= b.used/b.limit?a:b);
  return {worker,ratio:Math.floor(100*key.used/key.limit),unit:key.unit,used:key.used,limit:key.limit};
}
const normalText = value => value.normalize('NFKC').toLocaleLowerCase();

function projectSource(source, profileFileId) {
  if (sourceIssues.includes(source.issue)) return {issue: {worker: source.worker, issue: source.issue}};
  if (source.issue != null || !Array.isArray(source.events) || source.events.length > maxHistoryRows) {
    return {issue: {worker: source.worker, issue: 'malformed'}};
  }
  const seen = new Set(), superseded = new Set();
  for (const event of source.events) {
    if (!validOrganizationEvent(event, profileFileId) || seen.has(event.id)) {
      return {issue: {worker: source.worker, issue: 'malformed'}};
    }
    seen.add(event.id);
    if (event.previousRevision) superseded.add(event.previousRevision);
  }
  return {capacity:projectCapacity(source.worker,source.capacity),rows: source.events.filter(event => !superseded.has(event.id)).map(event => ({
    ...event, worker: source.worker, search: normalText([source.worker, event.work, event.carton].filter(Boolean).join(' ')),
  }))};
}

function projectPage(data, cursor, seen, profileFileId) {
  if (!Array.isArray(data?.results) || data.results.length > sourcesPerPage ||
      !(data.complete === true && data.next === null ||
        data.complete === false && data.results.length === sourcesPerPage &&
        data.next === cursor + sourcesPerPage && data.next < maxSources)) throw Error('invalid history page');
  for (const source of data.results) {
    if (!isDriveId(source?.streamId) || seen.has(source.streamId) || typeof source.worker !== 'string' ||
        !source.worker.length || source.worker.length > 120) throw Error('invalid history source');
    seen.add(source.streamId);
  }
  return data.results.map(source => projectSource(source, profileFileId));
}

// One bounded window. Prefetch only one extra page and only when fewer than
// one visible page survives revision reduction. Filters never fetch by typing.
export async function readHistoryWindow({profileFileId, cursor, fetchPage}) {
  const seen = new Set(), rows = [], issues = [], capacity = [];
  let next = cursor, checked = null, interrupted = false;
  for (let page = 0; page < 2; page++) {
    try {
      const data = await fetchPage(next);
      const projected = projectPage(data, next, seen, profileFileId);
      for (const source of projected) {
        if (source.issue) issues.push(source.issue);
        else { rows.push(...source.rows); if(source.capacity)capacity.push(source.capacity); }
      }
      checked = new Date().toISOString();
      next = data.next;
      if (next === null || rows.length >= pageSize) break;
    } catch (error) {
      if (!checked || [401, 403, 409].includes(error.status)) throw error;
      interrupted = true;
      break;
    }
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  return {rows, issues, checked, next, interrupted, capacity};
}

export function attachOrganizationHistory({$, document, l}) {
  const region = $('organizationDriveHistory'), status = $('organizationHistoryStatus');
  const container = $('organizationHistoryRows'), more = $('organizationHistoryMore');
  const fewer = $('organizationHistoryFewer'), nextSource = $('organizationHistoryNextSource');
  const previousSource = $('organizationHistoryPreviousSource');
  const filters = ['Search', 'Workflow', 'Date', 'Outcome'].map(name => $('organizationHistory' + name));
  const labels = {
    'blind-return': ['ASN 없는 반품', 'Blind returns'], recorded: ['실물 검수 완료', 'Physical count recorded'],
    return: ['반품', 'Returns'], outbound: ['출고', 'Outbound'], inventory: ['재고', 'Inventory'],
    matched: ['일치', 'Matched'], difference: ['차이 기록', 'Discrepancy recorded'],
    location: ['Location 전체', 'Whole Location'], carton: ['박스별', 'By carton'],
    denied: ['권한 없음', 'Access denied'], unavailable: ['연결 불가', 'Unavailable'], malformed: ['파일 확인 필요', 'Invalid file'],
  };
  const label = name => labels[name] ? l(...labels[name]) : '';
  const time = value => new Date(value).toLocaleString(l('ko-KR', 'en-US'), {dateStyle: 'medium', timeStyle: 'medium'});
  const day = value => {
    const date = new Date(value);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
  };
  let rows = [], offset = 0, checked = null, issues = [], capacity = [], phase = '', next = null, previous = null;
  const make = (tag, text) => Object.assign(document.createElement(tag), {textContent: text});
  function render() {
    const [query, workflow, date, outcome] = filters.map(control => control.value.trim());
    const terms = normalText(query).split(/\s+/u).filter(Boolean);
    const matched = rows.filter(event => (!workflow || event.workflow === workflow) &&
      (!outcome || event.outcome === outcome) && (!date || day(event.at) === date) &&
      terms.every(term => event.search.includes(term)));
    const state = {
      loading: l('이력 확인 중…', 'Checking inspection history…'),
      denied: l('이력에 접근할 수 없어요. 조직 연결을 확인하세요.', 'History access denied. Check the organization connection.'),
      stale: l('현재 이력을 확인할 수 없어요. 연결 후 다시 확인하세요.', 'History is unavailable. Reconnect to check again.'),
      partial: l('현재 범위의 일부 이력을 확인하지 못했어요.', 'Some history in the current sources is unavailable.'),
      ready: '',
    };
    const paged = phase === 'ready' || phase === 'partial';
    const hasMoreSources = next !== null || previous !== null;
    const coverage = paged && hasMoreSources && l('현재 표시된 작업자 자료에서 검색 중', 'Searching the current worker sources');
    const empty = paged && !matched.length && l(
      hasMoreSources || phase === 'partial' ? '현재 자료에 검색 결과가 없어요.' : '조건에 맞는 검수 이력이 없어요.',
      hasMoreSources || phase === 'partial' ? 'No matches in the current sources.' : 'No matching inspections.');
    const units = {events:l('건','events'),'utf8-bytes':'UTF-8 B','utf16-units':l('UTF-16 단위','UTF-16 units')};
    const limits = capacity.map(row=>row.worker+' · '+l('저장 한도','Capacity')+' '+row.used.toLocaleString()+' / '+row.limit.toLocaleString()+' '+units[row.unit]);
    const text = [state[phase], coverage, empty, checked && l('마지막 확인 ', 'Last checked ') + time(checked),
      ...issues.map(issue => issue.worker + ' · ' + label(issue.issue)), ...limits].filter(Boolean).join(' · ');
    if (status.textContent !== text) status.textContent = text;
    container.replaceChildren(...matched.slice(offset, offset + pageSize).map(event => {
      const details = document.createElement('details');
      details.className = 'panel';
      details.append(
        make('summary', [event.work, event.carton, label(event.workflow), label(event.outcome), event.worker].filter(Boolean).join(' · ')),
        make('p', [time(event.at), label(event.method), l('스캔 ', 'Scans ') + event.scanCount].filter(Boolean).join(' · ')),
        make('p', l('프로필 버전 ', 'Profile revision ') + event.profile.revision.slice(0, 12)),
        make('p', event.reference === null ? l('연결된 기준 자료 없음', 'No reference linked') :
          l('기준 자료 ', 'Reference ') + event.reference.slice(0, 12)),
        make('p', l('검수 실행 ', 'Run ') + event.runId),
      );
      if (event.previousRevision) details.append(make('p', l('이전 검수 ', 'Rechecks ') + event.previousRevision));
      return details;
    }));
    more.hidden = matched.length <= offset + pageSize;
    fewer.hidden = offset === 0;
    nextSource.hidden = !paged || next === null;
    previousSource.hidden = !paged || previous === null;
  }
  function changeResultPage(change) {
    offset += change;
    render();
    container.children[0]?.querySelector('summary')?.focus();
  }
  for (const control of filters) control.addEventListener('input', () => {offset = 0; render();});
  more.onclick = () => changeResultPage(pageSize);
  fewer.onclick = () => changeResultPage(-pageSize);
  return {
    reset() {
      region.hidden = true;
      checked = null; rows = []; issues = []; capacity = []; phase = ''; offset = 0; next = null; previous = null;
      for (const control of filters) control.value = '';
      render();
    },
    update(state, result) {
      region.hidden = false;
      phase = state;
      offset = 0;
      ({rows = [], checked = null, issues = [], capacity = [], next = null, previous = null} = result ?? {});
      render();
    },
    setSourceNavigation(onNext, onPrevious) {
      nextSource.onclick = () => {if (next !== null) void onNext(next);};
      previousSource.onclick = () => {if (previous !== null) void onPrevious(previous);};
    },
    focusResult() { (container.children[0]?.querySelector('summary') ?? status).focus(); },
    render,
  };
}
