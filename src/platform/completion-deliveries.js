// @ts-check
import { createIndexedRecoveryStore } from './indexed-recovery.js';

import { validOrganizationEvent } from './organization-history.js';

/** @typedef {'google' | 'onedrive' | 'organization' | 'organization-drive' | 'archive-inbox'} DeliveryProvider */
/** @typedef {'return' | 'outbound' | 'inventory' | 'blind-return' | 'b2c-intake'} DeliveryWorkflow */
/** @typedef {{fileId: string, revision: string}} OrganizationProfileIdentity */
/** @typedef {{identity: OrganizationProfileIdentity, destination: string | null}} OrganizationAdmission */
/** @typedef {{provider: DeliveryProvider, destination: string, generation: string, profile?: OrganizationProfileIdentity}} DeliveryAuthority */
/** @typedef {{workspaceId: string, workflow: DeliveryWorkflow, runId: string, revision: string}} DeliveryOwner */
/** @typedef {{body: Blob, digest: string, revision: string, workflow: string}} ArchiveDeliveryPackage */
/** @typedef {{kind: 'completion-delivery', version: 1, key: string, route: DeliveryAuthority, owner: DeliveryOwner, at: string, text: string, bytes: number, binding?: {inbox:string,generation:string}, proofKey?:string, enqueueOrder?: number, archivePackage?: ArchiveDeliveryPackage}} DeliveryEntry */
/** @typedef {{workspaceId: string, runId: string, receipt: string}} ReturnLocation */
/** @typedef {{receipt: string, batch: string, signature: string, at: string, outcome: string}} ReturnConfirmation */
/** @typedef {{transact: <Result>(mode: 'readonly' | 'readwrite', run: (store: IDBObjectStore, finish: (value: Result) => void) => void) => Promise<Result>}} DeliveryStorage */

// A queued ASN revision owns its immutable packed bytes and both independent
// receipts. Fail the same transaction if its proof has disappeared.
/** @param {IDBObjectStore} records @param {DeliveryEntry} current @param {object} patch */
function retainProof(records,current,patch){
  if(!current.proofKey)return;
  read(records.get(current.proofKey),proof=>{
    if(!proof&&Date.parse(current.at)<=Date.now()-returnRetention)return;
    if(!proof||proof.revision!==current.owner.revision){records.transaction.abort();return;}
    records.put({...proof,...patch});
  });
}

export const completionDatabase = 'beam-inspection-completions';
const budgetKey=JSON.stringify(['completion-delivery-budget']);
/** @param {string} destination */
const acknowledgementKey = destination => JSON.stringify(['organization-drive-last-ack', destination]);
/** @param {string} destination */
const archiveReceiptKey = destination => JSON.stringify(['archive-inbox-last-receipt', destination]);
/** @param {unknown} value @returns {value is number} */
const validAcknowledgementTime = value => typeof value === 'number' &&
  Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
/** @param {{kind?: string, at?: number} | undefined} record */
const acknowledgementTime = record =>
  record?.kind === 'organization-drive-last-ack' && validAcknowledgementTime(record.at) ? record.at : null;
const entryLimit=150;
const byteLimit=50_000_000;
const returnRetention=30*24*60*60*1000;
const bytes = new TextEncoder();

/** @template T @param {IDBRequest<T>} request @param {(result: T) => void} accept */
const read = (request, accept) => { request.onsuccess = () => accept(request.result); };

/** @param {DeliveryAuthority} route @param {DeliveryOwner} owner @param {string} at @param {string} text @returns {DeliveryEntry} */
export function completionDelivery(route, owner, at, text) {
  const key=JSON.stringify(['completion-delivery',route.provider,route.destination,at,owner.revision]);
  return {kind:'completion-delivery',version:1,key,route:{...route},owner:{...owner},at,text,bytes:bytes.encode(text).byteLength};
}

/** @param {DeliveryEntry[]} entries */
export const requiresDeliveryAdmission = entries => entries.some(entry=>
  entry.route.provider==='organization-drive'||entry.route.provider==='archive-inbox');

/** @param {DeliveryAuthority} authority */
const deliveryPrefix = authority =>
  JSON.stringify(['completion-delivery',authority.provider,authority.destination]).slice(0,-1)+',';

/** @param {DeliveryEntry} value @param {DeliveryAuthority} authority @param {boolean} previous */
function authorized(value, authority, previous) {
  return value?.kind==='completion-delivery'&&value.version===1&&value.route?.provider===authority.provider&&
    value.route.destination===authority.destination&&(previous||value.route.generation===authority.generation)&&
    typeof value.text==='string'&&value.bytes>0&&value.bytes<=byteLimit&&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.owner?.revision);
}

/**
 * Enroll every captured destination with the local completion's transaction.
 * A full outbox leaves existing work pending and reports the new enrollment failure.
 * @param {IDBObjectStore} records @param {DeliveryEntry[]} entries @param {(enrolled: boolean) => void} finish
 */
export function writeCompletionDeliveries(records, entries, finish) {
  if(!entries.length){finish(true);return;}
  const additional=entries.reduce((total,entry)=>total+entry.bytes,0);
  read(records.get(budgetKey),budget=>{
    const count=budget?.count??0, previousBytes=budget?.bytes??0;
    if(count+entries.length>entryLimit||previousBytes+additional>byteLimit){finish(false);return;}
    let lastEnqueueOrder=budget?.lastEnqueueOrder??0;
    if(!Number.isSafeInteger(lastEnqueueOrder)||lastEnqueueOrder<0||
      lastEnqueueOrder>Number.MAX_SAFE_INTEGER-entries.length){finish(false);return;}
    for(const entry of entries)records.add({...entry,enqueueOrder:++lastEnqueueOrder});
    records.put({key:budgetKey,kind:'completion-delivery-budget',count:count+entries.length,
      bytes:previousBytes+additional,lastEnqueueOrder});
    finish(true);
  });
}

/** @param {ReturnLocation} location */
export const returnKey = location => JSON.stringify(['return-completion-journal',location.workspaceId,location.runId,location.receipt]);

/** @param {string} signature */
export async function returnSignatureHash(signature) {
  const digest=await crypto.subtle.digest('SHA-256',bytes.encode(signature));
  return Array.from(new Uint8Array(digest),number=>number.toString(16).padStart(2,'0')).join('');
}

// Old rows had time-ordered keys but already carried their lineage in the payload.
const enqueueOrder = (/** @type {DeliveryEntry} */ entry) => Number.isSafeInteger(entry.enqueueOrder)&&
  Number(entry.enqueueOrder)>0?Number(entry.enqueueOrder):0;

/** @param {DeliveryEntry[]} entries @param {DeliveryAuthority} authority @param {boolean} previous @param {ReadonlySet<string>} held */
function nextOrganizationDelivery(entries, authority, previous, held) {
  const pending=new Set(entries.map(entry=>entry.owner.revision));
  return entries.sort((a,b)=>enqueueOrder(a)-enqueueOrder(b)).find(entry=>{
    if(held.has(entry.owner.revision)||!authorized(entry,authority,previous))return false;
    try{
      const event=JSON.parse(entry.text);
      return !pending.has(event?.previousRevision);
    }catch{return false;}
  })??null;
}

/** @param {IDBObjectStore} records @param {IDBKeyRange} range @param {DeliveryAuthority} authority
 * @param {boolean} previous @param {ReadonlySet<string>} held @param {(value: DeliveryEntry | null) => void} finish */
function readOrganizationQueue(records, range, authority, previous, held, finish) {
  // Enrollment bounds the cursor to 150 total pending records. A predecessor under
  // a different generation still blocks its dependent until it has a verified ack.
  /** @type {DeliveryEntry[]} */
  const pending=[];
  read(records.openCursor(range),function collect(cursor){
    if(!cursor){finish(nextOrganizationDelivery(pending,authority,previous,held));return;}
    if(authorized(cursor.value,authority,true))pending.push(cursor.value);
    cursor.continue();
  });
}

/** @param {DeliveryStorage} [store] */
export function createCompletionDeliveryStore(store = createIndexedRecoveryStore(undefined,completionDatabase)) {
  /** @param {DeliveryAuthority} authority @param {boolean} [previous] @param {ReadonlySet<string>} [held] @returns {Promise<DeliveryEntry | null>} */
  function next(authority, previous=false, held=new Set()) {
    const start=deliveryPrefix(authority);
    return store.transact('readonly',(records,finish)=>{
      const range=IDBKeyRange.bound(start,start+'\uffff');
      if(authority.provider==='organization-drive'){
        readOrganizationQueue(records,range,authority,previous,held,finish);
        return;
      }
      if(authority.provider==='archive-inbox'){
        /** @type {DeliveryEntry | null} */
        let oldest=null;
        read(records.openCursor(range),function collect(cursor){
          if(!cursor){finish(oldest);return;}
          const entry=cursor.value;
          if(!held.has(entry.owner.revision)&&authorized(entry,authority,false)&&(!oldest||enqueueOrder(entry)<enqueueOrder(oldest)))oldest=entry;
          cursor.continue();
        });
        return;
      }
      const request=records.openCursor(range);
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor){finish(null);return;}
        if(authorized(cursor.value,authority,previous)){finish(cursor.value);return;}
        cursor.continue();
      };
    });
  }

  /** @param {DeliveryEntry} entry @param {ArchiveDeliveryPackage} packed @returns {Promise<DeliveryEntry | null>} */
  function packArchive(entry, packed) {
    return store.transact('readwrite',(records,finish)=>read(records.get(entry.key),current=>{
      if(entry.route.provider!=='archive-inbox'||!authorized(current,entry.route,false)){finish(null);return;}
      if(current.archivePackage){finish(current);return;}
      if(current.text!==entry.text||!packed.body.size){finish(null);return;}
      read(records.get(budgetKey),budget=>{
        const bytes=budget.bytes-current.bytes+packed.body.size;
        if(bytes>byteLimit){finish(null);return;}
        const next={...current,text:'',bytes:packed.body.size,archivePackage:packed};
        retainProof(records,current,{packed});
        records.put(next);
        records.put({...budget,bytes});
        finish(next);
      });
    }));
  }

  /** @param {DeliveryEntry} entry @param {string} receivedAt @param {object} [receipt] @returns {Promise<boolean>} */
  function acknowledgeArchive(entry, receivedAt, receipt) {
    return store.transact('readwrite',(records,finish)=>read(records.get(entry.key),current=>{
      if(entry.route.provider!=='archive-inbox'||!authorized(current,entry.route,false)||!entry.archivePackage||
         (current.proofKey&&!receipt)||
         current.archivePackage?.digest!==entry.archivePackage.digest){finish(false);return;}
      read(records.get(budgetKey),budget=>read(records.get(archiveReceiptKey(entry.route.destination)),previous=>{
        retainProof(records,current,{archiveAck:receipt});
        records.delete(entry.key);
        records.put({...budget,count:budget.count-1,bytes:budget.bytes-current.bytes});
        records.put({key:archiveReceiptKey(entry.route.destination),kind:'archive-inbox-last-receipt',
          at:previous?.at>receivedAt?previous.at:receivedAt});
        finish(true);
      }));
    }));
  }

  /** @param {DeliveryAuthority} authority @returns {Promise<{pending:number,bytes:number,oldest:string|null,lastReceipt:string|null,priorGrant:number}>} */
  function archiveStatus(authority) {
    const prefix=deliveryPrefix(authority);
    return store.transact('readonly',(records,finish)=>{
      let pending=0, bytes=0, priorGrant=0;
      /** @type {string | null} */
      let oldest=null;
      read(records.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff')),function scan(cursor){
        if(!cursor){
          read(records.get(archiveReceiptKey(authority.destination)),last=>finish({pending,bytes,oldest,priorGrant,lastReceipt:last?.at??null}));
          return;
        }
        if(authorized(cursor.value,authority,true)){
          pending++;
          if(cursor.value.route.generation!==authority.generation)priorGrant++;
          bytes+=cursor.value.bytes;
          if(oldest===null||cursor.value.at<oldest)oldest=cursor.value.at;
        }
        cursor.continue();
      });
    });
  }

  /** @param {string} destination @returns {Promise<number | null>} */
  function lastOrganizationAcknowledgement(destination) {
    return store.transact('readonly', (records, finish) =>
      read(records.get(acknowledgementKey(destination)), record => finish(acknowledgementTime(record))));
  }

  /** @param {DeliveryEntry} entry @param {number} [confirmedAt] @param {AbortSignal} [signal] @param {{id:string,fileId:string}} [receipt] @returns {Promise<number | null>} */
  function acknowledge(entry, confirmedAt, signal, receipt) {
    const key = entry.route.provider === 'organization-drive' && validAcknowledgementTime(confirmedAt)
      ? acknowledgementKey(entry.route.destination) : null;
    return store.transact('readwrite',(records,finish)=>{
      if (signal) {
        if (signal.aborted) {finish(null);return;}
        const tx = records.transaction;
        const cancel = () => {
          try { tx.abort(); } catch (error) { if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error; }
        };
        const cleanup = () => signal.removeEventListener('abort', cancel);
        signal.addEventListener('abort', cancel, {once: true});
        tx.addEventListener('complete', cleanup, {once: true});
        tx.addEventListener('abort', cleanup, {once: true});
      }
      read(records.get(entry.key),current=>{
        if(!current||current.kind!=='completion-delivery'){
          if(key)read(records.get(key), record => finish(acknowledgementTime(record)));
          else finish(null);
          return;
        }
        if(current.proofKey&&(!key||receipt?.id!==current.owner.revision||
          receipt?.fileId!==JSON.parse(current.route.destination)[5])){finish(null);return;}
        if(key&&(!authorized(current,entry.route,false)||current.text!==entry.text)){finish(null);return;}
        read(records.get(budgetKey),budget=>{
          if(key&&current.proofKey)retainProof(records,current,{summaryAck:{...receipt,confirmedAt}});
          records.delete(entry.key);
          records.put({key:budgetKey,kind:'completion-delivery-budget',
            count:Math.max(0,(budget?.count??0)-1),bytes:Math.max(0,(budget?.bytes??0)-current.bytes),
            lastEnqueueOrder:budget?.lastEnqueueOrder??0});
          if(!key||confirmedAt===undefined){finish(null);return;}
          // The destination already contains the organization, worker, drive and file IDs.
          read(records.get(key), record => {
            const at = Math.max(confirmedAt, acknowledgementTime(record) ?? 0);
            records.put({key, kind:'organization-drive-last-ack', at});
            finish(at);
          });
        });
      });
    });
  }

  /** @param {ReturnLocation} location @param {ReturnConfirmation} completion @param {DeliveryEntry[]} entries @returns {Promise<{enrolled: boolean, at: string}>} */
  async function saveReturn(location, completion, entries) {
    const {signature,...confirmation}=completion;
    const hash=await returnSignatureHash(signature);
    return store.transact('readwrite',(records,finish)=>{
      const key=returnKey(location);
      read(records.get(key),saved=>{
        if(saved?.hash===hash&&saved.outcome===confirmation.outcome){finish({enrolled:saved.enrolled===true,at:saved.at});return;}
        const org=entries.find(entry=>entry.route.provider==='organization-drive');
        if(org&&saved?.deliveryDestination===org.route.destination&&saved?.deliveryRevision){
          const event={...JSON.parse(org.text),previousRevision:saved.deliveryRevision};
          if(validOrganizationEvent(event,org.route.profile?.fileId)){
            org.text=JSON.stringify(event);
            org.bytes=bytes.encode(org.text).byteLength;
          }
        }
        writeCompletionDeliveries(records,entries,enrolled=>{
          if(!enrolled&&requiresDeliveryAdmission(entries)){finish({enrolled:false,at:confirmation.at});return;}
          records.put({kind:'return-completion-journal',key,hash,...confirmation,enrolled,
            ...(org?{deliveryDestination:org.route.destination,deliveryRevision:org.owner.revision}:{})});
          finish({enrolled,at:confirmation.at});
        });
      });
    });
  }

  /** @param {ReturnLocation} location @param {() => string} signatureFor @returns {Promise<ReturnConfirmation | null>} */
  async function recoverReturn(location, signatureFor) {
    const saved=await store.transact('readonly',(records,finish)=>read(records.get(returnKey(location)),finish));
    if(!saved||Date.parse(saved.at)<=Date.now()-returnRetention)return null;
    const signature=signatureFor();
    if(saved.hash!==await returnSignatureHash(signature))return null;
    const {receipt,batch,at,outcome}=saved;
    return {receipt,batch,at,outcome,signature};
  }

  return {next,acknowledge,lastOrganizationAcknowledgement,saveReturn,recoverReturn,packArchive,acknowledgeArchive,archiveStatus};
}

/** @param {Record<string, unknown>} entry */
export function isDeliveryState(entry) {
  return ['returns-recovery','returns-migration','return-reinspection-lineage','completion-delivery','completion-delivery-budget','return-completion-journal','organization-drive-last-ack','archive-inbox-last-receipt','physical-return-count'].includes(String(entry.kind));
}

/** @param {Record<string, unknown>} entry @param {number} now */
export function expiredReturnJournal(entry,now) {
  return entry.kind==='return-completion-journal'&&typeof entry.at==='string'&&Date.parse(entry.at)<=now-returnRetention;
}
