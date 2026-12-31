import {archiveCanonicalBytes} from '../src/inspection-archive/canonical-json.js';
import {maxMasterMembers} from '../src/master-archive/master-frame.js';
import {archiveDriveDigest} from './archive-drive-transport.mjs';
import {archivePublicationJournal, archiveStorageError, openArchiveJournal} from './archive-publication-journal.mjs';

const fail = (status, reason) => { throw archiveStorageError(status, reason); };
const masterInbox = '';
const parse = row => row ? {...JSON.parse(row.identity), fileId: row.file_id, body: row.body, receipt: row.receipt && JSON.parse(row.receipt)} : null;

export function createArchiveDriveJournal(filename, {now = Date.now, leaseMs = 60_000, capacity = 192 * 1024 * 1024} = {}) {
  const db = openArchiveJournal(filename);
  db.exec(`
    CREATE TABLE IF NOT EXISTS drive_object (
      scope TEXT NOT NULL, inbox TEXT NOT NULL, id TEXT NOT NULL, identity TEXT NOT NULL,
      file_id TEXT NOT NULL UNIQUE, body BLOB, sequence INTEGER, receipt TEXT,
      PRIMARY KEY(scope,inbox,id), UNIQUE(scope,inbox,sequence)
    ) STRICT;
  `);
  const {select, rows, run, transaction} = db;
  const maxSequence = (scope, inbox) => select(
    'SELECT coalesce(max(sequence),0) AS seq FROM drive_object WHERE scope=? AND inbox=?', scope, inbox).seq;
  const object = (scope, inbox, id) => parse(select(
    'SELECT identity,file_id,body,receipt FROM drive_object WHERE scope=? AND inbox=? AND id=?', scope, inbox, id));
  const publication = archivePublicationJournal(db, {now, leaseMs,
    verifiedDigest(scope,id) {
      const row = object(scope, masterInbox, id);
      return row?.body === null ? row.digest : null;
    },
    checkCutoff(record, previous) {
      const before = new Map(previous?.cutoff ?? []);
      for (const [inbox, sequence] of record.cutoff) {
        if (sequence < (before.get(inbox) ?? 0) || sequence > maxMasterMembers + 1 ||
            sequence > maxSequence(record.scope, inbox)) {
          fail(409, 'archive-publication-cutoff');
        }
        before.delete(inbox);
      }
      if (before.size) fail(409, 'archive-publication-cutoff');
    },
  });

  function reserve(identity, fileId, body) {
    const {scope, inbox, id, tag} = identity;
    return transaction(() => {
      const prior = object(scope, inbox, id);
      if (prior) {
        if (prior.tag !== tag) fail(409, 'archive-delivery-conflict');
        return prior;
      }
      const {used} = select('SELECT coalesce(sum(length(body)),0) AS used FROM drive_object');
      if (used + body.length > capacity) fail(507, 'archive-storage-full');
      run('INSERT INTO drive_object(scope,inbox,id,identity,file_id,body) VALUES(?,?,?,?,?,?)',
        scope, inbox, id, JSON.stringify(identity), fileId, body);
      return {...identity, fileId, body, receipt: null};
    });
  }

  function acknowledge(row) {
    const {scope, inbox, id} = row;
    return transaction(() => {
      const current = object(scope, inbox, id);
      if (!current || current.fileId !== row.fileId || current.tag !== row.tag) fail(409, 'archive-delivery-conflict');
      if (inbox === masterInbox) {
        run('UPDATE drive_object SET body=NULL WHERE scope=? AND inbox=? AND id=?', scope, inbox, id);
        return {id, digest: row.digest};
      }
      if (current.receipt) return current.receipt;
      const sequence = maxSequence(scope, inbox) + 1;
      const receipt = {id, binding: row.binding, workflow: row.workflow, revision: row.revision,
        digest: row.digest, size: row.size, sequence, receivedAt: new Date(now()).toISOString()};
      run('UPDATE drive_object SET body=NULL,sequence=?,receipt=? WHERE scope=? AND inbox=? AND id=?',
        sequence, JSON.stringify(receipt), scope, inbox, id);
      return receipt;
    });
  }

  function list(scope, inbox, cursor, limit) {
    const latest = maxSequence(scope, inbox);
    if (cursor > latest) fail(409, 'archive-cursor');
    const page = rows(`SELECT receipt FROM drive_object WHERE scope=? AND inbox=? AND sequence>?
      AND sequence<=? ORDER BY sequence LIMIT ?`, scope, inbox, cursor, latest, limit).map(row => JSON.parse(row.receipt));
    return {rows: page, next: page.at(-1)?.sequence ?? cursor, latest};
  }

  function receiptDigests(scope, cutoff) {
    const hashes = new Set();
    for (const [inbox, sequence] of cutoff) {
      if (sequence > maxMasterMembers + 1) fail(409, 'archive-publication-cutoff');
      for (const row of rows(`SELECT DISTINCT json_extract(identity,'$.digest') AS digest
          FROM drive_object WHERE scope=? AND inbox=? AND sequence<=?`, scope, inbox, sequence)) {
        hashes.add(row.digest);
        if (hashes.size > maxMasterMembers) fail(422, 'archive-publication-cutoff');
      }
    }
    return hashes;
  }

  return {...publication, object, reserve, acknowledge, list, receiptDigests, close: db.close};
}

export function archiveDriveObject(identity) {
  return {...identity, tag: archiveDriveDigest(archiveCanonicalBytes(identity))};
}
