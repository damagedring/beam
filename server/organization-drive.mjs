import {archiveCollectionMethods} from './archive-collection.mjs';
import { randomBytes } from 'node:crypto';
import { createGoogleDriveRedirect } from './google-drive-redirect.mjs';
import { createOrganizationDriveProvider, digest, organizationDriveError, readBoundedText } from './organization-drive-provider.mjs';
import { isDriveId, storageIdentity, streamBinding, validFileTarget, validOrganizationEvent } from '../src/platform/organization-history.js';

const prefix = '/integrations/organization-drive/';
const sessionName = '__Host-beam-organization-drive';
const secret = () => randomBytes(32).toString('base64url');
const headers = {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'};
const json = (value, status = 200, extra = {}) => Response.json(value, {status, headers: {...headers, ...extra}});
const sessionCookie = (id, age) => sessionName + '=' + id + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + age;
const safeLabel = value => typeof value === 'string' && value.length >= 1 && value.length <= 120 &&
  !/[\x00-\x1f\x7f]/.test(value);
const fail = organizationDriveError;
const pageSize = 2;
const maxStreams = 100;

export function assignmentFor(config, account) {
  const {organization, workspace, name, profile, worker = null, streams = null} = config ?? {};
  if (!(isDriveId(organization) && isDriveId(workspace) && safeLabel(name) && validFileTarget(profile) && profile.format===undefined) ||
      (worker === null && streams === null)) throw fail(403, 'denied');
  const valid = file => validFileTarget(file) && storageIdentity(file) === storageIdentity(profile) &&
    file.fileId !== profile.fileId && (!profile.ownerId || file.folderId !== profile.folderId) &&
    isDriveId(file.account) && safeLabel(file.label) &&
    (file.format===undefined||file.format==='google-docs');
  if ((worker && (!valid(worker) || account !== worker.account)) ||
      (streams !== null && (!Array.isArray(streams) || streams.length > maxStreams || !streams.every(valid) ||
       new Set(streams.map(file => file.fileId)).size !== streams.length ||
       new Set(streams.map(file => file.account)).size !== streams.length))) throw fail(403, 'denied');
  return {organization, workspace, name, profile: {...profile}, worker: worker && {...worker},
    streams: streams?.map(file => ({...file})) ?? null};
}

const targetIds = target => [storageIdentity(target), target.folderId, target.fileId,
  ...(target.format ? [target.format] : [])];
const profileScope = ({organization, workspace, profile, worker}, account) =>
  digest(JSON.stringify([organization, workspace, account, targetIds(profile),
    worker && [...targetIds(worker), worker.reserved === true]]));

const historyScope = ({organization, workspace, profile, streams}) => streams &&
  digest(JSON.stringify([organization, workspace, profile.fileId,
    streams.map(target => [target.account, ...targetIds(target), target.label])]));

// Deploy this router at the organization-owned callback origin. It keeps only bounded OAuth
// transactions and short-lived sessions in memory. Assignment storage stays organization-owned.
export function createOrganizationDriveRouter({
  origin, entryPath = '/beam/', organization, resolveAssignment, clientId, clientSecret, stateSecret,
  now = Date.now, request = globalThis.fetch, conditionalReplace, createReserved, admitLogin, protectedHistory = false, getDocsWriterToken, docsWriterAccount, authorizeDocsPublication, archiveCollection,
}) {
  if (!isDriveId(organization) || typeof resolveAssignment !== 'function' ||
      !/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(entryPath)) throw Error('Invalid organization Drive configuration');
  const provider = createOrganizationDriveProvider({request, conditionalReplace, createReserved, protectedHistory, getDocsWriterToken, docsWriterAccount, authorizeDocsPublication});
  const transactions = new Map();
  const sessions = new Map();

  function revoke(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    clearTimeout(session.timer);
    session.controller.abort(fail(401, 'expired'));
  }

  function requireSession(id, session) {
    if (session && sessions.get(id) === session && now() < session.expiresAt) return;
    revoke(id);
    throw fail(401, 'expired');
  }

  async function currentAssignment(account, accessToken, signal) {
    const resolved = await resolveAssignment(organization, account, {signal});
    signal?.throwIfAborted();
    const assignment = assignmentFor(resolved, account);
    if (assignment.organization !== organization) throw fail(403, 'denied');
    await provider.checkProfileAccess(accessToken, assignment, signal);
    signal?.throwIfAborted();
    return assignment;
  }

  const returnPath = entryPath + '?organization=' + encodeURIComponent(organization);
  const redirect = createGoogleDriveRedirect({
    origin, clientId, clientSecret, stateSecret, request, now, prefix, returnPath, authorizeResponse: true,
    async rememberState(state) {
      for (const [id, expiry] of transactions) if (now() >= expiry) transactions.delete(id);
      if (transactions.size >= 256) throw Error('capacity');
      transactions.set(state, now() + 600_000);
    },
    async consumeState(state) {
      const expiry = transactions.get(state);
      transactions.delete(state);
      return expiry > now();
    },
    async beginSession(grant) {
      const account = await provider.account(grant.accessToken);
      await currentAssignment(account, grant.accessToken);
      for (const [id, session] of sessions) if (now() >= session.expiresAt) revoke(id);
      const remaining = grant.expiresAt - now();
      if (sessions.size >= 1024 || remaining < 1000) throw Error('capacity');
      const id = secret();
      const timer = setTimeout(() => revoke(id), remaining);
      timer.unref();
      sessions.set(id, {...grant, account, generation: secret(), controller: new AbortController(), timer});
      return sessionCookie(id, Math.min(3600, Math.floor(remaining / 1000)));
    },
    sessionCookieName: sessionName,
  });

  function cookieId(req) {
    const values = (req.headers.get('cookie') ?? '').split(';').map(value => value.trim())
      .filter(value => value.startsWith(sessionName + '='));
    return values.length === 1 ? values[0].slice(sessionName.length + 1) : '';
  }

  return async function handle(req, loginClient) {
    const url = new URL(req.url);
    if (url.origin !== origin || !url.pathname.startsWith(prefix)) return null;
    const route = url.pathname.slice(prefix.length);
    try {
      if (route === 'callback') return redirect(req);
      if (req.headers.get('sec-fetch-site') === 'cross-site' ||
          (req.method === 'POST' && req.headers.get('origin') !== origin)) throw fail(403, 'denied');
      if (route === 'start') {
        if (req.method !== 'POST' || url.searchParams.getAll('organization').length !== 1 ||
            url.searchParams.get('organization') !== organization) throw fail(403, 'denied');
        if (admitLogin) {
          if (!loginClient) throw fail(400, 'invalid-ingress');
          const retry = admitLogin(loginClient);
          if (retry) return json({reason: 'too-many-requests'}, 429, {'Retry-After': String(retry)});
        }
        revoke(cookieId(req));
        return redirect(req);
      }
      const archiveRoute=route.startsWith('archive-')?route.slice(8):null;
      const archiveMethod=archiveCollection&&Object.hasOwn(archiveCollectionMethods,archiveRoute)&&archiveCollectionMethods[archiveRoute];
      if(!archiveMethod&&!['session','profile','history','publish','disconnect'].includes(route))throw fail(404,'denied');
      if(req.method!==(archiveMethod||(['publish','disconnect'].includes(route)?'POST':'GET')))throw fail(405,'method');
      const id = cookieId(req);
      const session = sessions.get(id);
      requireSession(id, session);
      const {account, accessToken, generation} = session;
      const suspendedDisconnect = route === 'disconnect' && generation === null;
      if (route !== 'session' && !suspendedDisconnect &&
          (!generation || generation !== req.headers.get('x-beam-organization-session'))) {
        throw fail(409, 'session-changed');
      }
      if (route === 'disconnect') {
        revoke(id);
        return json({}, 200, {'Set-Cookie': sessionCookie('', 0)});
      }
      if (url.searchParams.get('organization') !== organization) throw fail(403, 'denied');
      const admittedController = session.controller;
      const signal = AbortSignal.any([req.signal, admittedController.signal]);
      async function assigned() {
        try {
          const assignment = await currentAssignment(account, accessToken, signal);
          requireSession(id, session);
          signal.throwIfAborted();
          return assignment;
        } catch (error) {
          if (error.status === 403 && session.generation && session.controller === admittedController) {
            // Revoke the admitted generation. The browser can rediscover an assignment with its
            // short-lived identity grant if the organization restores authorization.
            session.generation = null;
            session.controller = new AbortController();
            admittedController.abort(fail(409, 'session-changed'));
          }
          throw error;
        }
      }

      const assignment = await assigned();
      signal.throwIfAborted();
      const admittedProfile = profileScope(assignment, account);
      const approvedHistory = historyScope(assignment);
      async function revalidate() {
        const current = await assigned();
        const history = route === 'history' || archiveRoute !== null;
        if (profileScope(current, account) === admittedProfile &&
            (!history || historyScope(current) === approvedHistory)) return current;
        const error = fail(409, history ? 'history-scope-changed' : 'assignment-changed');
        // Allow session discovery to refresh the assignment while retiring admitted operations.
        if (session.controller === admittedController) {
          session.controller = new AbortController();
          admittedController.abort(error);
        }
        throw error;
      }

      const {profile, worker, streams, workspace, name} = assignment;
      const destination = worker ? streamBinding(organization, workspace, account, worker) : null;
      if (route === 'session') {
        session.generation ??= secret();
        return json({organization, workspace, name, profileFileId: profile.fileId, generation: session.generation, destination,
          workerFileId: worker?.fileId ?? null, manager: streams !== null, historyScope: approvedHistory,
          profileScope: admittedProfile,...(archiveCollection?{archiveCollection:true}:{}),
          ...(archiveCollection?.heldFor?.(account)?{archiveHeld:true}:{})});
      }
      if(archiveMethod){
        return await archiveCollection(archiveRoute,req,{account,generation,signal,assignment,revalidate,accessToken,
          readProfile:()=>provider.profile(accessToken,assignment,signal)});
      }
      if (route === 'profile') {
        if (req.headers.get('x-beam-profile-scope') !== admittedProfile) throw fail(409, 'assignment-changed');
        let result;
        try { result = await provider.profile(accessToken, assignment, signal); }
        catch (error) {
          if (error.status === 403) await assigned();
          throw error;
        }
        await revalidate();
        signal.throwIfAborted();
        return json(result);
      }
      if (route === 'publish') {
        if (!worker) throw fail(403, 'denied');
        if(archiveCollection?.heldFor?.(account))throw fail(423,'archive-locked');
        let packet;
        try { packet = JSON.parse(await readBoundedText(req, 4096, undefined, signal)); }
        catch {
          signal.throwIfAborted();
          throw fail(422, 'malformed');
        }
        if (packet?.destination !== destination || Object.keys(packet).length !== 2 ||
            !validOrganizationEvent(packet.event, profile.fileId)) {
          throw fail(403, 'denied');
        }
        const result = await provider.append(accessToken, assignment, packet.event, signal, revalidate);
        await revalidate();
        signal.throwIfAborted();
        return json(result);
      }
      if (streams === null) throw fail(403, 'denied');
      if (req.headers.get('x-beam-history-scope') !== approvedHistory) throw fail(409, 'history-scope-changed');
      const cursor = url.searchParams.get('cursor') ?? '0';
      if (!/^(0|[1-9][0-9]{0,2})$/.test(cursor) || Number(cursor) > streams.length) throw fail(422, 'malformed');
      const start = Number(cursor);
      const covers = streams.slice(start, start + pageSize);
      const results = await Promise.all(covers.map(async target => {
        try {
          const {events, current, capacity} = await provider.stream(accessToken, assignment, target, signal);
          return {worker: target.label, streamId: target.fileId, revision: current.headRevisionId, events, capacity};
        } catch (error) {
          if (error.status === 401) throw error;
          const issue = [403, 404].includes(error.status) ? 'denied' : error.status === 422 ? 'malformed' : 'unavailable';
          return {worker: target.label, streamId: target.fileId, issue};
        }
      }));
      await revalidate();
      signal.throwIfAborted();
      const next = start + covers.length;
      return json({complete: next === streams.length, next: next === streams.length ? null : next, results});
    } catch (error) {
      const status = error.status ?? 503;
      if (status === 401) revoke(cookieId(req));
      return json({reason: status === 503 ? 'unavailable' : error.message,
        ...(status === 423 && error.message === 'stream-full' && error.capacity ? {capacity:error.capacity} : {})}, status);
    }
  };
}
