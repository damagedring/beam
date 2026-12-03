const pageSize = 20;
export const renderedHistoryLimit = 2000;

export function attachOrganizationHistory({$, document, l}) {
  const region = $('organizationDriveHistory'), status = $('organizationHistoryStatus');
  const container = $('organizationHistoryRows'), more = $('organizationHistoryMore');
  const filters = ['Search', 'Workflow', 'Date', 'Outcome'].map(name => $('organizationHistory' + name));
  const labels = {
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
  let rows = [], limit = pageSize, checked = null, issues = [], phase = '';
  const make = (tag, text) => Object.assign(document.createElement(tag), {textContent: text});
  function render() {
    const [query, workflow, date, outcome] = filters.map(control => control.value.trim());
    const terms = query.normalize('NFKC').toLocaleLowerCase().split(/\s+/u).filter(Boolean);
    const matched = rows.filter(event => (!workflow || event.workflow === workflow) &&
      (!outcome || event.outcome === outcome) && (!date || day(event.at) === date) &&
      terms.every(term => [event.worker, event.work, event.carton].filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase().includes(term)));
    const state = {
      loading: l('이력 확인 중…', 'Checking inspection history…'),
      denied: l('이력에 접근할 수 없어요. 조직 연결을 확인하세요.', 'History access denied. Check the organization connection.'),
      stale: l('현재 이력을 확인할 수 없어요. 연결 후 다시 확인하세요.', 'History is unavailable. Reconnect to check again.'),
      partial: l('일부 이력만 표시돼요.', 'Some inspection history is unavailable.'),
      ready: matched.length ? '' : l('조건에 맞는 검수 이력이 없어요.', 'No matching inspections.'),
    };
    const text = [state[phase], checked && l('마지막 확인 ', 'Last checked ') + time(checked),
      ...issues.map(issue => issue.worker + ' · ' + label(issue.issue))].filter(Boolean).join(' · ');
    if (status.textContent !== text) status.textContent = text;
    container.replaceChildren(...matched.slice(0, limit).map(event => {
      const details = document.createElement('details');
      details.className = 'panel';
      details.append(
        make('summary', [event.work, event.carton, label(event.workflow), label(event.outcome), event.worker].filter(Boolean).join(' · ')),
        make('p', [time(event.at), label(event.method), l('스캔 ', 'Scans ') + event.scanCount].filter(Boolean).join(' · ')),
        make('p', l('프로필 버전 ', 'Profile revision ') + event.profile.revision.slice(0, 12)),
        make('p', l('기준 자료 ', 'Reference ') + event.reference.slice(0, 12)),
        make('p', l('검수 실행 ', 'Run ') + event.runId),
      );
      if (event.previousRevision) details.append(make('p', l('이전 검수 ', 'Rechecks ') + event.previousRevision));
      return details;
    }));
    more.hidden = matched.length <= limit;
  }
  for (const control of filters) control.addEventListener('input', () => {limit = pageSize; render();});
  more.onclick = () => {
    const index = limit;
    limit += pageSize;
    render();
    container.children[index]?.querySelector('summary')?.focus();
  };
  return {
    reset() {
      region.hidden = true;
      checked = null; rows = []; issues = []; phase = ''; limit = pageSize;
      for (const control of filters) control.value = '';
      render();
    },
    update(next, result) {
      region.hidden = false;
      phase = next;
      if (result) ({rows, checked, issues} = result);
      else {rows = []; issues = [];}
      render();
    },
    render,
  };
}
