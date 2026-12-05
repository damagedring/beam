import { randomBytes } from 'node:crypto';
import { createGoogleDriveRedirect } from './google-drive-redirect.mjs';
import { createOrganizationDriveProvider, digest, organizationDriveError, readBoundedText } from './organization-drive-provider.mjs';
import { isDriveId, streamBinding, validFileTarget, validOrganizationEvent } from '../src/platform/organization-history.js';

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

function assignmentFor(config, account) {
  const {organization, workspace, name, profile, worker = null, streams = null} = config ?? {};
  if (!(isDriveId(organization) && isDriveId(workspace) && safeLabel(name) && validFileTarget(profile)) ||
      (worker === null && streams === null)) throw fail(403, 'denied');
  const valid = file => validFileTarget(file) && file.driveId === profile.driveId && file.fileId !== profile.fileId &&
    isDriveId(file.account) && safeLabel(file.label);
  if ((worker && (!valid(worker) || account !== worker.account)) ||
      (streams !== null && (!Array.isArray(streams) || streams.length > maxStreams || !streams.every(valid) ||
       new Set(streams.map(file => file.fileId)).size !== streams.length ||
       new Set(streams.map(file => file.account)).size !== streams.length))) throw fail(403, 'denied');
  return {organization, workspace, name, profile, worker, streams};
}

const historyScope = ({organization, workspace, profile, streams}) => streams &&
  digest(JSON.stringify([organization, workspace, profile.fileId,
    streams.map(({account, driveId, folderId, fileId, label}) => [account, driveId, folderId, fileId, label])]));

// Deploy this router at the organization-owned callback origin. It keeps only bounded OAuth
// transactions and short-lived sessions in memory. Assignment storage stays organization-owned.
export function createOrganizationDriveRouter({
  origin, entryPath = '/beam/', organization, resolveAssignment, clientId, clientSecret, stateSecret,
  now = Date.now, request = globalThis.fetch, conditionalReplace, createReserved,
}) {
  if (!isDriveId(organization) || typeof resolveAssignment !== 'function' ||
      !/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(entryPath)) throw Error('Invalid organization Drive configuration');
  const provider = createOrganizationDriveProvider({request, conditionalReplace, createReserved});
  const transactions = new Map();
  const sessions = new Map();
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
      const assignment = assignmentFor(await resolveAssignment(organization, account), account);
      if (assignment.organization !== organization) throw fail(403, 'denied');
      for (const [id, session] of sessions) if (now() >= session.expiresAt) sessions.delete(id);
      if (sessions.size >= 1024 || grant.expiresAt - now() < 1000) throw Error('capacity');
      const id = secret();
      sessions.set(id, {...grant, account, generation: secret()});
      return sessionCookie(id, Math.min(3600, Math.floor((grant.expiresAt - now()) / 1000)));
    },
    sessionCookieName: sessionName,
  });

  function cookieId(req) {
    const values = (req.headers.get('cookie') ?? '').split(';').map(value => value.trim())
      .filter(value => value.startsWith(sessionName + '='));
    return values.length === 1 ? values[0].slice(sessionName.length + 1) : '';
  }

  return async function handle(req) {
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
        sessions.delete(cookieId(req));
        return redirect(req);
      }
      if (!['session', 'profile', 'history', 'publish', 'disconnect'].includes(route)) throw fail(404, 'denied');
      if (req.method !== (['publish', 'disconnect'].includes(route) ? 'POST' : 'GET')) throw fail(405, 'method');
      const id = cookieId(req);
      const session = sessions.get(id);
      if (!session || now() >= session.expiresAt) {
        sessions.delete(id);
        throw fail(401, 'expired');
      }
      const {account, accessToken, generation} = session;
      if (route !== 'session' && generation !== req.headers.get('x-beam-organization-session')) throw fail(409, 'session-changed');
      if (route === 'disconnect') {
        sessions.delete(id);
        return json({}, 200, {'Set-Cookie': sessionCookie('', 0)});
      }
      if (url.searchParams.get('organization') !== organization) throw fail(403, 'denied');
      const assignment = assignmentFor(await resolveAssignment(organization, account), account);
      if (assignment.organization !== organization) throw fail(403, 'denied');
      const {profile, worker, streams, workspace, name} = assignment;
      const destination = worker ? streamBinding(organization, workspace, account, worker) : null;
      if (route === 'session') {
        return json({organization, workspace, name, profileFileId: profile.fileId, generation, destination,
          workerFileId: worker?.fileId ?? null, manager: streams !== null, historyScope: historyScope(assignment)});
      }
      if (route === 'profile') return json(await provider.profile(accessToken, assignment, req.signal));
      if (route === 'publish') {
        if (!worker) throw fail(403, 'denied');
        let packet;
        try { packet = JSON.parse(await readBoundedText(req, 4096)); }
        catch { throw fail(422, 'malformed'); }
        if (packet?.destination !== destination || !validOrganizationEvent(packet.event, profile.fileId)) {
          throw fail(403, 'denied');
        }
        const result = await provider.append(accessToken, assignment, packet.event, req.signal);
        return json(result);
      }
      if (streams === null) throw fail(403, 'denied');
      const approvedScope = historyScope(assignment);
      if (req.headers.get('x-beam-history-scope') !== approvedScope) throw fail(409, 'history-scope-changed');
      const cursor = url.searchParams.get('cursor') ?? '0';
      if (!/^(0|[1-9][0-9]{0,2})$/.test(cursor) || Number(cursor) > streams.length) throw fail(422, 'malformed');
      const start = Number(cursor);
      const covers = streams.slice(start, start + pageSize);
      const results = await Promise.all(covers.map(async target => {
        try {
          const {events, current} = await provider.stream(accessToken, assignment, target, req.signal);
          return {worker: target.label, streamId: target.fileId, revision: current.headRevisionId, events};
        } catch (error) {
          if (error.status === 401) throw error;
          const issue = [403, 404].includes(error.status) ? 'denied' : error.status === 422 ? 'malformed' : 'unavailable';
          return {worker: target.label, streamId: target.fileId, issue};
        }
      }));
      const current = assignmentFor(await resolveAssignment(organization, account), account);
      if (sessions.get(id)?.generation !== generation || now() >= session.expiresAt) throw fail(401, 'expired');
      if (historyScope(current) !== approvedScope) throw fail(409, 'history-scope-changed');
      const next = start + covers.length;
      return json({complete: next === streams.length, next: next === streams.length ? null : next, results});
    } catch (error) {
      const status = error.status ?? 503;
      return json({reason: status === 503 ? 'unavailable' : error.message}, status);
    }
  };
}
