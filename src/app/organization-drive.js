import {isDriveId, profileBytes, validOrganizationEvent, validProfileIdentity} from '../platform/organization-history.js';
import {attachOrganizationHistory, renderedHistoryLimit} from './organization-history-view.js';

export const organizationDriveAvailable = true;
const prefix = '/integrations/organization-drive/';
const locatorKey = 'beam:organization-drive:locator:v1';
const retryDelays = [2000, 5000, 15000, 30000];
const sessionToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const errorCode = (status, reason) => Object.assign(Error(reason), {status});

export function attachOrganizationDrive({$, document, window, l, closeFileMenu, openReference, canRedirect,
  applyProfile, delivery, notice}) {
  const panel = $('organizationDrive'), launcher = $('beamOrganizationLauncher');
  const connect = $('organizationDriveConnect'), status = $('organizationDriveStatus');
  const disconnect = $('organizationDriveDisconnect'), retry = $('organizationDriveRetry');
  const history = attachOrganizationHistory({$, document, l});
  const entry = new URL(window.location.href);
  let organization = entry.searchParams.get('organization');
  const returning = isDriveId(organization) ? entry.searchParams.get('drive') : null;
  if (returning) {
    entry.searchParams.delete('drive');
    window.history.replaceState(null, '', entry);
  }
  try {
    if (isDriveId(organization)) window.sessionStorage.setItem(locatorKey, organization);
    else if (organization === null) organization = window.sessionStorage.getItem(locatorKey);
  } catch {}
  if (!isDriveId(organization)) organization = '';
  panel.hidden = !organization;
  launcher.hidden = !organization;
  let session = null, scope = null, request = null, linked = false, dirty = false, draining = null, pending = false;
  let phase = organization ? returning || 'loading' : '';
  let publication = '', lastSuccess = null, timer = null, attempts = 0;

  const authority = () => session?.destination && linked ? {
    provider: 'organization-drive', destination: session.destination, generation: session.generation,
  } : null;
  const inOrganization = () => !!organization;

  let starting = false;
  function paint() {
    const states = {
      loading: l('조직 연결 확인 중…', 'Checking organization connection…'),
      connected: session?.name,
      linked: session?.name + ' · ' + l('조직 프로필 연결됨', 'Organization profile linked'),
      expired: l('조직에서 승인한 Google 계정으로 연결하세요.', 'Connect with the Google account approved for this organization.'),
      cancelled: l('Google 연결을 취소했어요.', 'Google connection cancelled.'),
      failed: l('Google 연결을 완료하지 못했어요.', 'Google connection did not finish.'),
      unsafe: l('현재 작업을 유지했어요. 진행 중인 작업을 마친 후 새 작업 전에 연결하세요.', 'Your work is kept. Connect before starting a new inspection.'),
      denied: l('이 계정이나 프로필에 대한 조직 권한을 확인할 수 없어요.', 'Organization access for this account or profile could not be verified.'),
      malformed: l('조직의 기준 프로필을 확인해 주세요.', 'Ask your administrator to check the organization profile.'),
      offline: l('오프라인 · 연결을 다시 확인할 때까지 이력이 대기해요.', 'Offline · publication waits until Beam can reconnect.'),
    };
    const progress = {
      pending: l('검수 이력 전송 대기 중', 'Inspection history pending'),
      held: l('공유 드라이브 기록을 확인할 수 없어 이력이 대기 중이에요.', 'History is queued. Shared Drive writes are on hold.'),
      problem: l('검수 이력 연결을 확인해 주세요. 대기 이력은 유지돼요.', 'Check the history connection. Pending inspections are kept.'),
    };
    const last = lastSuccess && l('마지막 전송 ', 'Last published ') + new Date(lastSuccess).toLocaleTimeString(l('ko-KR', 'en-US'), {hour: '2-digit', minute: '2-digit', second: '2-digit'});
    const text = [states[phase], progress[publication], last].filter(Boolean).join(' · ');
    if (status.textContent !== text) status.textContent = text;
    connect.hidden = !organization || !['expired', 'cancelled', 'failed', 'unsafe', 'denied'].includes(phase);
    connect.querySelector('button').disabled = starting;
    disconnect.hidden = !session;
    retry.hidden = !organization || !(pending || ['denied', 'malformed', 'offline', 'failed'].includes(phase));
  }

  async function ask(route, {session: expected, signal, body, cursor} = {}) {
    const query = new URLSearchParams({organization, ...(cursor === undefined ? {} : {cursor})});
    const res = await window.fetch(prefix + route + '?' + query, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
      headers: {Accept: 'application/json', ...(expected ? {'X-Beam-Organization-Session': expected.generation} : {}),
        ...(body === undefined ? {} : {'Content-Type': 'application/json'})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    });
    const data = await res.json();
    if (!res.ok) throw errorCode(res.status, data.reason);
    return data;
  }

  function attachSession(next) {
    const nextScope = JSON.stringify([next.organization, next.workspace, next.destination, next.generation, next.profileFileId]);
    if (nextScope !== scope || session?.manager !== next.manager) detach();
    scope = nextScope;
    if (!session) session = Object.freeze(next);
  }

  function detach() {
    clearTimeout(timer);
    scope = null; session = null; linked = false; publication = ''; lastSuccess = null; pending = false; attempts = 0;
    applyProfile(null, !!organization);
    history.reset();
  }

  async function readHistory(active, signal) {
    history.update('loading');
    let cursor = 0, complete = false;
    const rows = [], issues = [], streams = new Set(), seen = new Set();
    try {
      for (let page = 0; page < 50; page++) {
        const data = await ask('history', {session: active, signal, cursor});
        if (session !== active || signal.aborted) return;
        if (!Array.isArray(data.results) || data.results.length > 2) throw Error('unavailable');
        for (const source of data.results) {
          if (!isDriveId(source?.streamId) || streams.has(source.streamId) || typeof source.worker !== 'string') throw Error('unavailable');
          streams.add(source.streamId);
          if (source.issue) { issues.push(source); continue; }
          if (!Array.isArray(source.events) || source.events.some(e => !validOrganizationEvent(e, active.profileFileId))) {
            issues.push({...source, issue: 'malformed'});
            continue;
          }
          for (const event of source.events) {
            const key = JSON.stringify([source.streamId, event.id]);
            if (seen.has(key)) continue;
            seen.add(key); rows.push({...event, worker: source.worker, stream: source.streamId});
          }
        }
        if (data.complete === true && data.next === null) { complete = true; break; }
        if (rows.length >= renderedHistoryLimit) break;
        if (!Number.isInteger(data.next) || data.next <= cursor) throw Error('unavailable');
        cursor = data.next;
      }
    } catch (error) {
      if (session !== active || signal.aborted) return;
      if ([401, 409].includes(error.status)) throw error;
      if (error.status === 403) { history.update('denied'); return; }
    }
    if (session !== active || signal.aborted) return;
    rows.sort((a, b) => b.at.localeCompare(a.at));
    const superseded = new Set(rows.filter(row => row.previousRevision).map(row => JSON.stringify([row.stream, row.previousRevision])));
    const latest = rows.filter(row => !superseded.has(JSON.stringify([row.stream, row.id])));
    const overLimit = latest.length > renderedHistoryLimit;
    const result = {rows: latest.slice(0, renderedHistoryLimit), issues, checked: new Date().toISOString()};
    history.update(complete && !overLimit ? issues.length ? 'partial' : 'ready' : rows.length || issues.length ? 'partial' : 'stale', result);
  }

  async function refresh() {
    if (!organization || request || starting) return;
    const controller = new AbortController();
    request = controller;
    const signal = controller.signal;
    let sessionVerified = false;
    try {
      const next = await ask('session', {signal});
      if (signal.aborted) return;
      if (next.organization !== organization || !isDriveId(next.workspace) || !isDriveId(next.profileFileId) ||
          typeof next.name !== 'string' || !sessionToken(next.generation) || typeof next.manager !== 'boolean' ||
          !(next.destination === null && next.workerFileId === null ||
            typeof next.destination === 'string' && next.destination.length <= 1120 && isDriveId(next.workerFileId))) throw errorCode(403, 'denied');
      attachSession(next);
      sessionVerified = true;
      const active = session;
      phase = linked ? 'linked' : 'connected';
      paint();
      const historyRead = active.manager ? readHistory(active, signal) : null;
      let profileError;
      try {
        const {fileId, revision, text} = await ask('profile', {session: active, signal});
        if (signal.aborted || session !== active) return;
        const identity = {fileId, revision};
        if (fileId !== next.profileFileId || !validProfileIdentity(identity) || typeof text !== 'string') throw errorCode(422, 'malformed');
        const bytes = new TextEncoder().encode(text);
        if (bytes.byteLength > profileBytes) throw errorCode(422, 'malformed');
        const hash = await window.crypto.subtle.digest('SHA-256', bytes);
        if (signal.aborted || session !== active) return;
        if (revision !== Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')) throw errorCode(422, 'malformed');
        try { applyProfile({identity, text, destination: active.destination, generation: active.generation}, true); }
        catch { throw errorCode(422, 'malformed'); }
        linked = true;
        phase = 'linked';
        paint();
        flush();
      } catch (error) {
        profileError = error;
        if ([401, 403, 404, 409, 422].includes(error.status)) {
          linked = false;
          applyProfile(null, true);
        }
      }
      await historyRead;
      if (profileError) throw profileError;
    } catch (error) {
      if (signal.aborted) return;
      if ([401, 409].includes(error.status)) {
        detach();
        phase = error.status === 401 && returning && phase === returning && ['cancelled', 'failed'].includes(returning)
          ? returning : 'expired';
      } else if (error.status === 403 || error.status === 404) {
        if (!sessionVerified) detach();
        linked = false;
        applyProfile(null, true);
        phase = 'denied';
      } else if (error.status === 422) {
        phase = 'malformed';
      } else {
        if (session?.manager) history.update('stale');
        phase = 'offline';
      }
    } finally {
      if (request === controller) request = null;
      paint();
    }
  }

  function flush() {
    if (!authority() || document.hidden) return;
    dirty = true;
    if (draining) return;
    clearTimeout(timer);
    const active = session, route = authority();
    const sameSession = () => session?.generation === active.generation && session?.destination === active.destination;
    draining = (async () => {
      while (dirty && sameSession() && !document.hidden) {
        dirty = false;
        const entry = await delivery.next(route, true);
        pending = !!entry;
        if (!entry) { publication = ''; break; }
        publication = 'pending'; paint();
        const event = JSON.parse(entry.text);
        const result = await ask('publish', {session: active, body: {destination: route.destination, event}});
        if (!sameSession()) return;
        if (result.id !== event.id || result.fileId !== active.workerFileId) throw Error('unverified-acknowledgment');
        await delivery.acknowledge(entry);
        if (!sameSession()) return;
        lastSuccess = Date.now(); attempts = 0; dirty = true;
      }
    })().catch(error => {
      if (!sameSession()) return;
      if (error.status === 401 || error.message === 'session-changed') {
        detach(); phase = 'expired';
      } else if (error.status === 423) {
        publication = 'held';
      } else {
        publication = 'problem';
        if ((!error.status || error.status >= 500 || error.message === 'changed') && attempts < retryDelays.length) {
          timer = setTimeout(flush, retryDelays[attempts++]);
        }
      }
      dirty = false;
    }).finally(() => {
      draining = null; paint();
      if (dirty && !document.hidden) flush();
    });
  }

  connect.onsubmit = async event => {
    event.preventDefault();
    if (starting) return;
    if (!canRedirect()) {phase = 'unsafe'; paint(); return;}
    starting = true; paint();
    request?.abort();
    try {
      const result = await ask('start', {body: {}});
      const target = new URL(result.authorizeUrl);
      if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth' ||
          target.username || target.password || target.hash ||
          target.searchParams.get('redirect_uri') !== window.location.origin + prefix + 'callback' ||
          target.searchParams.get('response_type') !== 'code' ||
          target.searchParams.get('scope') !== 'https://www.googleapis.com/auth/drive.file' ||
          !sessionToken(target.searchParams.get('state'))) throw Error('invalid-redirect');
      if (!canRedirect()) {phase = 'unsafe'; return;}
      window.location.assign(target.href);
    } catch {
      phase = 'failed';
    } finally {
      starting = false; paint();
    }
  };
  retry.onclick = () => { attempts = 0; void refresh(); };
  disconnect.onclick = async () => {
    const active = session;
    request?.abort();
    request = null;
    try { await ask('disconnect', {session: active, body: {}}); }
    catch (error) {
      if (![401, 409].includes(error.status)) {
        notice(l('조직 연결을 해제하지 못했어요.', 'Could not disconnect the organization.'), 'warning');
        return;
      }
    }
    detach(); phase = 'expired'; paint();
  };
  launcher.onclick = () => {closeFileMenu(); openReference('beamOrganizationLauncher'); void refresh();};
  window.addEventListener('online', refresh);
  window.addEventListener('focus', () => {if (!document.hidden) void refresh();});
  document.addEventListener('visibilitychange', () => {if (!document.hidden) void refresh();});
  document.addEventListener('change', event => {
    if (event.target?.id === 'language') {paint(); history.render();}
  });
  if (organization) {
    applyProfile(null, true);
    paint();
    if (returning || entry.searchParams.has('organization')) openReference('beamOrganizationLauncher');
    void refresh();
  }
  return {inOrganization, authority, flush, pausedNotice: () => () => notice(
    l('검수 이력이 이 브라우저에만 있어요. 조직 프로필과 연결을 확인하세요.', 'This inspection stays on this browser. Check the organization profile and connection.'), 'warning')};
}
