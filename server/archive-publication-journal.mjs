import {DatabaseSync} from 'node:sqlite';

export const archiveStorageError = (status, reason) => Object.assign(Error(reason), {status});
const fail = (status, reason) => { throw archiveStorageError(status, reason); };

export function openArchiveJournal(filename) {
  if (!filename || filename === ':memory:') throw Error('Set a persistent archive database path');
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS checkpoint (
      scope TEXT, id TEXT, generation INTEGER NOT NULL, record TEXT NOT NULL,
      PRIMARY KEY(scope,id), UNIQUE(scope,generation)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS writer (
      scope TEXT PRIMARY KEY, session TEXT NOT NULL, generation INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
  `);
  return {
    exec: sql => db.exec(sql),
    select: (sql, ...args) => db.prepare(sql).get(...args),
    rows: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}

export function archivePublicationJournal(db, {now, leaseMs, verifiedDigest, checkCutoff}) {
  const {select, run, transaction} = db;
  const parse = row => row ? JSON.parse(row.record) : null;
  const writer = scope => select('SELECT * FROM writer WHERE scope=?', scope);
  const head = scope => parse(select('SELECT record FROM checkpoint WHERE scope=? ORDER BY generation DESC LIMIT 1', scope));
  function requireWriter(scope, session, generation) {
    const active = writer(scope);
    if (!active || active.session !== session || active.expires <= now() ||
        (generation !== undefined && active.generation !== generation)) fail(409, 'archive-writer-expired');
    return active.generation;
  }
  return {
    head,
    checkpoint: (scope, id) => parse(select('SELECT record FROM checkpoint WHERE scope=? AND id=?', scope, id)),
    requireWriter,
    lease(scope, session) {
      return transaction(() => {
        const time = now(), old = writer(scope);
        if (old?.expires > time) {
          if (old.session !== session) fail(409, 'archive-writer-active');
          return {generation:old.generation, expires:old.expires};
        }
        const generation = (old?.generation ?? 0) + 1, expires = time + leaseMs;
        run('INSERT OR REPLACE INTO writer VALUES(?,?,?,?)', scope, session, generation, expires);
        return {generation, expires};
      });
    },
    switchHead(scope, session, generation, checkpoint, commitment) {
      const {record} = checkpoint;
      return transaction(() => {
        requireWriter(scope, session, generation);
        const current = head(scope);
        const previous = current?.checkpoint.record;
        if (previous && previous.mode !== record.mode || record.scope !== scope || (record.previous?.id ?? null) !== (previous?.id ?? null) ||
            (record.previous?.commitment ?? null) !== (current?.commitment ?? null) ||
            record.generation !== (previous?.generation ?? 0) + 1) fail(409, 'archive-head-conflict');
        if (verifiedDigest(scope, record.id) !== record.master) fail(422, 'archive-candidate-digest');
        checkCutoff?.(record, previous);
        const next = {checkpoint, commitment};
        run('INSERT INTO checkpoint VALUES(?,?,?,?)', scope, record.id, record.generation, JSON.stringify(next));
        return next;
      });
    },
  };
}
