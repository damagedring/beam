import {protectedArchives} from '../inspection-archive/frame.js';
import {isDigest, isDriveId, profileBytes, validProfileIdentity, validStreamBinding} from '../platform/organization-history.js';
import {attachOrganizationHistory, readHistoryWindow} from './organization-history-view.js';
import {createArchiveCollectionClient} from '../master-archive/collection-client.js';
import {createArchiveDelivery, verifiedArchiveRoute} from './archive-delivery.js';
import {attachArchiveCollectionManager} from './archive-collection-manager.js';

export const organizationDriveAvailable = true;
const prefix = '/integrations/organization-drive/';
const locatorKey = 'beam:organization-drive:locator:v1';
const retryDelays = [2000, 5000, 15000, 30000];
const sessionToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const errorCode = (status, reason) => Object.assign(Error(reason), {status});

function validDestination({destination, organization, workspace, workerFileId}) {
  if (destination === null) return workerFileId === null;
  return validStreamBinding(destination, organization, workspace, workerFileId);
}

export function attachOrganizationDrive({$, document, window, l, closeFileMenu, openReference, reconnectMode, reloadReference,
  applyProfile, delivery, notice, canDetach=()=>true, onRecoveryAuthorityChange=()=>{}}) {
  const panel = $('organizationDrive'), launcher = $('beamOrganizationLauncher');
  const connect = $('organizationDriveConnect'), status = $('organizationDriveStatus');
  const disconnect = $('organizationDriveDisconnect'), retry = $('organizationDriveRetry');
  const reload = $('organizationDriveReload'), guidance = $('organizationDriveReconnectHint');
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
  let nearingCapacity = false;
  let publication = '', lastSuccess = null, timer = null, attempts = 0;
  let historyRequest = null, historyCursor = 0, historyTrail = [];
  const archiveStatus=$('organizationArchiveStatus');
  const archiveManager=attachArchiveCollectionManager({$,window,l});
  let archiveClient, archiveSession, archiveProfile, archiveProgress=null;
  const archiveDelivery=createArchiveDelivery({store:delivery,changed:value=>{archiveProgress=value;paintArchive();}});

  function paintArchive(){
    const {pending,oldest,lastReceipt,cause,priorGrant}=archiveProgress??{};
    const time=at=>new Date(at).toLocaleString(l('ko-KR','en-US'));
    const problem={
      locked:l('암호화된 보관 작업은 전송하지 않고 보류해요.','Encrypted archive work is on hold. Nothing was sent for it.'),
      access:l('조직 권한과 인박스 설정을 확인하세요.','Check organization access and inbox settings.'),
      capacity:l('전송 공간이 부족해요. 대기 기록을 확인하세요.','Delivery storage is full. Check pending inspections.'),
      receipt:l('인박스 영수증을 확인할 수 없어요.','The inbox receipt could not be verified.'),
      evidence:l('인박스 파일을 만들 수 없어요. 검수 기록은 대기 중이에요.','Could not prepare the inbox file. The inspection is still pending.'),
      retry:l('연결을 확인한 뒤 다시 시도하세요.','Check the connection and retry.'),
    };
    archiveStatus.textContent=[
      pending?l('인박스 전송 대기 '+pending+'건','Awaiting inbox delivery: '+pending):'',
      priorGrant?l('이전 권한 또는 보호 설정으로 전송 보류 '+priorGrant+'건',
        'On hold under earlier access or protection settings: '+priorGrant):'',
      oldest?l('가장 오래된 대기 ','Oldest pending since ')+time(oldest):'',
      lastReceipt?l('마지막 인박스 수신 ','Last received by inbox ')+time(lastReceipt):'',
      problem[cause==='policy'?'locked':cause],
    ].filter(Boolean).join(' · ');
    archiveStatus.hidden=!archiveStatus.textContent;
  }

  function clearArchive(){
    archiveSession=archiveProfile=archiveClient=null;
    archiveDelivery.clear();
    archiveManager.disconnect();
  }

  async function connectArchive(active,identity,explicitRetry){
    if(active.archiveHeld){clearArchive();archiveProgress={cause:'locked'};paintArchive();return;}
    if(active.archiveCollection!==true){clearArchive();return;}
    if(archiveSession!==active||archiveProfile!==identity.revision){
      clearArchive();
      archiveSession=active;
      archiveProfile=identity.revision;
      archiveClient=createArchiveCollectionClient({organization,generation:active.generation,fetch:window.fetch.bind(window),signal:sessionLifetime.signal});
    }
    const client=archiveClient;
    if(active.manager)void archiveManager.connect(client);
    if(!active.destination)return;
    try{
      const binding=await client.binding();
      const route=await verifiedArchiveRoute(organization,binding,identity);
      if(client!==archiveClient||session!==active)return;
      if(!route){
        archiveDelivery.clear();
        archiveProgress={cause:!protectedArchives&&binding?.mode==='encrypted'?'policy':'access'};
        paintArchive();return;
      }
      archiveDelivery.configure({route,binding,client,workerDestination:active.destination});
      flush(explicitRetry ? {client,route} : null);
    }catch{
      if(client!==archiveClient||session!==active)return;
      archiveDelivery.clear();
      archiveProgress={cause:'access'};
      paintArchive();
    }
  }

  const authority = () => session?.destination && !session.archiveHeld && archiveProgress?.cause!=='policy' && linked ? {
    provider: 'organization-drive', destination: session.destination, generation: session.generation,
  } : null;
  const inOrganization = () => !!organization;

  let starting = false, disconnecting = false, sessionLifetime = null;
  function paint() {
    paintArchive();
    const states = {
      loading: l('조직 연결 확인 중…', 'Checking organization connection…'),
      connected: session?.name,
      linked: session?.name + ' · ' + l('조직 프로필 연결됨', 'Organization profile linked'),
      expired: l('조직에서 승인한 Google 계정으로 연결하세요.', 'Connect with the Google account approved for this organization.'),
      cancelled: l('Google 연결을 취소했어요.', 'Google connection cancelled.'),
      failed: l('Google 연결을 완료하지 못했어요.', 'Google connection did not finish.'),
      unsafe: l('현재 작업을 유지했어요.', 'Your work is kept.'),
      denied: l('이 계정이나 프로필에 대한 조직 권한을 확인할 수 없어요.', 'Organization access for this account or profile could not be verified.'),
      malformed: l('조직의 기준 프로필을 확인해 주세요.', 'Ask your administrator to check the organization profile.'),
      offline: l('오프라인 · 연결을 다시 확인할 때까지 이력이 대기해요.', 'Offline · publication waits until Beam can reconnect.'),
    };
    const progress = {
      pending: l('검수 이력 전송 대기 중', 'Inspection history pending'),
      access: l('관리자에게 조직 배정과 저장 설정을 확인해 달라고 요청하세요. 대기 이력은 유지돼요.', 'Ask your administrator to check your organization assignment and storage setup. Queued records are kept.'),
      full: l('이력 파일에 이 기록을 더 저장할 수 없어요. 관리자에게 알려 주세요. 대기 이력은 유지돼요.', 'The history file cannot fit this record. Tell your administrator; queued records are kept.'),
      held: l('저장 연결을 확인할 수 없어 이력이 대기 중이에요.', 'History is queued because the storage connection could not be verified.'),
      problem: l('검수 이력 연결을 확인해 주세요. 대기 이력은 유지돼요.', 'Check the history connection. Pending inspections are kept.'),
    };
    const last = authority() && lastSuccess && l('마지막 전송 ', 'Last published ') +
      new Date(lastSuccess).toLocaleString(l('ko-KR', 'en-US'), {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    const capacity = nearingCapacity && publication !== 'full' &&
      l('이력 파일의 저장 한도가 가까워요. 관리자에게 알려 주세요.', 'The history file is near its limit. Tell your administrator.');
    const text = [states[phase], progress[publication], capacity, last].filter(Boolean).join(' · ');
    if (status.textContent !== text) status.textContent = text;
    const needsConnection = organization && ['expired', 'cancelled', 'failed', 'unsafe', 'denied'].includes(phase);
    const mode = needsConnection ? reconnectMode() : null;
    const hints = {
      reference: l('새로고침하면 이 탭에 불러온 기준 자료가 닫혀요. Google Drive에 연결한 뒤 원본 파일을 다시 불러오세요. 완료 기록과 전송 대기 이력은 브라우저에 유지돼요.',
        'Reloading clears this tab’s loaded reference data. Load the original files again after connecting to Google Drive. Saved completions and queued history stay in this browser.'),
      carton: l('현재 기준 자료와 스캔을 유지하고 있어요. 진행 중인 검수를 완료한 뒤 기준 데이터를 다시 열어 연결하세요.',
        'Your scans and reference data are kept in this tab. Finish the open inspection, then reopen Reference Data to reconnect.'),
      returns: l('현재 반품 작업은 이 탭에 유지돼요. 새로고침 전에 설정에서 전체 작업파일을 저장하고 다운로드를 확인하세요.',
        'Your Returns work stays in this tab. Before reloading to reconnect, save the full work file from Settings and verify the download.'),
      'physical-pending': l('입력한 스캔을 기록한 뒤 기준 데이터를 다시 열어 주세요.', 'Record the pending scan, then reopen Reference Data.'),
      physical: l('이 검수를 마치거나 뒤로 나온 뒤 기준 데이터를 다시 열어 주세요.', 'Finish or leave this count, then reopen Reference Data.'),
      busy: l('자료를 불러오는 중이에요. 작업이 끝난 뒤 기준 데이터를 다시 열어 주세요.',
        'Wait for the current import to finish, then reopen Reference Data.'),
    };
    guidance.textContent = hints[mode] ?? '';
    guidance.hidden = !guidance.textContent;
    connect.hidden = mode !== 'ready';
    reload.hidden = mode !== 'reference';
    reload.disabled = starting;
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
        ...(route === 'history' ? {'X-Beam-History-Scope': expected.historyScope} : {}),
        ...(route === 'profile' ? {'X-Beam-Profile-Scope': expected.profileScope} : {}),
        ...(body === undefined ? {} : {'Content-Type': 'application/json'})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    });
    const data = await res.json();
    if (!res.ok) throw errorCode(res.status, data.reason);
    return data;
  }

  function attachSession(next) {
    const nextScope = JSON.stringify([next.generation, next.profileScope, next.historyScope, next.archiveCollection, next.archiveHeld]);
    if (nextScope !== scope || session?.manager !== next.manager) detach();
    scope = nextScope;
    if (!session) {
      session = Object.freeze(next);
      sessionLifetime = new AbortController();
    }
  }

  function detach() {
    clearTimeout(timer);
    sessionLifetime?.abort();
    sessionLifetime = null;
    nearingCapacity = false;
    scope = null; session = null; linked = false; publication = ''; lastSuccess = null; pending = false; attempts = 0;
    clearArchive();
    applyProfile(null, !!organization);
    onRecoveryAuthorityChange();
    resetHistory();
  }

  function resetHistory() {
    historyRequest?.abort();
    historyRequest = null;
    historyCursor = 0;
    historyTrail = [];
    history.reset();
  }

  async function readHistory(active, refreshSignal, cursor = historyCursor, trail = historyTrail) {
    historyRequest?.abort();
    const controller = new AbortController();
    historyRequest = controller;
    const signal = refreshSignal ? AbortSignal.any([refreshSignal, controller.signal]) : controller.signal;
    const current = () => session === active && historyRequest === controller && !signal.aborted;
    history.update('loading');
    try {
      const result = await readHistoryWindow({profileFileId: active.profileFileId, cursor,
        fetchPage: cursor => ask('history', {session: active, signal, cursor})});
      if (!current()) return;
      historyCursor = cursor;
      historyTrail = trail;
      history.update(result.issues.length || result.interrupted ? 'partial' : 'ready',
        {...result, previous: trail.at(-1) ?? null});
      return true;
    } catch (error) {
      if (!current()) return;
      if ([401, 409].includes(error.status)) throw error;
      history.update(error.status === 403 ? 'denied' : 'stale');
    } finally {
      if (historyRequest === controller) historyRequest = null;
    }
  }

  async function goToHistoryPage(cursor, trail) {
    const active = session;
    if (!active?.manager || starting) return;
    try {
      if (await readHistory(active, null, cursor, trail)) history.focusResult();
    } catch (error) {
      if (session !== active) return;
      detach();
      phase = 'expired';
      paint();
      if (error.message === 'history-scope-changed') void refresh();
    }
  }
  history.setSourceNavigation(
    cursor => goToHistoryPage(cursor, [...historyTrail, historyCursor]),
    cursor => goToHistoryPage(cursor, historyTrail.slice(0, -1)),
  );

  async function refresh(retrySession) {
    if (!organization || request || starting || disconnecting) return;
    const controller = new AbortController();
    request = controller;
    const signal = controller.signal;
    let sessionVerified = false;
    try {
      const next = await ask('session', {signal});
      if (signal.aborted) return;
      if (next.organization !== organization || !isDriveId(next.workspace) || !isDriveId(next.profileFileId) ||
          typeof next.name !== 'string' || !sessionToken(next.generation) || !isDigest(next.profileScope) ||
          typeof next.manager !== 'boolean' ||
          (next.manager ? !isDigest(next.historyScope) : next.historyScope != null) ||
          !validDestination(next)) throw errorCode(403, 'denied');
      attachSession(next);
      sessionVerified = true;
      const active = session;
      phase = linked ? 'linked' : 'connected';
      paint();
      const historyRead = active.manager ? readHistory(active, signal).then(() => null, error => error) : null;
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
        if (active.destination) {
          const confirmedAt = await delivery.lastOrganizationAcknowledgement(active.destination).catch(() => null);
          if (signal.aborted || session !== active) return;
          lastSuccess = Math.max(lastSuccess ?? 0, confirmedAt ?? 0) || null;
        }
        linked = true;
        onRecoveryAuthorityChange();
        phase = 'linked';
        paint();
        flush();
        void connectArchive(active,identity,retrySession===active);
      } catch (error) {
        if (signal.aborted || session !== active) return;
        profileError = error;
        if ([401, 403, 404, 409, 422].includes(error.status)) {
          linked = false;
          clearArchive();
          applyProfile(null, true);
          onRecoveryAuthorityChange();
        }
      }
      const historyError = await historyRead;
      if (historyError) throw historyError;
      if (profileError) throw profileError;
    } catch (error) {
      if (signal.aborted) return;
      if (error.message === 'history-scope-changed') {
        detach();
        phase = 'offline';
      } else if ([401, 409].includes(error.status)) {
        detach();
        phase = error.status === 401 && returning && phase === returning && ['cancelled', 'failed'].includes(returning)
          ? returning : 'expired';
      } else if (error.status === 403 || error.status === 404) {
        if (!sessionVerified) detach();
        linked = false;
        clearArchive();
        applyProfile(null, true);
        onRecoveryAuthorityChange();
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

  async function currentInbox(client,profile){
    try {
      return await verifiedArchiveRoute(organization,await client.binding(),profile);
    } catch(error) {
      // Only this inbox-specific refusal leaves the summary assignment intact.
      if(error.status===403 && error.code==='archive-assignment')return null;
      throw error;
    }
  }

  function flush(retryGrant=null) {
    if (!authority() || document.hidden || starting || disconnecting) return;
    if (retryGrant && retryGrant.client !== archiveClient) return;
    if (draining && retryGrant) {
      // Never lend this explicit grant to an automatic pass already in flight.
      void draining.then(() => flush(retryGrant));
      return;
    }
    void archiveDelivery.flush();
    dirty = true;
    if (draining) return;
    clearTimeout(timer);
    const active = session, route = authority(), signal = sessionLifetime.signal;
    const sameSession = () => session === active && !!authority() && !signal.aborted;
    const held = new Set();
    draining = (async () => {
      // A refresh during a drain requests a new pass with fresh exclusions.
      dirty = false;
      while (sameSession() && !document.hidden) {
        const entry = await delivery.next(route, true, held);
        if (!sameSession()) return;
        pending = !!entry || held.size > 0;
        if (!entry) { publication = held.size ? 'access' : ''; break; }
        publication = 'pending'; paint();
        const event = JSON.parse(entry.text);
        if(entry.binding || entry.proofKey){
          const client=archiveClient;
          const reauthorized=retryGrant && retryGrant.client===client &&
            retryGrant.route.destination===entry.binding?.inbox && retryGrant.route.generation===entry.binding?.generation;
          const fresh=client&&(entry.route.generation===route.generation||reauthorized)&&
            await currentInbox(client,entry.route.profile);
          if(!sameSession())return;
          const inbox=archiveDelivery.route('returns',entry.route.profile);
          if(!entry.binding||entry.proofKey!==JSON.stringify(['return-proof',entry.owner.revision])||
             client!==archiveClient||!fresh||fresh.destination!==entry.binding.inbox||
             event.id!==entry.owner.revision||event.profile?.fileId!==entry.route.profile?.fileId||
             event.profile?.revision!==entry.route.profile?.revision||
             entry.binding.destination!==route.destination||entry.binding.workspace!==entry.owner.workspaceId||
             entry.binding.profile?.fileId!==entry.route.profile?.fileId||
             entry.binding.profile?.revision!==entry.route.profile?.revision||fresh.generation!==entry.binding.generation||
             inbox?.destination!==entry.binding.inbox||inbox.generation!==entry.binding.generation){
            // Keep the parent in the queue so its successors remain blocked.
            held.add(entry.owner.revision);
            continue;
          }
        }
        const result = await ask('publish', {session: active, signal, body: {destination: route.destination, event}});
        if (!sameSession()) return;
        if (result.id !== event.id || result.fileId !== active.workerFileId) throw Error('unverified-acknowledgment');
        nearingCapacity = ['near-full','full'].includes(result.capacity?.state);
        const confirmedAt = await delivery.acknowledge(entry, Date.now(), signal, result);
        if (!sameSession()) return;
        lastSuccess = Math.max(lastSuccess ?? 0, confirmedAt ?? 0) || null;
        if (!confirmedAt) throw Error('changed');
        attempts = 0;
      }
    })().catch(error => {
      if (!sameSession()) return;
      if (error.status === 401 || ['session-changed', 'assignment-changed'].includes(error.message)) {
        detach(); phase = 'expired';
      } else if (error.status === 423) {
        publication = error.message === 'stream-full' ? 'full' : 'held';
      } else if (error.status === 403) {
        publication = 'access';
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
    if (starting || disconnecting) return;
    if (reconnectMode() !== 'ready') {phase = 'unsafe'; paint(); return;}
    starting = true; paint();
    request?.abort();
    detach();
    try {
      const result = await ask('start', {body: {}});
      const target = new URL(result.authorizeUrl);
      if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth' ||
          target.username || target.password || target.hash ||
          target.searchParams.get('redirect_uri') !== window.location.origin + prefix + 'callback' ||
          target.searchParams.get('response_type') !== 'code' ||
          target.searchParams.get('scope') !== 'https://www.googleapis.com/auth/drive.file' ||
          !sessionToken(target.searchParams.get('state'))) throw Error('invalid-redirect');
      if (reconnectMode() !== 'ready') {phase = 'unsafe'; return;}
      window.location.assign(target.href);
    } catch {
      phase = 'failed';
    } finally {
      starting = false; paint();
    }
  };
  reload.onclick = () => {
    if (reload.hidden || starting) return;
    if (reconnectMode() !== 'reference') {phase = 'unsafe'; paint(); return;}
    const target = new URL(window.location.href);
    target.searchParams.set('organization', organization);
    window.history.replaceState(null, '', target);
    reloadReference();
  };
  $('dataDialog').addEventListener('toggle', () => {if ($('dataDialog').open) paint();});
  retry.onclick = () => { attempts = 0; void refresh(session); };
  disconnect.onclick = async () => {
    if (!canDetach()) {
      notice(l('현재 검수를 마치거나 저장한 뒤 연결을 해제해 주세요.', 'Leave the current inspection before disconnecting.'),'warning');
      return;
    }
    if (disconnecting || !session) return;
    const active = session;
    disconnecting = true;
    request?.abort();
    request = null;
    detach();
    phase = 'expired'; paint();
    let refreshNeeded = false;
    try { await ask('disconnect', {session: active, body: {}}); }
    catch (error) {
      if (![401, 409].includes(error.status)) {
        notice(l('조직 연결을 해제하지 못했어요.', 'Could not disconnect the organization.'), 'warning');
        refreshNeeded = true;
      }
    } finally {
      disconnecting = false;
      if (refreshNeeded) void refresh();
    }
  };
  launcher.onclick = () => {closeFileMenu(); openReference('beamOrganizationLauncher'); void refresh();};
  window.addEventListener('online', refresh);
  window.addEventListener('focus', () => {if (!document.hidden) void refresh();});
  document.addEventListener('visibilitychange', () => {if (!document.hidden) void refresh();});
  if(organization)window.setInterval(()=>{
    if(session?.archiveCollection===true&&!document.hidden)void refresh();
  },30_000);
  document.addEventListener('change', event => {
    if (event.target?.id === 'language') {paint(); history.render();}
  });
  if (organization) {
    applyProfile(null, true);
    paint();
    if (returning || entry.searchParams.has('organization')) openReference('beamOrganizationLauncher');
    void refresh();
  }
  return {inOrganization, authority, flush, archiveRoute:(workflow,profile)=>linked?archiveDelivery.route(workflow,profile):null,
    archivePausedNotice:()=>session?.archiveCollection===true&&session.destination?()=>notice(
      l('검수는 저장됐어요. 인박스 전송을 예약하지 못했어요. 조직 인박스 승인을 확인하세요.',
        'Inspection saved. Inbox delivery was not scheduled. Check organization inbox approval.'),'warning'):null,
    flushArchive:route=>{if(linked&&!document.hidden)void archiveDelivery.flush(route);},pausedNotice: () => () => notice(
    l('검수 이력이 이 브라우저에만 있어요. 조직 프로필과 연결을 확인하세요.', 'This inspection stays on this browser. Check the organization profile and connection.'), 'warning')};
}
