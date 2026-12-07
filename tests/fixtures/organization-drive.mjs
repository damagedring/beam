import { randomUUID } from 'node:crypto';
import { digest, organizationDriveError } from '../../server/organization-drive-provider.mjs';
import { historyStream, streamBinding } from '../../src/platform/organization-history.js';

export const origin = 'https://beam.example.test';
export const organization = 'synthetic-team';
export const workspace = 'warehouse';
export const profile = {driveId: 'shared-drive', folderId: 'profile-folder', fileId: 'profile'};
export const workerA = {...profile, fileId: 'stream-a', folderId: 'worker-folder-a', account: 'worker-a', label: 'Worker A'};
export const workerB = {...profile, fileId: 'stream-b', folderId: 'worker-folder-b', account: 'worker-b', label: 'Worker B'};
export const sibling = {...profile, fileId: 'other-brand', folderId: 'other-folder', account: 'worker-other', label: 'Other Brand'};
export const denied = {...profile, fileId: 'denied-stream', folderId: 'denied-folder', account: 'worker-denied', label: 'Denied Worker'};
export const binding = worker => streamBinding(organization, workspace, worker.account, worker);
export const config = {
  origin, organization, clientId: '12345-test.apps.googleusercontent.com',
  clientSecret: 'synthetic', stateSecret: 'a'.repeat(43),
};
export function event(work, revision, extras = {}) {
  return {
    version: 1, id: randomUUID(), workflow: 'return', runId: 'run-' + work, work, carton: null, method: null,
    previousRevision: null, profile: {fileId: profile.fileId, revision}, reference: 'b'.repeat(64),
    at: '2026-11-03T11:15:03.000Z', outcome: 'matched', scanCount: 1, ...extras,
  };
}

export function syntheticProvider(initialProfile, managerStreams = [workerA, workerB], {ownerId} = {}) {
  const files = new Map(), calls = [], permissions = new Map();
  const targetFor = ({driveId, ...target}) => ownerId ? {...target, ownerId} : {...target, driveId};
  let writesHeld = true;
  function seed(target, text, info = {}) {
    const version = (files.get(target.fileId)?.version ?? 0) + 1;
    files.set(target.fileId, {target: targetFor(target), text, version, info});
  }
  seed(profile, initialProfile);
  for (const worker of [workerA, workerB, sibling, denied]) {
    seed(worker, JSON.stringify(historyStream(binding(targetFor(worker)))));
  }
  const assignments = new Map([
    [workerA.account, {worker: workerA}], [workerB.account, {worker: workerB}],
    ['manager', {streams: managerStreams}],
  ]);
  permissions.set('manager', new Set([profile.fileId, workerA.fileId, workerB.fileId]));
  permissions.set(workerA.account, new Set([profile.fileId, workerA.fileId]));
  permissions.set(workerB.account, new Set([profile.fileId, workerB.fileId]));
  function request(address, options) {
    const url = new URL(address);
    if (url.origin === 'https://oauth2.googleapis.com') {
      calls.push({type: 'exchange'});
      return Response.json({access_token: 'synthetic-' + options.body.get('code'), token_type: 'Bearer',
        scope: 'https://www.googleapis.com/auth/drive.file', expires_in: 3600});
    }
    if (url.origin !== 'https://www.googleapis.com') throw Error('Unexpected provider origin');
    const actor = (options.headers.Authorization || '').replace(/^Bearer synthetic-/, '');
    if (url.pathname === '/drive/v3/about') return Response.json({user: {permissionId: actor}});
    const id = url.pathname.split('/').at(-1), file = files.get(id);
    const media = url.searchParams.get('alt') === 'media';
    calls.push({type: media ? 'media' : 'meta', actor, id});
    if (url.searchParams.get('supportsAllDrives') !== 'true') throw Error('Shared Drive flag missing');
    if (!file || !permissions.get(actor)?.has(id)) return Response.json({}, {status: 404});
    if (media) return new Response(file.text);
    return Response.json({
      id, ...(ownerId ? {owners: [{permissionId: file.target.ownerId}]} : {driveId: file.target.driveId}),
      parents: [file.target.folderId], trashed: false,
      mimeType: 'application/json', size: String(Buffer.byteLength(file.text)), version: String(file.version),
      headRevisionId: 'revision-' + file.version, capabilities: {canEdit: actor === file.target.account || actor === 'manager' && id === profile.fileId},
      appProperties: {beamOrganizationStream: digest(binding(file.target))}, ...file.info,
    });
  }
  async function conditionalReplace({token, target, current, text}) {
    const file = files.get(target.fileId);
    if (writesHeld) throw organizationDriveError(423, 'write-held');
    if (token !== 'synthetic-' + target.account) throw organizationDriveError(403, 'denied');
    if (current.version !== String(file.version)) throw organizationDriveError(409, 'changed');
    seed(target, text);
    calls.push({type: 'replace', actor: target.account, id: target.fileId});
  }
  function resolveAssignment(locator, account) {
    const assignment = assignments.get(account);
    if (!assignment || locator !== organization) return null;
    return {organization, workspace, name: 'Synthetic Warehouse', profile: targetFor(assignment.profile ?? profile),
      ...(assignment.worker && {worker: targetFor(assignment.worker)}),
      ...(assignment.streams && {streams: assignment.streams.map(targetFor)}),
    };
  }
  return {files, calls, permissions, assignments, seed, request, conditionalReplace, resolveAssignment,
    allowWrites() {writesHeld = false;},
    rows(worker) {return JSON.parse(files.get(worker.fileId).text).events;},
  };
}
