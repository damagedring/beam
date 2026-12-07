import { createHash } from 'node:crypto';
import { historyBytes, historyStream, isDriveId, maxHistoryRows, profileBytes, readOrganizationHistory,
  sameOrganizationEvent, streamBinding } from '../src/platform/organization-history.js';

export const organizationDriveError = (status, reason) => Object.assign(Error(reason), {status});
const fail = organizationDriveError;
const api = 'https://www.googleapis.com/drive/v3/';
const fields = 'id,driveId,parents,mimeType,trashed,size,version,headRevisionId,capabilities(canEdit),owners(permissionId),appProperties';
export const digest = text => createHash('sha256').update(text).digest('hex');

export async function readBoundedText(response, limit, expected, signal) {
  const length = response.headers.get('content-length');
  if (!response.body || (length !== null && Number(length) > limit)) throw fail(422, 'malformed');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, {once: true});
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let count = 0;
  const chunks = [];
  try {
    signal?.throwIfAborted();
    for (;;) {
      const {done, value} = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      count += value.byteLength;
      if (count > limit || (expected !== undefined && count > expected)) throw fail(422, 'malformed');
      chunks.push(decoder.decode(value, {stream: true}));
    }
    if (expected !== undefined && count !== expected) throw fail(409, 'changed');
    chunks.push(decoder.decode());
    return chunks.join('');
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof TypeError) throw fail(422, 'malformed');
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export function createOrganizationDriveProvider({request = globalThis.fetch, conditionalReplace, createReserved, protectedHistory = false} = {}) {
  async function get(token, path, params, signal) {
    signal?.throwIfAborted();
    const response = await request(api + path + '?' + new URLSearchParams(params), {
      headers: {Authorization: 'Bearer ' + token}, redirect: 'error', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    });
    signal?.throwIfAborted();
    if (response.status === 401) throw fail(401, 'expired');
    if (response.status === 403 || response.status === 404) throw fail(response.status, 'denied');
    if (!response.ok) throw fail(503, 'unavailable');
    return response;
  }

  async function account(token, signal) {
    const data = await (await get(token, 'about', {fields: 'user(permissionId)'}, signal)).json();
    const id = data.user?.permissionId;
    if (!isDriveId(id)) throw fail(403, 'denied');
    return id;
  }

  async function metadata(token, target, signal) {
    const data = await (await get(token, 'files/' + target.fileId, {fields, supportsAllDrives: 'true'}, signal)).json();
    const rightStorage = target.ownerId
      ? data.driveId === undefined && Array.isArray(data.owners) && data.owners.length === 1 &&
        data.owners[0]?.permissionId === target.ownerId
      : data.driveId === target.driveId;
    if (data.id !== target.fileId || !rightStorage || data.parents?.length !== 1 ||
        data.parents[0] !== target.folderId || data.trashed !== false || data.mimeType !== 'application/json') {
      throw fail(403, 'denied');
    }
    if (typeof data.version !== 'string' || !/^\d+$/.test(data.version) || !isDriveId(data.headRevisionId) ||
        typeof data.size !== 'string' || !/^\d+$/.test(data.size)) throw fail(422, 'malformed');
    return data;
  }

  async function readFile(token, target, limit, signal, verify) {
    const before = await metadata(token, target, signal);
    verify(before);
    const size = Number(before.size);
    if (!Number.isSafeInteger(size) || size < 1 || size > limit) throw fail(422, 'malformed');
    const params = {alt: 'media', supportsAllDrives: 'true'};
    const response = await get(token, 'files/' + target.fileId, params, signal);
    const text = await readBoundedText(response, limit, size, signal);
    const after = await metadata(token, target, signal);
    verify(after);
    if (after.version !== before.version || after.headRevisionId !== before.headRevisionId ||
        after.size !== before.size) throw fail(409, 'changed');
    return {text, current: after};
  }

  function verifyProfileAccess(file, assignment) {
    if (assignment.worker && file.capabilities?.canEdit !== false) throw fail(403, 'profile-permission');
  }

  async function checkProfileAccess(token, assignment, signal) {
    try {
      verifyProfileAccess(await metadata(token, assignment.profile, signal), assignment);
    } catch (error) {
      // A missing profile and a permission-denied profile must not distinguish membership.
      if (error.status === 404) throw fail(403, 'denied');
      throw error;
    }
  }

  async function profile(token, assignment, signal) {
    const target = assignment.profile;
    try {
      const {text} = await readFile(token, target, profileBytes, signal, file => {
        verifyProfileAccess(file, assignment);
      });
      return {fileId: target.fileId, revision: digest(text), text};
    } catch (error) {
      if (error.status === 404) throw fail(403, 'denied');
      throw error;
    }
  }

  async function stream(token, assignment, target, signal, write = false) {
    const binding = streamBinding(assignment.organization, assignment.workspace, target.account, target);
    const {text, current} = await readFile(token, target, historyBytes, signal, file => {
      if (file.appProperties?.beamOrganizationStream !== digest(binding) ||
          (write && file.capabilities?.canEdit !== !protectedHistory)) throw fail(403, 'denied');
    });
    try {
      return {binding, target, current, events: readOrganizationHistory(text, binding, assignment.profile.fileId)};
    } catch {
      throw fail(422, 'malformed');
    }
  }

  async function append(token, assignment, event, signal, authorize) {
    const target = assignment.worker;
    await checkProfileAccess(token, assignment, signal);
    let before;
    try {
      before = await stream(token, assignment, target, signal, true);
    } catch (error) {
      if (error.status !== 404) throw error;
      if (protectedHistory || !createReserved || target.reserved !== true) throw fail(423, 'stream-unverified');
      const binding = streamBinding(assignment.organization, assignment.workspace, target.account, target);
      if (event.previousRevision) throw fail(409, 'missing-previous');
      const text = JSON.stringify(historyStream(binding, [event]));
      await authorize?.();
      signal?.throwIfAborted();
      try { await createReserved({token, target, streamTag: digest(binding), text, signal}); }
      catch (conflict) {
        if (conflict.status !== 409) throw conflict;
      }
      before = await stream(token, assignment, target, signal, true);
    }
    const existing = before.events.find(row => row.id === event.id);
    if (existing) {
      if (!sameOrganizationEvent(existing, event)) throw fail(409, 'event-conflict');
      return {id: event.id, fileId: target.fileId};
    }
    // Worker Drive credentials may only read protected history. Even a
    // supplied legacy replace adapter must not write as the worker.
    if (protectedHistory || !conditionalReplace) throw fail(423, 'write-held');
    if (event.previousRevision && !before.events.some(row => row.id === event.previousRevision)) {
      throw fail(409, 'missing-previous');
    }
    if (before.events.length >= maxHistoryRows) throw fail(423, 'stream-full');
    const text = JSON.stringify(historyStream(before.binding, [...before.events, event]));
    if (Buffer.byteLength(text) > historyBytes) throw fail(423, 'stream-full');
    try { readOrganizationHistory(text, before.binding, assignment.profile.fileId); }
    catch { throw fail(409, 'event-conflict'); }
    // The organization transport must CAS the exact revision, resource and capabilities at commit.
    // A plain Drive files.update call is deliberately unavailable here.
    await authorize?.();
    signal?.throwIfAborted();
    await conditionalReplace({token, target, current: before.current, text, signal});
    const after = await stream(token, assignment, target, signal, true);
    const observed = new Map(after.events.map(row => [row.id, row]));
    if (![...before.events, event].every(row => observed.has(row.id) && sameOrganizationEvent(row, observed.get(row.id)))) {
      throw fail(409, 'event-conflict');
    }
    return {id: event.id, fileId: target.fileId};
  }

  return {account, checkProfileAccess, profile, stream, append};
}
