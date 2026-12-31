import assert from 'node:assert/strict';
import {digest} from '../../server/organization-drive-provider.mjs';
import {organization, profile, syntheticProvider, workerA, workerB, workspace} from './organization-drive.mjs';

export const writerAccount = 'synthetic-inbox-service';
export const masterFolder = 'synthetic-master-folder';
const actorOf = options => options.headers.Authorization.replace('Bearer synthetic-', '');
const binary = 'application/octet-stream';
const workers = [workerA, workerB];

export function syntheticArchiveDrive(profileText, {ownerId} = {}) {
  const summary = syntheticProvider(profileText, workers, {ownerId});
  const storage = ownerId ? {owners: [{permissionId: ownerId}]} : {driveId: profile.driveId};
  const folders = new Map(workers.map(worker => [worker.folderId, new Set([worker.account, 'manager', writerAccount])]));
  folders.set(masterFolder, new Set(['manager', writerAccount]));
  const files = new Map(), attempts = [], downloads = [], sessions = new Map(), reserved = new Set();
  const faults = {loseUpload: false, quota: false, editWorker: false, beforePut: null, hideReadback: false};

  async function request(address, options) {
    const url = new URL(address);
    if (url.origin !== 'https://www.googleapis.com') return summary.request(address, options);
    const id = url.pathname.split('/').at(-1);
    const actor = actorOf(options);
    const sharedDrive = () => assert.equal(url.searchParams.get('supportsAllDrives'), 'true');
    if (id === 'generateIds') {
      assert.equal(actor, writerAccount);
      assert.equal(url.searchParams.get('count'), '1');
      assert.equal(url.searchParams.get('space'), 'drive');
      const fileId = 'archive-object-' + (reserved.size + 1);
      reserved.add(fileId);
      return Response.json({ids: [fileId]});
    }
    if (url.pathname === '/upload/drive/v3/files') {
      assert.equal(actor, writerAccount);
      assert.equal(url.searchParams.get('uploadType'), 'resumable');
      if (options.method === 'POST') {
        sharedDrive();
        const value = JSON.parse(options.body);
        assert.equal(value.parents.length, 1);
        assert.equal(folders.get(value.parents[0])?.has(actor), true);
        assert.equal(value.mimeType, binary);
        assert.equal(reserved.has(value.id), true);
        assert.match(value.appProperties.beamArchiveObject, /^[a-f0-9]{64}$/);
        if (files.has(value.id)) return new Response(null,{status:409});
        const session = 'synthetic-session-' + (sessions.size + 1);
        sessions.set(session, {value, size: Number(options.headers['X-Upload-Content-Length'])});
        return new Response(null, {headers: {Location: url.origin + url.pathname + '?uploadType=resumable&upload_id=' + session}});
      }
      assert.equal(options.method, 'PUT');
      const {value, size} = sessions.get(url.searchParams.get('upload_id'));
      const bytes = Buffer.from(options.body);
      assert.equal(bytes.length, size);
      attempts.push({id: value.id, parent: value.parents[0], bytes});
      await faults.beforePut?.();
      if (faults.quota) return Response.json({error: {errors: [{reason: 'storageQuotaExceeded'}]}},{status:403});
      if (files.has(value.id)) return new Response(null,{status:409});
      files.set(value.id, {metadata: {...value, ...storage, size: String(size), trashed: false, version: '1'}, bytes});
      if (faults.loseUpload) {
        faults.loseUpload = false;
        throw Error('Synthetic Drive upload acknowledgment lost');
      }
      return Response.json({id: value.id});
    }
    if (folders.has(id)) {
      sharedDrive();
      if (!folders.get(id).has(actor)) return new Response(null, {status:404});
      const edit = actor === writerAccount || faults.editWorker && actor !== 'manager';
      return Response.json({id, ...storage, mimeType: 'application/vnd.google-apps.folder', trashed: false,
        capabilities: {canEdit: edit, canAddChildren: edit}});
    }
    if (id.startsWith('archive-object-')) {
      sharedDrive();
      assert.equal(actor, writerAccount);
      const file = files.get(id);
      if (!file || faults.hideReadback) return new Response(null,{status:404});
      if (url.searchParams.get('alt') === 'media') {
        downloads.push(id);
        return new Response(file.bytes, {headers:{'Content-Length':String(file.bytes.length)}});
      }
      return Response.json(file.metadata);
    }
    return summary.request(address, options);
  }

  return {request, summary, faults, folders, files, attempts, downloads,
    writerToken: async()=> 'synthetic-' + writerAccount};
}

export function archiveHostRoster(profileText, {scope, mode, keyId, verificationKey, recipients = null, publication = true, ownerId}) {
  const {driveId, ...path} = profile;
  return {organization, workspace, name: 'Synthetic Warehouse', profile: ownerId ? {...path, ownerId} : profile,
    members: [
      ...workers.map(({account, folderId, fileId, label}) => ({account, worker: {folderId, fileId, label}})),
      {account:'manager',manages:workers.map(worker=>worker.account)},
    ],
    archive: {scope, mode, keyId, verificationKey, publication, recipients, writer:writerAccount, manager:'manager',
      masterFolderId:masterFolder, consent:1, profileRevision:digest(profileText),
      workers:workers.map(({account})=>({account,workflows:['inventory','outbound','returns','blind-returns','b2c-intake']})),
    },
  };
}

export async function forwardArchiveHost(server, request) {
  const url = new URL(request.url);
  const body = request.body ? await request.arrayBuffer() : undefined;
  return fetch('http://127.0.0.1:' + server.address().port + url.pathname + url.search, {
    method: request.method, headers: request.headers, body, redirect: 'manual', signal: request.signal,
  });
}
