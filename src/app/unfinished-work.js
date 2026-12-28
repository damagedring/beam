import { registerConfirmationAction } from '../ui/action-confirmation.js';

export function attachUnfinishedWork({document, l, sources, authorization, canOpen, restoreCopy}) {
  const $ = id => document.getElementById(id);
  const trigger = $('beamUnfinishedWork'), dialog = $('beamUnfinishedDialog');
  const close = $('beamUnfinishedClose'), host = $('beamUnfinishedSources');
  const status = $('beamUnfinishedStatus'), picker = $('beamUnfinishedFile'), importButton = $('beamUnfinishedImport');
  let request = 0, busy = false, owner = null;

  function node(tag, text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }
  function action(label, run) {
    const button = node('button', label);
    button.type = 'button';
    registerConfirmationAction(button);
    button.onclick = run;
    return button;
  }

  function showFailure() {
    status.textContent = l('저장된 작업이 바뀌었거나 열 수 없어요. 다시 불러와 확인해 주세요.',
      'The saved work changed or could not be opened. Refresh the list and check again.');
  }

  async function effect(run, closeFirst = true) {
    if (busy || !validSession() || !canOpen()) return false;
    const started = closeFirst ? ++request : request;
    const still = () => request === started && validSession();
    busy = true;
    if (closeFirst) dialog.close('apply');
    let result = false;
    try { result = await run(still); }
    catch { /* Keep the saved work visible for retry. */ }
    finally { busy = false; }
    if (still() && !result && (dialog.open || !document.querySelector('dialog:modal'))) {
      if (!dialog.open) dialog.showModal();
      showFailure();
      close.focus({preventScroll: true});
      void refresh({keepStatus: true});
    }
    return !!result;
  }

  const validSession = () => !!owner && owner === authorization();
  function renderEntry(entry) {
    const item = node('li');
    const age = Number.isFinite(Date.parse(entry.savedAt)) ?
      new Date(entry.savedAt).toLocaleString(document.documentElement.lang || 'ko') : '';
    const state = {
      reconnect: l('기준 자료 연결 필요', 'Reference required'),
      damaged: l('복구 기록 손상', 'Damaged recovery record'),
      expired: l('저장 기간 만료', 'Recovery expired'),
    }[entry.state] ?? l('저장됨', 'Saved');
    const text = [entry.label, entry.detail, entry.progress, state, age].filter(Boolean).join(' · ');
    item.append(node('span', text));
    if (entry.state !== 'damaged' && typeof entry.resume === 'function') {
      item.append(' ', action(entry.state === 'reconnect' ?
        l('기준 자료 연결', 'Connect reference') : l('이어서 작업', 'Resume'), () => void effect(entry.resume)));
    }
    if (entry.saveCopy) {
      item.append(' ', action(l('작업 사본 저장', 'Save work copy'),
        () => void effect(entry.saveCopy, false)));
    }
    return item;
  }

  async function load(source, section, after, trail, started) {
    const current = () => request === started && dialog.open && validSession();
    section.setAttribute('aria-busy', 'true');
    for (const button of section.querySelectorAll('button')) button.disabled = true;
    const children = [node('h3', source.label())];
    try {
      const result = await source.list({after, limit: 10});
      if (!current()) return;
      const entries = Array.isArray(result) ? result.slice(after || 0, (after || 0) + 10) : result.entries;
      const next = Array.isArray(result) ? (after || 0) + 10 < result.length && (after || 0) + 10 : result.next;
      if (entries.length) {
        const list = node('ul');
        list.append(...entries.map(renderEntry));
        children.push(list);
      }
      if (trail.length) {
        children.push(action(l('이전 페이지', 'Previous page'),
          () => void load(source, section, trail.at(-1), trail.slice(0, -1), started)));
      }
      if (next !== false && next != null) {
        children.push(action(l('다음 페이지', 'Next page'),
          () => void load(source, section, next, [...trail, after], started)));
      }
    } catch {
      if (!current()) return;
      children.push(node('p', l('저장된 작업을 불러오지 못했어요.', 'Could not load saved work.')),
        action(l('이 기록 다시 불러오기', 'Retry this source'),
          () => void load(source, section, after, trail, started)));
    }
    if (!current()) return;
    const focusInside = section.contains(document.activeElement);
    section.hidden = children.length === 1;
    section.replaceChildren(...children);
    section.removeAttribute('aria-busy');
    if (focusInside) (section.querySelector('button') ?? close).focus({preventScroll: true});
  }

  async function refresh({keepStatus = false} = {}) {
    if (!dialog.open || busy) return;
    const started = ++request;
    owner = authorization();
    host.replaceChildren();
    importButton.hidden = !owner || !restoreCopy?.allowed();
    if (!owner) {
      status.textContent = l('저장된 조직 작업을 보려면 다시 연결해 주세요.', 'Reconnect to see saved organization work.');
      return;
    }
    if (!keepStatus) status.textContent = l('저장된 작업을 불러오는 중…', 'Loading saved work…');
    await Promise.all(sources.filter(source => !source.allowed || source.allowed()).map(source => {
      const section = node('section');
      host.append(section);
      return load(source, section, null, [], started);
    }));
    if (request === started && !keepStatus) {
      status.textContent = host.querySelector('section:not([hidden])') ? '' :
        l('미완료 작업 없음', 'No unfinished work');
    }
  }

  function checkAuthority() {
    if (dialog.open && owner !== authorization() && !busy) void refresh();
  }
  trigger.onclick = () => {
    if (!canOpen() || dialog.open || busy) return;
    dialog.showModal();
    close.focus({preventScroll: true});
    void refresh();
  };
  close.onclick = () => { ++request; dialog.close(); };
  dialog.addEventListener('cancel', () => { ++request; });
  dialog.addEventListener('close', () => {
    if (dialog.open || busy) return;
    ++request;
    owner = null;
    host.replaceChildren();
    if (trigger.getClientRects().length) trigger.focus({preventScroll: true});
  });
  $('beamUnfinishedRetry').onclick = () => void refresh();
  importButton.onclick = () => { if (validSession() && restoreCopy.allowed() && !busy) picker.click(); };
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file || !restoreCopy.allowed()) return;
    void effect(async still => {
      if (!await restoreCopy.open(file, still) || !still()) return false;
      if (!dialog.open) dialog.showModal();
      status.textContent = l('작업 사본을 열었어요.', 'Opened the work copy.');
      return true;
    }).then(result => { if (result && dialog.open) void refresh({keepStatus: true}); });
  };
  document.addEventListener('visibilitychange', checkAuthority);
  window.addEventListener('focus', checkAuthority);
  return {checkAuthority};
}
