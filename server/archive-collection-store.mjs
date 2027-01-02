import {createHash} from 'node:crypto';
import {archivePublicationJournal,archiveStorageError,openArchiveJournal} from './archive-publication-journal.mjs';

export {archiveStorageError};
const fail=(status,reason)=>{throw archiveStorageError(status,reason);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=row=>row?JSON.parse(row.record):null;

// This database is a synthetic provider. A second process using the same
// persistent file takes the same SQLite write lock before comparing any head.
export function createArchiveCollectionStore(filename,{now=Date.now,capacity=192*1024*1024,leaseMs=60_000}={}){
  const db=openArchiveJournal(filename);
  db.exec(`
    CREATE TABLE IF NOT EXISTS receipt (
      scope TEXT, inbox TEXT, id TEXT, seq INTEGER NOT NULL, record TEXT NOT NULL, body BLOB NOT NULL,
      PRIMARY KEY(scope,inbox,id), UNIQUE(scope,inbox,seq)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS candidate (
      scope TEXT, id TEXT, digest TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(scope,id)
    ) STRICT;
  `);
  const {select,rows,run,transaction}=db;
  function room(bytes){
    const {used}=select(`SELECT (SELECT coalesce(sum(length(body)),0) FROM receipt)+
      (SELECT coalesce(sum(length(body)),0) FROM candidate) AS used`);
    if(used+bytes>capacity)fail(507,'archive-storage-full');
  }
  const receipt=(scope,inbox,id)=>parse(select('SELECT record FROM receipt WHERE scope=? AND inbox=? AND id=?',scope,inbox,id));
  const latest=(scope,inbox)=>select('SELECT coalesce(max(seq),0) AS seq FROM receipt WHERE scope=? AND inbox=?',scope,inbox).seq;
  const {head,checkpoint,lease,switchHead}=archivePublicationJournal(db,{now,leaseMs,
    verifiedDigest:(scope,id)=>select('SELECT digest FROM candidate WHERE scope=? AND id=?',scope,id)?.digest,
  });
  return Object.freeze({
    receipt,
    childBinding:(scope,inbox,id)=>receipt(scope,inbox,id)?.binding,
    submit({binding,id,workflow,revision,digest:expected,body},sameBinding){
      if(digest(body)!==expected)fail(422,'archive-digest');
      const {scope,inbox}=binding;
      return transaction(()=>{
        const existing=receipt(scope,inbox,id);
        if(existing){
          if(existing.revision!==revision||existing.workflow!==workflow||existing.digest!==expected||
            !sameBinding(existing.binding,binding))fail(409,'archive-delivery-conflict');
          return existing;
        }
        room(body.length);
        const sequence=latest(scope,inbox)+1;
        const record={binding,id,revision,workflow,digest:expected,size:body.length,sequence,receivedAt:new Date(now()).toISOString()};
        run('INSERT INTO receipt VALUES(?,?,?,?,?,?)',scope,inbox,id,sequence,JSON.stringify(record),body);
        return record;
      });
    },
    list(scope,inbox,cursor,limit){
      const end=latest(scope,inbox);
      if(cursor>end)fail(409,'archive-cursor');
      const page=rows('SELECT record FROM receipt WHERE scope=? AND inbox=? AND seq>? ORDER BY seq LIMIT ?',scope,inbox,cursor,limit)
        .map(parse);
      const next=page.at(-1)?.sequence??cursor;
      return {rows:page,next,latest:end};
    },
    child:(scope,inbox,id)=>select('SELECT body FROM receipt WHERE scope=? AND inbox=? AND id=?',scope,inbox,id)?.body,
    head,checkpoint,lease,switchHead,
    master:(scope,id)=>select('SELECT body FROM candidate JOIN checkpoint USING(scope,id) WHERE scope=? AND id=?',scope,id)?.body,
    stage(scope,id,body){
      const hash=digest(body);
      return transaction(()=>{
        const prior=select('SELECT digest FROM candidate WHERE scope=? AND id=?',scope,id);
        if(prior){
          if(prior.digest!==hash)fail(409,'archive-candidate-conflict');
        }else{
          room(body.length);
          run('INSERT INTO candidate VALUES(?,?,?,?)',scope,id,hash,body);
        }
        return {id,digest:hash};
      });
    },
    staged:(scope,id)=>select('SELECT body FROM candidate WHERE scope=? AND id=?',scope,id)?.body,
    close:db.close,
  });
}
