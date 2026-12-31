import {createHash} from 'node:crypto';
import {isDriveId} from '../src/platform/organization-history.js';
import {organizationDriveError as fail, readBoundedText} from './organization-drive-provider.mjs';

const api = 'https://www.googleapis.com';
const drive = api + '/drive/v3/';
const upload = api + '/upload/drive/v3/files';
const folderMime = 'application/vnd.google-apps.folder';
const binaryMime = 'application/octet-stream';
const fields = 'id,driveId,parents,owners(permissionId),mimeType,trashed,size,version,appProperties,capabilities(canEdit,canAddChildren)';
export const archiveDriveDigest = bytes => createHash('sha256').update(bytes).digest('hex');

function matchesStorage(file, target) {
  return target.driveId ? file.driveId === target.driveId :
    file.driveId === undefined && file.owners?.length === 1 && file.owners[0].permissionId === target.ownerId;
}

function sessionUrl(value) {
  const url = URL.parse(value ?? '');
  if (!url || url.origin + url.pathname !== upload || url.username || url.password || url.hash ||
      url.searchParams.get('uploadType') !== 'resumable' || !url.searchParams.get('upload_id')) {
    throw fail(503, 'archive-upload-session');
  }
  return url.href;
}

async function readMedia(response, size, signal) {
  const length = response.headers.get('content-length');
  if (!response.body || (length !== null && length !== String(size))) throw fail(409, 'archive-drive-bytes');
  const data = Buffer.alloc(size), reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (offset + value.byteLength > size) throw fail(409, 'archive-drive-bytes');
      data.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) throw fail(409, 'archive-drive-bytes');
    return data;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createArchiveDriveTransport({request = globalThis.fetch, getWriterToken, writer}) {
  async function send(url, token, signal, {method = 'GET', headers, body, timeout = 12_000} = {}) {
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    lifetime.throwIfAborted();
    const response = await request(url, {
      method, body, redirect: 'error', cache: 'no-store', signal: lifetime,
      headers: {...headers, Authorization: 'Bearer ' + token},
    });
    signal.throwIfAborted();
    if (!response.ok) {
      const status = response.status;
      const quota = status === 403 ? await readBoundedText(response, 16 * 1024, undefined, lifetime)
        .then(text => JSON.parse(text).error?.errors?.some(error =>
          ['storageQuotaExceeded', 'teamDriveFileLimitExceeded', 'activeItemCreationLimitExceeded'].includes(error.reason)))
        .catch(() => false) : false;
      await response.body?.cancel().catch(() => {});
      if (quota || status === 507) throw fail(507, 'archive-storage-full');
      if ([401, 403, 404, 409].includes(status)) throw fail(status, 'archive-drive-access');
      throw fail(503, 'archive-drive-unavailable');
    }
    return {response, lifetime};
  }

  async function json(url, token, signal) {
    const {response, lifetime} = await send(url, token, signal);
    return JSON.parse(await readBoundedText(response, 32 * 1024, undefined, lifetime));
  }

  const resource = (id, params) => drive + 'files/' + id + '?' +
    new URLSearchParams({supportsAllDrives: 'true', ...params});
  const metadata = (id, token, signal) => json(resource(id, {fields}), token, signal);

  async function writerToken(signal) {
    const token = await getWriterToken({signal});
    if (typeof token !== 'string' || !token) throw fail(423, 'archive-writer-held');
    const about = await json(drive + 'about?fields=user(permissionId)', token, signal);
    if (about?.user?.permissionId !== writer) throw fail(423, 'archive-writer-held');
    return token;
  }

  async function folder(target, token, signal, access) {
    const row = await metadata(target.folderId, token, signal);
    if (row.id !== target.folderId || !matchesStorage(row, target) || row.mimeType !== folderMime ||
        row.trashed !== false || (access === 'write' && row.capabilities?.canAddChildren !== true) ||
        (access === 'worker' && (row.capabilities?.canEdit !== false || row.capabilities?.canAddChildren !== false))) {
      throw fail(403, 'archive-drive-parent');
    }
  }

  async function reserve(token, signal) {
    const reply = await json(drive + 'files/generateIds?count=1&space=drive&type=files', token, signal);
    if (reply.ids?.length !== 1 || !isDriveId(reply.ids[0])) throw fail(503, 'archive-drive-id');
    return reply.ids[0];
  }

  async function read(row, token, signal) {
    const {fileId, target, size, digest, tag} = row;
    const verify = file => {
      if (file.id !== fileId || !matchesStorage(file, target) || file.trashed !== false ||
          file.mimeType !== binaryMime || file.size !== String(size) || !/^\d+$/.test(file.version ?? '') ||
          file.parents?.length !== 1 || file.parents[0] !== target.folderId ||
          file.appProperties?.beamArchiveObject !== tag) throw fail(409, 'archive-drive-object');
      return file.version;
    };
    const before = verify(await metadata(fileId, token, signal));
    const {response, lifetime} = await send(resource(fileId, {alt: 'media'}), token, signal, {timeout: 25_000});
    const bytes = await readMedia(response, size, lifetime);
    const after = verify(await metadata(fileId, token, signal));
    if (before !== after || archiveDriveDigest(bytes) !== digest) throw fail(409, 'archive-drive-bytes');
    return bytes;
  }

  async function create(row, token, {signal, authorize}) {
    const content = JSON.stringify({
      id: row.fileId, name: 'Beam ' + row.fileId + '.beam', mimeType: binaryMime,
      parents: [row.target.folderId], appProperties: {beamArchiveObject: row.tag},
    });
    await authorize();
    const {response} = await send(upload + '?uploadType=resumable&supportsAllDrives=true', token, signal, {
      method: 'POST', body: content, headers: {'Content-Type': 'application/json; charset=utf-8',
        'X-Upload-Content-Type': binaryMime, 'X-Upload-Content-Length': String(row.size)},
    });
    const url = sessionUrl(response.headers.get('location'));
    await response.body?.cancel();
    await folder(row.target, token, signal, 'write');
    await authorize();
    const sent = await send(url, token, signal, {
      method: 'PUT', body: row.body, timeout: 25_000,
      headers: {'Content-Type': binaryMime, 'Content-Length': String(row.size)},
    });
    await sent.response.body?.cancel();
  }

  return {writerToken, folder, reserve, read, create};
}
