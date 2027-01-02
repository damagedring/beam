import {archiveCanonicalBytes} from '../src/inspection-archive/canonical-json.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {validatePortableInventory} from '../src/inspection-archive/inventory.js';
import {validatePortableOutbound} from '../src/inspection-archive/outbound.js';
import {validatePortableReturns} from '../src/inspection-archive/returns.js';
import {validatePortableBlind} from '../src/inspection-archive/blind-returns.js';
import {validatePortableIntake} from '../src/features/returns/intake-portable.js';
import {readMasterFrame} from '../src/master-archive/master-frame.js';
import {boundArchiveCheckpoint, inspectPublishedArchive} from '../src/master-archive/publication.js';
import {archiveDriveObject, createArchiveDriveJournal} from './archive-drive-journal.mjs';
import {archiveDriveDigest} from './archive-drive-transport.mjs';
import {archiveStorageError} from './archive-publication-journal.mjs';

const masterInbox = '';
const fail = (status, reason) => { throw archiveStorageError(status, reason); };
const exact = (a, b) => Buffer.from(archiveCanonicalBytes(a)).equals(Buffer.from(archiveCanonicalBytes(b)));
const projections = {
  inventory: validatePortableInventory, outbound: validatePortableOutbound, returns: validatePortableReturns,
  'blind-returns': validatePortableBlind, 'b2c-intake': validatePortableIntake,
};

async function verifyPlain(body, workflow, revision, signal) {
  try {
    const codec = createInspectionFileCodec({validateProjection: projections[workflow]});
    const {record} = await codec.open(new Blob([body]), {mode: 'plain', signal, authorize: () => !signal.aborted});
    if (record.workflow === workflow && record.revisionId === revision) return;
  } catch {
    signal.throwIfAborted();
  }
  fail(422, 'archive-projection');
}

export function createArchiveDriveStore({filename, transport, targetFor, ...options}) {
  const journal = createArchiveDriveJournal(filename, options);
  const target = inbox => targetFor(inbox || null);
  async function checkAccess(inbox, {accessToken, signal, binding}) {
    try {
      await transport.folder(target(inbox), accessToken, signal, binding.inbox ? 'worker' : 'read');
    } catch (error) {
      if (inbox && !binding.inbox && [403, 404].includes(error.status)) fail(423, 'archive-inbox-held');
      if (error.status === 404) fail(403, 'archive-drive-parent');
      throw error;
    }
  }

  async function writer({signal}) {
    try {
      return await transport.writerToken(signal);
    } catch (error) {
      if ([401, 403, 404].includes(error.status)) fail(423, 'archive-writer-held');
      throw error;
    }
  }

  async function authorized(inbox, authority) {
    await checkAccess(inbox, authority);
    await authority.authorize();
    authority.signal.throwIfAborted();
  }

  async function read(row, token, {signal}) {
    if (!exact(row.target, target(row.inbox))) fail(409, 'archive-destination-changed');
    try {
      return await transport.read(row, token, signal);
    } catch (error) {
      if (error.status === 404 && row.body !== null) return null;
      if (error.status === 404) fail(409, 'archive-drive-missing');
      if (error.status === 401) fail(423, 'archive-writer-held');
      if (error.status === 403) fail(423, 'archive-drive-object-held');
      throw error;
    }
  }

  async function confirm(row, token, authority, upload, writerGeneration) {
    const {inbox, scope} = row;
    const authorize = async () => {
      await authorized(inbox, authority);
      if (!inbox) journal.requireWriter(scope, authority.generation, writerGeneration);
    };
    let found = await read(row, token, authority);
    if (!found && upload) {
      await transport.folder(row.target, token, authority.signal, 'write');
      try {
        await transport.create(row, token, {...authority, authorize});
      } catch (error) {
        authority.signal.throwIfAborted();
        if (error.status === 401) fail(423, 'archive-writer-held');
        // A conflict or failed response can follow a completed create.
        if (error.status && ![409, 503].includes(error.status)) throw error;
        found = await read(row, token, authority);
        if (!found) throw error;
      }
      found ??= await read(row, token, authority);
      if (!found) fail(503, 'archive-drive-unconfirmed');
    }
    if (!found) return null;
    await authorize();
    return journal.acknowledge(row);
  }

  async function store(record, body, authority, writerGeneration) {
    const token = await writer(authority);
    const identity = archiveDriveObject({...record, target: target(record.inbox), size: body.length});
    const {scope, inbox, id} = identity;
    let row = journal.object(scope, inbox, id);
    if (!row) {
      await transport.folder(identity.target, token, authority.signal, 'write');
      await authorized(inbox, authority);
      const fileId = await transport.reserve(token, authority.signal);
      await authorized(inbox, authority);
      if (!inbox) journal.requireWriter(scope, authority.generation, writerGeneration);
      row = journal.reserve(identity, fileId, body);
    }
    if (row.tag !== identity.tag) fail(409, 'archive-delivery-conflict');
    return confirm(row, token, authority, row.body !== null, writerGeneration);
  }

  async function media(scope, inbox, id, authority) {
    const row = journal.object(scope, inbox, id);
    if (!row || row.body !== null) return null;
    const bytes = await read(row, await writer(authority), authority);
    await authorized(inbox, authority);
    return bytes;
  }

  return {
    checkAccess, list: journal.list, head: journal.head, checkpoint: journal.checkpoint, lease: journal.lease, close: journal.close,
    async receipt(scope, inbox, id, authority) {
      const row = journal.object(scope, inbox, id);
      if (!row) return null;
      if (!exact(row.binding, authority.binding)) fail(409, 'archive-binding-changed');
      return confirm(row, await writer(authority), authority, false);
    },
    async submit({binding, id, workflow, revision, digest, body}, _exact, authority) {
      if (archiveDriveDigest(body) !== digest) fail(422, 'archive-digest');
      if (binding.mode === 'plain') await verifyPlain(body, workflow, revision, authority.signal);
      return store({scope: binding.scope, inbox: binding.inbox, id, workflow, revision, digest, binding}, body, authority);
    },
    childBinding: (scope, inbox, id) => journal.object(scope, inbox, id)?.binding,
    child: media,
    staged: (scope, id, authority) => media(scope, masterInbox, id, authority),
    master: (scope, id, authority) => journal.checkpoint(scope, id) ? media(scope, masterInbox, id, authority) : null,
    async stage(scope, id, body, authority) {
      const writerGeneration = journal.requireWriter(scope, authority.generation);
      const frame = await readMasterFrame(new Blob([body])).catch(() => null);
      if (frame?.mode !== authority.binding.mode) fail(422, 'archive-candidate-format');
      return store({scope, inbox: masterInbox, id, digest: archiveDriveDigest(body)}, body, authority, writerGeneration);
    },
    async switchHead(scope, session, generation, checkpoint, commitment, authority) {
      journal.requireWriter(scope, session, generation);
      const {record} = checkpoint;
      const {id, master, mode, cutoff} = record;
      const row = journal.object(scope, masterInbox, id);
      if (row?.digest !== master || row.body !== null) fail(422, 'archive-candidate-digest');
      const bytes = await media(scope, masterInbox, id, authority);
      if (!bytes) fail(422, 'archive-candidate-digest');
      // The encrypted mode keeps its reader key on the manager client; the
      // server verifies the signed record, exact encrypted bytes and cutoff.
      if (mode === 'plain') {
        try {
          const entries = await boundArchiveCheckpoint({file: new Blob([bytes]), record, receiptRows: [],
            inspect: file => inspectPublishedArchive({file,scope,signal:authority.signal,authorize:()=>!authority.signal.aborted}),
          });
          for (const hash of journal.receiptDigests(scope, cutoff)) {
            if (!entries.has(hash)) fail(422, 'archive-publication-omitted-receipt');
          }
        } catch (error) {
          authority.signal.throwIfAborted();
          if (error.status) throw error;
          fail(422, 'archive-candidate-format');
        }
      }
      await authorized(masterInbox, authority);
      return journal.switchHead(scope, session, generation, checkpoint, commitment);
    },
  };
}
