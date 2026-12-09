// Additive summaries in the existing object store: a write is not visible in
// the directory before its authoritative record has committed.
export function createScopedHistoryDirectory({ db, namespace, workspace, rawPrefix, summarize, validate, relationTags }) {
  const identity = version => JSON.stringify([version, namespace, workspace]);
  const prefix = identity('beam-history-summary-v1').slice(0, -1) + ',';
  const stateKey = identity('beam-history-summary-cursor-v1');
  const byId = identity('beam-history-summary-pointer-v1').slice(0, -1) + ',';
  const idKey = id => byId + JSON.stringify(id) + ']';
  const idRange = () => IDBKeyRange.bound(byId, byId + '\uffff');
  const relations=identity('beam-history-summary-relation-v1').slice(0,-1)+',';
  const relationPrefix=tag=>relations+JSON.stringify(tag)+',';
  const relationKey=(tag,id)=>relationPrefix(tag)+JSON.stringify(id)+']';
  const relationRange=tag=>{
    const lower=relationPrefix(tag);
    return IDBKeyRange.bound(lower,lower+'\uffff');
  };
  const rawRange = () => IDBKeyRange.bound(rawPrefix, rawPrefix + '\uffff');
  const summaryRange = () => IDBKeyRange.bound(prefix, prefix + '\uffff');
  const key = record => prefix + JSON.stringify(record.updatedAt) + ',' + JSON.stringify(record.id) + ']';

  function put(store, next, previous) {
    const entry = summarize(next);
    if (previous) {
      const earlier = summarize(previous);
      if (earlier && key(earlier) !== key(entry)) store.delete(key(earlier));
    }
    const ordered=key(entry), pointer=idKey(entry.id), last=store.get(pointer);
    last.onsuccess=()=>{
      // Older open tabs can change the primary record without updating its
      // directory. Repair the old sorted key when a current tab next opens it.
      const prior=last.result;
      if(prior?.id===entry.id&&prior.workspace===workspace&&
         typeof prior.ordered==='string'&&prior.ordered.startsWith(prefix)&&
         prior.ordered.endsWith(','+JSON.stringify(entry.id)+']')&&prior.ordered!==ordered)store.delete(prior.ordered);
      const tags=relationTags?relationTags(next):[];
      const earlier=new Set(prior?.tags??[]),wanted=new Set(tags);
      for(const tag of earlier)if(!wanted.has(tag))store.delete(relationKey(tag,entry.id));
      for(const tag of wanted)if(!earlier.has(tag))store.put({key:relationKey(tag,entry.id)});
      store.put({ key:pointer,id:entry.id,workspace,directoryPointer:1,at:entry.updatedAt,ordered,...(relationTags?{tags}: {}) });
    };
    store.put({ ...entry, key: ordered, directoryVersion: 1, workspace });
  }

  function migrateOne() {
    return db.transact('readwrite', (store, finish) => {
      const checkpoint = store.get(stateKey);
      checkpoint.onsuccess = () => {
        const progress = checkpoint.result;
        if (progress?.done) { finish(false); return; }
        const lower = progress?.last ?? rawPrefix;
        const request = store.openCursor(IDBKeyRange.bound(lower, rawPrefix + '\uffff', !!progress?.last));
        request.onsuccess = () => {
          try {
            const cursor = request.result;
            if (!cursor) {
              store.put({ key: stateKey, done: true, ...(relationTags?{relationVersion:1}:{}) });
              finish(false);
              return;
            }
            const source=cursor.value;
            if (!validate(source)) throw Error('Invalid directory source record');
            put(store, source);
            store.put({ key: stateKey, last: cursor.key });
            finish(true);
          } catch { store.transaction.abort(); }
        };
      };
    });
  }

  function recheck() {
    return db.transact('readwrite', (store, finish) => {
      const state = store.get(stateKey);
      state.onsuccess = () => {
        if (!state.result?.done) { finish(false); return; }
        const authoritative = store.count(rawRange()), directory = store.count(summaryRange()), pointers = store.count(idRange());
        pointers.onsuccess = () => {
          if (authoritative.result === directory.result && directory.result === pointers.result &&
              (!relationTags||state.result.relationVersion===1)) { finish(true); return; }
          // A missing or stale entry can only invalidate the derived index.
          store.delete(summaryRange());
          store.delete(idRange());
          if(relationTags)store.delete(IDBKeyRange.bound(relations,relations+'\uffff'));
          store.delete(stateKey);
          finish(false);
        };
      };
    });
  }

  let migration;
  function ready() {
    if (!migration) {
      migration = (async () => {
        // One clone/validation per task and transaction. All tabs share the
        // committed checkpoint so an interrupted first directory open resumes.
        for(let pass=0;pass<3;pass++){
          if(await recheck())return;
          while(await migrateOne())await new Promise(resolve=>setTimeout(resolve,0));
        }
        if(!await recheck())throw Error('Saved records changed during indexing; retry.');
      })().finally(() => { migration = null; });
    }
    return migration;
  }

  async function page({ after = null, limit = 40, matches = () => true } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        (after !== null && (typeof after !== 'string' || !after.startsWith(prefix)))) throw Error('Invalid directory page');
    if (after === null) await ready();
    return db.transact('readonly', (store, finish) => {
      const bounds = IDBKeyRange.bound(prefix, after ?? prefix + '\uffff', false, !!after);
      const rows = [], request = store.openCursor(bounds, 'prev');
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (!cursor) { finish({ rows, next: null }); return; }
          const entry = cursor.value;
          if (entry.directoryVersion !== 1 || entry.workspace !== workspace ||
              typeof entry.id !== 'string' || typeof entry.updatedAt !== 'string' ||
              !Number.isFinite(Date.parse(entry.updatedAt)) || !Number.isSafeInteger(entry.revision) ||
              entry.revision<1 || cursor.key !== key(entry)) throw Error('Invalid directory summary');
          if (matches(entry)) {
            if (rows.length === limit) {
              finish({ rows, next: rows.at(-1).key }); return;
            }
            rows.push(entry);
          }
          cursor.continue();
        } catch { store.transaction.abort(); }
      };
    });
  }

  async function list(matches) {
    const rows = [];
    let after = null;
    do {
      const result = await page({ after, matches });
      rows.push(...result.rows);
      after = result.next;
    } while (after !== null);
    return rows;
  }
  function remove(store, source) {
    const entry=summarize(source);
    store.delete(key(entry));
    store.delete(idKey(entry.id));
    if(relationTags)for(const tag of relationTags(source))store.delete(relationKey(tag,entry.id));
  }
  function repair(sourceKey) {
    return db.transact('readwrite',(store,finish)=>{
      const request=store.get(sourceKey);
      request.onsuccess=()=>{
        try {
          if(!request.result||!validate(request.result)){finish(false);return;}
          put(store,request.result);finish(true);
        }catch{store.transaction.abort();}
      };
    });
  }
  async function unlinkedCount(tags, includedId) {
    if(!relationTags)throw Error('Directory has no relation index');
    await ready();
    return db.transact('readonly',(store,finish)=>{
      let total=0, pending=tags.length+1;
      const counted=()=>{if(--pending===0)finish(total);};
      for(const tag of tags){
        const request=store.count(relationRange(tag));
        request.onsuccess=()=>{if(!request.result)total++;counted();};
      }
      const included=store.get(idKey(includedId));
      included.onsuccess=()=>{total+=included.result?.tags?.length||0;counted();};
    });
  }
  return { put, remove, repair, page, list, unlinkedCount, has:id=>db.read(idKey(id)).then(row=>row?.id===id&&row?.workspace===workspace&&row?.directoryPointer===1) };
}
