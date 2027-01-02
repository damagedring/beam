import {protectedArchives} from '../src/inspection-archive/frame.js';
import {archiveRecipientFingerprint} from '../src/inspection-archive/audience.js';
import {checkedMasterScope, digestPattern, modes, shape, workflows} from '../src/master-archive/master-frame.js';
import {archiveStorageError} from './archive-publication-journal.mjs';
import {createArchiveCollectionService} from './archive-collection.mjs';
import {createArchiveDriveTransport} from './archive-drive-transport.mjs';
import {createArchiveDriveStore} from './archive-drive-store.mjs';
import {readBoundedText} from './organization-drive-provider.mjs';

const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const invalid = () => { throw Error('Invalid organization Drive archive configuration'); };

export function organizationArchivePolicy(value, assignments) {
  if (!shape(value, 'consent,keyId,manager,masterFolderId,mode,profileRevision,publication,recipients,scope,verificationKey,workers,writer') ||
      ![value.manager, value.writer, value.masterFolderId, value.keyId].every(id) || assignments.has(value.writer) ||
      typeof value.publication !== 'boolean' || !Number.isSafeInteger(value.consent) || value.consent < 1 ||
      typeof value.profileRevision !== 'string' || !digestPattern.test(value.profileRevision) || !modes.has(value.mode) ||
      !shape(value.verificationKey, 'crv,kty,x') || value.verificationKey.kty !== 'OKP' ||
      value.verificationKey.crv !== 'Ed25519' || !/^[A-Za-z0-9_-]{43}$/.test(value.verificationKey.x) ||
      !Array.isArray(value.workers) || value.workers.length < 1 || value.workers.length > 100) invalid();
  checkedMasterScope(value.scope);
  const {scope, mode, recipients, writer, manager, keyId, masterFolderId, consent, profileRevision} = value;
  const approvedManager = assignments.get(manager);
  if (!approvedManager?.streams || approvedManager.worker) invalid();
  const profile = approvedManager.profile;
  const storage = profile.driveId ? {driveId: profile.driveId} : {ownerId: profile.ownerId};
  const master = {...storage, folderId: masterFolderId};
  const reservedFolders = new Set([profile.folderId, ...[...assignments.values()].map(entry => entry.worker?.folderId)]);
  if (reservedFolders.has(masterFolderId)) invalid();
  const grants = new Map(), targets = new Map(), inboxes = [];
  const folders = new Set([masterFolderId, profile.folderId]);
  for (const row of value.workers) {
    if (!shape(row, 'account,workflows') || !id(row.account) || grants.has(row.account) ||
        !Array.isArray(row.workflows) || !row.workflows.length || new Set(row.workflows).size !== row.workflows.length ||
        !row.workflows.every(workflow => workflows.includes(workflow))) invalid();
    const target = approvedManager.streams.find(stream => stream.account === row.account);
    const sharingFolder = target && [...assignments.values()].some(entry =>
      entry.worker && entry.worker.account !== row.account && entry.worker.folderId === target.folderId);
    if (!target || sharingFolder || folders.has(target.folderId)) invalid();
    const placement = {...storage, folderId: target.folderId};
    grants.set(row.account, {actor: row.account, inbox: row.account, scope, mode, consent, recipients,
      assignPlain: mode === 'plain', profile: {fileId: profile.fileId, revision: profileRevision},
      projection: 'beam-inspection-v1', destination: {...placement, writer}, workflows: row.workflows});
    targets.set(row.account, placement);
    folders.add(target.folderId);
    inboxes.push(row.account);
  }
  grants.set(manager, {actor: manager, scope, mode, keyId, inboxes: inboxes.sort()});
  return {writer, scope, keyId, mode, recipients, publication: value.publication, verificationKey: value.verificationKey,
    grantFor: ({account}) => grants.get(account), targetFor: inbox => inbox ? targets.get(inbox) : master};
}

async function verifyRecipients(policy) {
  const {mode, scope, recipients} = policy;
  if (mode === 'plain') {
    if (recipients !== null) invalid();
    return;
  }
  if (!shape(recipients, 'fingerprints,generation,reader,recovery') ||
      !shape(recipients.fingerprints, 'reader,recovery') || recipients.reader === recipients.recovery) invalid();
  for (const role of ['reader', 'recovery']) {
    if (await archiveRecipientFingerprint(recipients[role], {scope, generation: recipients.generation, role}) !==
        recipients.fingerprints[role]) invalid();
  }
}

export function heldOrganizationArchive(policy) {
  if(!protectedArchives&&policy.mode!=='plain'){
    const service=async()=>{throw archiveStorageError(423,'archive-locked');};
    service.heldFor=account=>Boolean(policy.grantFor({account}));
    return {service,close(){}};
  }
  return null;
}

export async function connectOrganizationArchive({policy, filename, request, getWriterToken, storeOptions}) {
  const held=heldOrganizationArchive(policy);
  if(held)return held;
  await verifyRecipients(policy);
  const approved = await crypto.subtle.importKey('jwk', policy.verificationKey, 'Ed25519', false, ['verify']);
  const trustedKey = ({scope, keyId}) => scope === policy.scope && keyId === policy.keyId ? approved : null;
  const transport = createArchiveDriveTransport({request, getWriterToken, writer: policy.writer});
  const store = createArchiveDriveStore({...storeOptions, filename, transport, targetFor: policy.targetFor});
  const requirePublication = method => (...args) => {
    if (!policy.publication) throw archiveStorageError(423, 'archive-publication-held');
    return store[method](...args);
  };
  const service = createArchiveCollectionService({grantFor: policy.grantFor, trustedKey, publication: policy.publication, store: {
    ...store, lease: requirePublication('lease'), stage: requirePublication('stage'), switchHead: requirePublication('switchHead'),
  }});
  return {service, close: store.close};
}

export function archiveWriterRefresh({request = globalThis.fetch, clientId, clientSecret, refreshToken}) {
  let cached;
  return async ({signal}) => {
    signal.throwIfAborted();
    if (cached?.until > Date.now()) return cached.token;
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
    const response = await request('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: lifetime,
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({client_id: clientId, client_secret: clientSecret,
        refresh_token: refreshToken, grant_type: 'refresh_token'}),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw archiveStorageError(response.status >= 500 ? 503 : 423, 'archive-writer-held');
    }
    const {access_token: token, expires_in: expires} = JSON.parse(await readBoundedText(response, 32 * 1024, undefined, lifetime));
    if (typeof token !== 'string' || !token || !Number.isFinite(expires) || expires <= 0) invalid();
    cached = {token, until: Date.now() + Math.max(0, Math.min(expires, 3600) - 60) * 1000};
    return token;
  };
}
