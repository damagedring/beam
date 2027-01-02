/* Local work-only checkpoints with optimistic revision checks. */
const storeName='drafts';
// Version 4 protects connected ASN checkpoints from older completion cleanup.
// Version 3 fences older Returns writers before moving an organization checkpoint.
// The existing object store and all record keys are preserved in place.
const completionStore='beam-inspection-completions';
const returnsStore='beam-work-recovery';
const correctionKind='return-reinspection-lineage';
export function createIndexedRecoveryStore(getIndexedDB=()=>globalThis.indexedDB,databaseName=returnsStore){
 const correctionOf=entry=>(databaseName===returnsStore||entry?.kind==='returns-recovery')&&entry?.correction;
 let opening;
 function open(){
  if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
   const idb=getIndexedDB();if(!idb)throw Error('IndexedDB unavailable');
   const request=idb.open(databaseName,databaseName===completionStore?4:databaseName===returnsStore?3:1);
   let blocked=false;
   request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(storeName))request.result.createObjectStore(storeName,{keyPath:'key'});};
   request.onerror=()=>reject(request.error||Error('IndexedDB open failed'));
   request.onblocked=()=>{blocked=true;reject(Error('IndexedDB is blocked by another tab'));};
   request.onsuccess=()=>{
    const db=request.result;if(blocked){db.close();return;}db.onversionchange=()=>{db.close();opening=null;};resolve(db);
   };
  }).catch(error=>{opening=null;throw error;});
  return opening;
 }
 async function operate(mode,run){
  const db=await open();
  return new Promise((resolve,reject)=>{
   let tx;
   if(mode==='readwrite'){try{tx=db.transaction(storeName,mode,{durability:'strict'});}catch{tx=db.transaction(storeName,mode);}}
   else tx=db.transaction(storeName,mode);
   let result;
   tx.oncomplete=()=>resolve(result);
   tx.onerror=tx.onabort=()=>reject(tx.error||Error('IndexedDB transaction failed'));
   try{run(tx.objectStore(storeName),value=>{result=value;});}catch(error){try{tx.abort();}catch{}reject(error);}
  });
 }
 return {
  transact:operate,
  read:key=>operate('readonly',(s,finish)=>{
   const req=s.get(key);
   req.onsuccess=()=>{
    const entry=req.result??null;
    if(!correctionOf(entry)){finish(entry);return;}
    const pointer=entry.correction,source=s.get(pointer.key);
    source.onsuccess=()=>{
     if(source.result?.kind!==correctionKind||source.result.lineage?.revision!==pointer.revision){
      // Fail closed: do not pass an orphaned correction body to restore.
      s.transaction.abort();return;
     }
     finish(entry);
    };
   };
  }),
  readCurrent:(key,expired)=>operate('readwrite',(s,finish)=>{
   const req=s.get(key);req.onsuccess=()=>{
    const entry=req.result;
    if(entry&&expired(entry)){s.delete(key);finish(null);}
    else finish(entry??null);
   };
  }),
  prune:(expired,resolveLive)=>operate('readwrite',s=>{
   const sweep=live=>{
    const req=s.openCursor();req.onsuccess=()=>{
     const cursor=req.result;if(!cursor)return;
     if(!live?.has(cursor.primaryKey)&&expired(cursor.value))cursor.delete();
     cursor.continue();
    };
   };
   if(resolveLive)resolveLive(s,sweep);
   else sweep();
  }),
  clear:()=>operate('readwrite',s=>s.clear()),
  hasDraft:(offer=()=>true)=>operate('readonly',(s,finish)=>{
   const cursor=s.openCursor();cursor.onsuccess=()=>{
    if(!cursor.result){finish(false);return;}
    if(offer(cursor.result.value)){finish(true);return;}
    cursor.result.continue();
   };
  }),
  inspectDrafts:(offer=()=>true)=>operate('readonly',(s,finish)=>{
   const cursor=s.openCursor();let entry=null;
   cursor.onsuccess=()=>{
    if(!cursor.result){finish({exists:!!entry,entry});return;}
    const draft=cursor.result.value;
    if(offer(draft)){
     if(entry){finish({exists:true,entry:null});return;}
     entry={key:cursor.result.primaryKey,revision:draft.revision,savedAt:draft.savedAt};
    }
    cursor.result.continue();
   };
  }),
  discard:(key,revision)=>operate('readwrite',(s,finish)=>{
   const req=s.get(key);req.onsuccess=()=>{
    if(!req.result||req.result.revision!==revision||correctionOf(req.result)){finish(false);return;}
    s.delete(key);finish(true);
   };
  }),
  write:(entry,expected)=>operate('readwrite',(s,finish)=>{
   const req=s.get(entry.key);req.onsuccess=()=>{if((req.result?.revision??null)!==expected||correctionOf(req.result)){finish(false);return;}s.put(entry);finish(true);};
  }),
 };
}
