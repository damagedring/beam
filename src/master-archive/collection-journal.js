import {createIndexedRecoveryStore} from '../platform/indexed-recovery.js';
import {maxMasterMembers} from './master-frame.js';

export function createArchiveCollectionJournal({scope,inboxes,keyId,getIndexedDB}){
  const storage=createIndexedRecoveryStore(getIndexedDB,'beam-organization-archive-collection');
  const root='collection:'+JSON.stringify([scope,keyId,[...inboxes].sort()])+':';
  const recordKey=row=>root+'receipt:'+row.binding.inbox+':'+String(row.sequence).padStart(16,'0');
  const stateKey=inbox=>root+'inbox:'+inbox;
  const update=(key,write)=>storage.transact('readwrite',(store,finish)=>{
    const read=store.get(key);
    read.onsuccess=()=>{
      const next=write(read.result);
      if(next)store.put({...next,key});
      finish(Boolean(next));
    };
  });
  return Object.freeze({
    async trustedSettings(mode){return (await storage.read(root+'trust:'+mode))?.value??null;},
    rememberTrustedSettings(mode,value){return update(root+'trust:'+mode,()=>({value}));},
    async cursor(inbox){return (await storage.read(stateKey(inbox)))?.value??0;},
    page(inbox,expected,next,records,{inventory=false}={}){
      return storage.transact('readwrite',(store,finish)=>{
        const key=stateKey(inbox),read=store.get(key);
        read.onsuccess=()=>{
          if(!inventory&&(read.result?.value??0)!==expected){finish(false);return;}
          for(const row of records){
            const receipt=recordKey(row),known=store.get(receipt);
            known.onsuccess=()=>{
              if(known.result){
                if(JSON.stringify(known.result.row)!==JSON.stringify(row))store.transaction.abort();
              }else store.put({key:receipt,row});
            };
          }
          if(!inventory)store.put({key,value:next});
          finish(true);
        };
      });
    },
    async receipts(inbox){
      return storage.transact('readonly',(store,finish)=>{
        const prefix=root+'receipt:'+inbox+':';
        const range=globalThis.IDBKeyRange.bound(prefix,prefix+'\uffff');
        const req=store.getAll(range,maxMasterMembers+1);
        req.onsuccess=()=>finish(req.result.map(entry=>entry.row));
      });
    },
    async checkpoint(){return (await storage.read(root+'checkpoint'))?.value??null;},
    checkpointVerified(value){
      return update(root+'checkpoint',old=>{
        if(!old||old.value.head.generation<value.head.generation)return {value};
        if(old.value.head.commitment===value.head.commitment)return {value:old.value};
        return null;
      });
    },
    async anchor(){return (await storage.read(root+'anchor'))?.value??null;},
    confirmPublication(head){
      const pendingKey=root+'pending', anchorKey=root+'anchor', decisionsKey=root+'decisions';
      return storage.transact('readwrite',(store,finish)=>{
        const staged=store.get(pendingKey),anchor=store.get(anchorKey),decisions=store.get(decisionsKey);
        decisions.onsuccess=()=>{
          const previous=anchor.result?.value, owned=staged.result?.value;
          if(previous?.generation>head.generation||previous?.generation===head.generation&&previous.commitment!==head.commitment){
            finish(false);return;
          }
          if(owned?.checkpoint.record.id!==head.id||owned.commitment!==head.commitment){
            finish(previous?.commitment===head.commitment);return;
          }
          const included=new Set(owned.decisionIds);
          store.put({key:anchorKey,value:head});
          store.put({key:decisionsKey,value:(decisions.result?.value??[]).filter(item=>!included.has(item.id))});
          store.delete(pendingKey);
          finish(true);
        };
      });
    },
    async pending(){return (await storage.read(root+'pending'))?.value??null;},
    pendingPublication(value,expected){
      return update(root+'pending',old=>(old?.value?.checkpoint.record.id??null)===expected?{value}:null);
    },
    async decisions(){return (await storage.read(root+'decisions'))?.value??[];},
    decision(value){
      return update(root+'decisions',old=>{
        const values=old?.value??[];
        if(values.length>=maxMasterMembers)return null;
        return {value:[...values,value]};
      });
    },
    inboxes:[...inboxes],
  });
}
