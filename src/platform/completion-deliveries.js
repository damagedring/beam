// @ts-check
import { createIndexedRecoveryStore } from './indexed-recovery.js';

import { validOrganizationEvent } from './organization-history.js';

/** @typedef {'google' | 'onedrive' | 'organization' | 'organization-drive'} DeliveryProvider */
/** @typedef {'return' | 'outbound' | 'inventory'} DeliveryWorkflow */
/** @typedef {{fileId: string, revision: string}} OrganizationProfileIdentity */
/** @typedef {{identity: OrganizationProfileIdentity, destination: string | null}} OrganizationAdmission */
/** @typedef {{provider: DeliveryProvider, destination: string, generation: string, profile?: OrganizationProfileIdentity}} DeliveryAuthority */
/** @typedef {{workspaceId: string, workflow: DeliveryWorkflow, runId: string, revision: string}} DeliveryOwner */
/** @typedef {{kind: 'completion-delivery', version: 1, key: string, route: DeliveryAuthority, owner: DeliveryOwner, at: string, text: string, bytes: number}} DeliveryEntry */
/** @typedef {{workspaceId: string, runId: string, receipt: string}} ReturnLocation */
/** @typedef {{receipt: string, batch: string, signature: string, at: string, outcome: string}} ReturnConfirmation */
/** @typedef {{transact: <Result>(mode: 'readonly' | 'readwrite', run: (store: IDBObjectStore, finish: (value: Result) => void) => void) => Promise<Result>}} DeliveryStorage */

export const completionDatabase = 'beam-inspection-completions';
const budgetKey=JSON.stringify(['completion-delivery-budget']);
/** @param {string} destination */
const acknowledgementKey = destination => JSON.stringify(['organization-drive-last-ack', destination]);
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
export const requiresDeliveryAdmission = entries => entries.some(entry=>entry.route.provider==='organization-drive');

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
    for(const entry of entries)records.add(entry);
    records.put({key:budgetKey,kind:'completion-delivery-budget',count:count+entries.length,bytes:previousBytes+additional});
    finish(true);
  });
}

/** @param {ReturnLocation} location */
const returnKey = location => JSON.stringify(['return-completion-journal',location.workspaceId,location.runId,location.receipt]);

/** @param {string} signature */
export async function returnSignatureHash(signature) {
  const digest=await crypto.subtle.digest('SHA-256',bytes.encode(signature));
  return Array.from(new Uint8Array(digest),number=>number.toString(16).padStart(2,'0')).join('');
}

/** @param {DeliveryStorage} [store] */
export function createCompletionDeliveryStore(store = createIndexedRecoveryStore(undefined,completionDatabase)) {
  /** @param {DeliveryAuthority} authority @param {boolean} [previous] @returns {Promise<DeliveryEntry | null>} */
  function next(authority, previous=false) {
    const start=JSON.stringify(['completion-delivery',authority.provider,authority.destination]).slice(0,-1)+',';
    return store.transact('readonly',(records,finish)=>{
      const request=records.openCursor(IDBKeyRange.bound(start,start+'\uffff'));
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor){finish(null);return;}
        if(authorized(cursor.value,authority,previous)){finish(cursor.value);return;}
        cursor.continue();
      };
    });
  }

  /** @param {string} destination @returns {Promise<number | null>} */
  function lastOrganizationAcknowledgement(destination) {
    return store.transact('readonly', (records, finish) =>
      read(records.get(acknowledgementKey(destination)), record => finish(acknowledgementTime(record))));
  }

  /** @param {DeliveryEntry} entry @param {number} [confirmedAt] @returns {Promise<number | null>} */
  function acknowledge(entry, confirmedAt) {
    const key = entry.route.provider === 'organization-drive' && validAcknowledgementTime(confirmedAt)
      ? acknowledgementKey(entry.route.destination) : null;
    return store.transact('readwrite',(records,finish)=>{
      read(records.get(entry.key),current=>{
        if(!current||current.kind!=='completion-delivery'){
          if(key)read(records.get(key), record => finish(acknowledgementTime(record)));
          else finish(null);
          return;
        }
        if(key&&!authorized(current,entry.route,true)){finish(null);return;}
        read(records.get(budgetKey),budget=>{
          records.delete(entry.key);
          records.put({key:budgetKey,kind:'completion-delivery-budget',
            count:Math.max(0,budget.count-1),bytes:Math.max(0,budget.bytes-current.bytes)});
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
          if(!enrolled&&org){finish({enrolled:false,at:confirmation.at});return;}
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

  return {next,acknowledge,lastOrganizationAcknowledgement,saveReturn,recoverReturn};
}

/** @param {Record<string, unknown>} entry */
export function isDeliveryState(entry) {
  return ['completion-delivery','completion-delivery-budget','return-completion-journal','organization-drive-last-ack'].includes(String(entry.kind));
}

/** @param {Record<string, unknown>} entry @param {number} now */
export function expiredReturnJournal(entry,now) {
  return entry.kind==='return-completion-journal'&&typeof entry.at==='string'&&Date.parse(entry.at)<=now-returnRetention;
}
