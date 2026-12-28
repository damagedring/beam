// The canonical waybill record is the immutable first completion. Sparse
// lineage records do not enter the legacy directory or count as new jobs.
const attemptPrefix='physical-return-attempt-v1:';
const parseAttempt=key=>{
 try{
  if(!key?.startsWith(attemptPrefix))return null;
  const pair=JSON.parse(key.slice(attemptPrefix.length));
  return pair.length===2&&typeof pair[0]==='string'&&/^[\da-f-]{36}$/.test(pair[1])&&
   attemptKey(...pair)===key ? pair : null;
 }catch{return null;}
};
const attemptKey=(base,id)=>attemptPrefix+JSON.stringify([base,id]);
const pointerKey=base=>'physical-return-lineage-v1:'+JSON.stringify(base);
const recoverySummary=draft=>({
 id:draft.key, revision:draft.revision, store:draft.store, waybill:draft.waybill,
 untracked:!!draft.untracked, referenceOrder:draft.legacyReference?.order,
 updatedAt:draft.events.at(-1)?.at ?? new Date().toISOString(),
 quantity:draft.events.reduce((total,event)=>total+event.qty,0), correction:true,
 binding:draft.publication?.route && {destination:draft.publication.route.destination,profile:draft.publication.route.profile},
});

export function physicalAttemptBase(key){return parseAttempt(key)?.[0]??null;}

export function createPhysicalAttempts({db,legacy,local,workspace,baseKey,valid,putOriginal,deliver}){
 const validFor=(record,key,base)=>valid(record)&&record.key===key&&baseKey(record.waybill,workspace)===base;
 const readKey=(store,key,callback)=>{
  const req=store.get(key);
  req.onsuccess=()=>{try{callback(req.result??null);}catch{store.transaction.abort();}};
 };
 function pointer(store,base,callback){
  readKey(store,pointerKey(base),lineage=>{
   if(lineage&&!(lineage.kind==='blind-return-lineage'&&lineage.version===1&&lineage.base===base&&
    (lineage.latest===base||physicalAttemptBase(lineage.latest)===base)&&
    (lineage.draft===null||physicalAttemptBase(lineage.draft)===base&&lineage.draft!==lineage.latest)))throw Error('Invalid count lineage');
   callback(lineage);
  });
 }
 async function read(base){
  const record=await db.transact('readonly',(store,done)=>pointer(store,base,lineage=>{
   const key=lineage?.latest??base;
   readKey(store,key,current=>{
    if(lineage&&(!validFor(current,key,base)||!current.finishedAt))throw Error('Missing effective completion');
    done(current);
   });
  }));
  return record??(local?await legacy.read(base):null);
 }
 async function open(source,mode,resumeOnly=false){
  if(!source?.finishedAt||!valid(source)||!['seed','recount'].includes(mode))return null;
  const base=physicalAttemptBase(source.key)??source.key;
  const fallback=local&&source.key===base?await legacy.read(base):null;
  return db.transact(resumeOnly?'readonly':'readwrite',(store,done)=>pointer(store,base,lineage=>{
   const key=lineage?.latest??base;
   if(key!==source.key){done(null);return;}
   readKey(store,key,stored=>{
    const latest=stored??fallback;
    if(!validFor(latest,key,base)||!latest.finishedAt||latest.revision!==source.revision){done(null);return;}
    if(lineage?.draft){
     readKey(store,lineage.draft,draft=>{
      if(!validFor(draft,lineage.draft,base)||draft.finishedAt||draft.predecessor!==key)throw Error('Invalid active count correction');
      done(draft);
     });
     return;
    }
    if(resumeOnly){done(null);return;}
    const draft={...latest,key:attemptKey(base,crypto.randomUUID()),predecessor:key,revision:1,
     events:mode==='seed'?latest.events:[],finishedAt:null,kind:'physical-return-count',version:2,workspaceId:workspace};
    if(!valid(draft))throw Error('Invalid new count correction');
    if(!stored){
     // Copy the byte-for-byte structured legacy value; never rewrite its evidence.
     store.put(latest);putOriginal(store,latest);
    }
    store.add(draft);
    store.put({key:pointerKey(base),kind:'blind-return-lineage',version:1,base,latest:key,draft:draft.key,
     recovery:recoverySummary(draft)});
    done(draft);
   });
  }));
 }
 async function save(entry,expected,entries){
  const base=physicalAttemptBase(entry.key);
  if(!base||!validFor(entry,entry.key,base))throw Error('Invalid count correction');
  return db.transact('readwrite',(store,done)=>pointer(store,base,lineage=>{
   if(lineage?.draft!==entry.key||lineage.latest!==entry.predecessor){done('conflict');return;}
   readKey(store,lineage.latest,latest=>{
    if(!validFor(latest,lineage.latest,base)||!latest.finishedAt)throw Error('Invalid parent completion');
    readKey(store,entry.key,previous=>{
     if(!validFor(previous,entry.key,base)||previous.finishedAt||previous.revision!==expected){done('conflict');return;}
     deliver(store,entries,enrolled=>{
      if(!enrolled){done('capacity');return;}
      store.put(entry);
      if(entry.finishedAt){
       const {recovery:_draftSummary,...prior}=lineage;
       store.put({...prior,latest:entry.key,draft:null});
      }else store.put({...lineage,recovery:recoverySummary(entry)});
      done('saved');
     });
    });
   });
  }));
 }
 async function history(base){
  return db.transact('readonly',(store,done)=>pointer(store,base,lineage=>{
   const result=[],visited=new Set();
   const walk=key=>{
    if(visited.has(key))throw Error('Cyclic count history');
    visited.add(key);
    readKey(store,key,record=>{
     if(!record&&!lineage){done([]);return;}
     if(!validFor(record,key,base)||!record.finishedAt)throw Error('Invalid historical count');
     result.push(record);
     if(key===base)done(result);else walk(record.predecessor);
    });
   };
   walk(lineage?.latest??base);
  }));
 }
 async function hasDraft(source){
  const base=physicalAttemptBase(source.key)??source.key;
  return db.transact('readonly',(store,done)=>pointer(store,base,lineage=>{
   done(lineage?.latest===source.key&&!!lineage.draft);
  }));
 }
 function readDraft(key,revision){
  const base=physicalAttemptBase(key);
  if(!base)return Promise.resolve(null);
  return db.transact('readonly',(store,done)=>pointer(store,base,lineage=>{
   if(lineage?.draft!==key){done(null);return;}
   readKey(store,key,draft=>{
    if(!validFor(draft,key,base)||draft.finishedAt||draft.predecessor!==lineage.latest)throw Error('Invalid active count correction');
    done(draft.revision===revision?draft:null);
   });
  }));
 }
 function pageDrafts({rawPrefix,after=null,limit=10}){
  const prefix=pointerKey(rawPrefix).slice(0,-1);
  return db.transact('readonly',(store,finish)=>{
   const request=store.openCursor(IDBKeyRange.bound(after??prefix,prefix+'\uffff',!!after));
   const rows=[];
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor||rows.length===limit){finish({rows,next:cursor?rows.at(-1).key:null});return;}
    const line=cursor.value;
    if(!line.draft){cursor.continue();return;}
    const done=summary=>{
     rows.push({...summary,key:cursor.key});
     cursor.continue();
    };
    if(line.recovery?.id===line.draft&&physicalAttemptBase(line.draft)===line.base){done(line.recovery);return;}
    // Existing active lineage may predate the summary. Read only its draft.
    readKey(store,line.draft,draft=>{
     if(!validFor(draft,line.draft,line.base)||draft.finishedAt||draft.predecessor!==line.latest)throw Error('Invalid active count correction');
     done(recoverySummary(draft));
    });
   };
  });
 }
 // Snapshot only the selected record, original, and immediate predecessor.
 async function portable({base,key,revision,historical}){
  const legacyRoot=local&&base===key?await legacy.read(base):null;
  return db.transact('readonly',(store,done)=>pointer(store,base,lineage=>{
   if(!historical&&(lineage?.latest??base)!==key){done({status:'changed'});return;}
   if(key!==base&&!lineage){done({status:'missing'});return;}
   readKey(store,key,stored=>{
    const record=stored??legacyRoot;
    if(!record){done({status:'missing'});return;}
    if(!validFor(record,key,base)){done({status:'damaged'});return;}
    if(record.revision!==revision){done({status:'changed'});return;}
    if(!record.finishedAt){done({status:'unsupported'});return;}
    if(key===base){done({status:'ready',record,original:record,parent:null});return;}
    readKey(store,base,original=>{
     if(!validFor(original,base,base)||!original.finishedAt){done({status:'damaged'});return;}
     const parentKey=record.predecessor;
     const finish=parent=>done(!validFor(parent,parentKey,base)||!parent.finishedAt?
      {status:'damaged'}:{status:'ready',record,original,parent});
     if(parentKey===base)finish(original);else readKey(store,parentKey,finish);
    });
   });
  }));
 }
 return {read,open,resume:source=>open(source,'seed',true),save,history,hasDraft,portable,pageDrafts,readDraft};
}
