import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

export const archiveStorageError=(status,reason)=>Object.assign(Error(reason),{status});
const fail=(status,reason)=>{throw archiveStorageError(status,reason);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=row=>row?JSON.parse(row.record):null;

// This database is a synthetic provider. A second process using the same
// persistent file takes the same SQLite write lock before comparing any head.
export function createArchiveCollectionStore(filename,{now=Date.now,capacity=192*1024*1024,leaseMs=60_000}={}){
  if(!filename||filename===':memory:')throw Error('Set a persistent synthetic archive database path');
  const db=new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS receipt (
      scope TEXT, inbox TEXT, id TEXT, seq INTEGER NOT NULL, record TEXT NOT NULL, body BLOB NOT NULL,
      PRIMARY KEY(scope,inbox,id), UNIQUE(scope,inbox,seq)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS candidate (
      scope TEXT, id TEXT, digest TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(scope,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkpoint (
      scope TEXT, id TEXT, generation INTEGER NOT NULL, record TEXT NOT NULL,
      PRIMARY KEY(scope,id), UNIQUE(scope,generation)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS writer (
      scope TEXT PRIMARY KEY, session TEXT NOT NULL, generation INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
  `);
  const select=(sql,...args)=>db.prepare(sql).get(...args);
  const rows=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=fn();
      db.exec('COMMIT');
      return result;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function room(bytes){
    const {used}=select(`SELECT (SELECT coalesce(sum(length(body)),0) FROM receipt)+
      (SELECT coalesce(sum(length(body)),0) FROM candidate) AS used`);
    if(used+bytes>capacity)fail(507,'archive-storage-full');
  }
  const receipt=(scope,inbox,id)=>parse(select('SELECT record FROM receipt WHERE scope=? AND inbox=? AND id=?',scope,inbox,id));
  const latest=(scope,inbox)=>select('SELECT coalesce(max(seq),0) AS seq FROM receipt WHERE scope=? AND inbox=?',scope,inbox).seq;
  const head=scope=>parse(select('SELECT record FROM checkpoint WHERE scope=? ORDER BY generation DESC LIMIT 1',scope));
  return Object.freeze({
    receipt,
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
    head,
    checkpoint:(scope,id)=>parse(select('SELECT record FROM checkpoint WHERE scope=? AND id=?',scope,id)),
    master:(scope,id)=>select('SELECT body FROM candidate JOIN checkpoint USING(scope,id) WHERE scope=? AND id=?',scope,id)?.body,
    lease(scope,session){
      return transaction(()=>{
        const time=now(), old=select('SELECT * FROM writer WHERE scope=?',scope);
        if(old?.expires>time){
          if(old.session!==session)fail(409,'archive-writer-active');
          return {generation:old.generation,expires:old.expires};
        }
        const generation=(old?.generation??0)+1, expires=time+leaseMs;
        run('INSERT OR REPLACE INTO writer VALUES(?,?,?,?)',scope,session,generation,expires);
        return {generation,expires};
      });
    },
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
    switchHead(scope,session,writer,checkpoint,commitment){
      const {record}=checkpoint;
      return transaction(()=>{
        const active=select('SELECT * FROM writer WHERE scope=?',scope);
        if(!active||active.session!==session||active.generation!==writer||active.expires<=now())fail(409,'archive-writer-expired');
        const current=head(scope);
        const expected=current?{id:current.checkpoint.record.id,commitment:current.commitment}:null;
        if(record.scope!==scope||(record.previous?.id??null)!==(expected?.id??null)||
          (record.previous?.commitment??null)!==(expected?.commitment??null)||
          record.generation!==(current?.checkpoint.record.generation??0)+1)fail(409,'archive-head-conflict');
        const candidate=select('SELECT digest FROM candidate WHERE scope=? AND id=?',scope,record.id);
        if(candidate?.digest!==record.master)fail(422,'archive-candidate-digest');
        const next={checkpoint,commitment};
        run('INSERT INTO checkpoint VALUES(?,?,?,?)',scope,record.id,record.generation,JSON.stringify(next));
        return next;
      });
    },
    close:()=>db.close(),
  });
}
