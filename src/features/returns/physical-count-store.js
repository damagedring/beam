import {validEntryValues} from '../../domain/legacy-return-limits.js';
import {validLegacyReference} from './physical-legacy-comparison.js';
import { createScopedHistoryDirectory } from './scoped-history-directory.js';
import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { completionDatabase, writeCompletionDeliveries } from '../../platform/completion-deliveries.js';
import { validPhysicalPublication } from './physical-publication.js';
import { createPhysicalAttempts, physicalAttemptBase } from './physical-attempts.js';
import { physicalCountKey, physicalGrade, physicalWaybill } from './physical-count-model.js';

const bounded = (value, size) => typeof value === 'string' && value.length > 0 && value.length <= size;
const date = value => bounded(value, 40) && Number.isFinite(Date.parse(value));
const conditions = new Set(['SELLABLE', 'NON_SELLABLE']);

export function scopedPhysicalCountKey(waybill, workspaceId = defaultInspectionWorkspace) {
  if (!bounded(workspaceId, 600)) throw Error('Invalid physical count workspace');
  return workspaceId === defaultInspectionWorkspace ? physicalCountKey(waybill) :
    'physical-return-v2:' + JSON.stringify([workspaceId, waybill]);
}

export function validPhysicalCount(record, workspaceId = defaultInspectionWorkspace) {
  if (!record || !(record.version === 2 && record.workspaceId === workspaceId ||
      record.version === 1 && workspaceId === defaultInspectionWorkspace && record.workspaceId === undefined)) return false;
  if (!record.waybill || record.waybill !== physicalWaybill(record.waybill) ||
      !bounded(record.store, 512) ||
      !Number.isSafeInteger(record.revision) || record.revision < 1 ||
      !(record.finishedAt === null || date(record.finishedAt)) ||
      !Array.isArray(record.events) || record.events.length > 100000) return false;
  const base=scopedPhysicalCountKey(record.waybill,workspaceId);
  if(record.key!==base&&!(record.version===2&&physicalAttemptBase(record.key)===base&&record.predecessor!==record.key&&
    (record.predecessor===base||physicalAttemptBase(record.predecessor)===base)))return false;
  if(record.key===base&&record.predecessor!==undefined)return false;
  if (record.version === 2 && record.kind !== 'physical-return-count') return false;
  if (record.publication !== undefined && (record.version !== 2 || !validPhysicalPublication(record.publication))) return false;
  if (record.archiveDelivery !== undefined && (!record.publication ||
      !bounded(record.archiveDelivery?.destination, 2048) || !/^[a-f0-9]{64}$/.test(record.archiveDelivery?.generation))) return false;
  if (record.legacyReference!==undefined&&!validLegacyReference(record.legacyReference))return false;

  if(record.fieldInspection!==undefined&&(record.fieldInspection!==true||record.version!==2))return false;
  if(record.untracked!==undefined&&(record.untracked!==true||!record.fieldInspection||!/^LOCAL[0-9A-F]{32}$/i.test(record.waybill)))return false;
  if(record.operatorName!==undefined&&(!record.fieldInspection||!bounded(record.operatorName,80)||
    !record.operatorName.isWellFormed()||record.operatorName!==record.operatorName.trim()||/[\u0000-\u001f\u007f]/u.test(record.operatorName)))return false;
  if(record.referenceKey!==undefined&&(!record.fieldInspection||!record.legacyReference||typeof record.referenceKey!=='string'||!(/^[0-9a-f-]{36}$/i.test(record.referenceKey))))return false;
  if(record.legacyCodes!==undefined){
    if(!record.fieldInspection||!record.legacyReference||!Array.isArray(record.legacyCodes)||record.legacyCodes.length>3000)return false;
    const skus=new Set(record.legacyReference.rows.map(row=>row.sku)),seen=new Set();
    for(const pair of record.legacyCodes){
      if(!Array.isArray(pair)||pair.length!==2) return false;
      const [code,sku]=pair;
      if(!bounded(code,160)||code!==code.trim()||!code.isWellFormed()||/[\u0000-\u001f\u007f]/u.test(code)||
        !skus.has(sku)||skus.has(code)&&code!==sku||seen.has(code))return false;
      seen.add(code);
    }
  }
  const sheets = record.gradeSheets ?? [];
  if (!Array.isArray(sheets) || sheets.length > 500) return false;
  const grades = new Set();
  for (const sheet of sheets) {
    if (!sheet?.code || sheet.code !== physicalGrade(sheet.code) || !conditions.has(sheet.condition) || grades.has(sheet.code)) return false;
    grades.add(sheet.code);
  }
  const ids = new Set();
  let total = 0;
  for (const e of record.events) {
    if(!validEntryValues(e?.entries))return false;
    if (!bounded(e?.id, 256) || ids.has(e.id) || !bounded(e.code, 160) ||
        typeof e.sku !== 'string' || e.sku.length > 160 || typeof e.grade !== 'string' || e.grade !== physicalGrade(e.grade) ||
        !Number.isSafeInteger(e.qty) || e.qty < 1 || !date(e.at) ||
        !(e.source === undefined || bounded(e.source, 256))) return false;
    if (record.finishedAt !== null && (!e.sku || !e.grade)) return false;
    total += e.qty;
    if (!Number.isSafeInteger(total)) return false;
    ids.add(e.id);
  }
  return record.finishedAt === null || total > 0;
}

export function createPhysicalCountStore(workspaceId = defaultInspectionWorkspace, getIndexedDB) {
  const db = createIndexedRecoveryStore(getIndexedDB, completionDatabase);
  const legacy = createIndexedRecoveryStore(getIndexedDB, 'beam-physical-returns');
  const local = workspaceId === defaultInspectionWorkspace;
  const prefix = local ? 'physical-return-v1:' :
    'physical-return-v2:' + JSON.stringify([workspaceId]).slice(0,-1) + ',';
  const directoryOf = storage => createScopedHistoryDirectory({
    db: storage, namespace:'physical-returns', workspace:workspaceId, rawPrefix:prefix,
    summarize:r=>({id:r.key,waybill:r.waybill,store:r.store,revision:r.revision,finishedAt:r.finishedAt,...(r.fieldInspection?{fieldInspection:true}:{}),...(r.untracked?{untracked:true}:{}),
      ...(r.legacyReference?.order?{referenceOrder:r.legacyReference.order}:{}),
      ...(!r.finishedAt?{quantity:r.events.reduce((sum,event)=>sum+event.qty,0)}:{}),
      ...(!r.finishedAt&&r.publication?{binding:{destination:r.publication.route.destination,profile:r.publication.route.profile}}:{}),
      updatedAt:r.events.at(-1)?.at ?? r.finishedAt ?? '1970-01-01T00:00:00.000Z'}),
    validate:r=>validPhysicalCount(r,workspaceId),
  });
  const directory = directoryOf(db), legacyDirectory = directoryOf(legacy);
  const attempts=createPhysicalAttempts({db,legacy,local,workspace:workspaceId,baseKey:scopedPhysicalCountKey,
    valid:r=>validPhysicalCount(r,workspaceId),putOriginal:directory.put,deliver:writeCompletionDeliveries});
  async function* metadata(port, after, matches) {
    do {
      const result=await port.page({after,limit:40,matches});
      yield* result.rows;
      after=result.next;
    } while(after!==null);
  }
  async function page({after=null,limit=40,matches=()=>true}={}) {
    if(!local)return directory.page({after,limit,matches});
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid blind history page');
    const current=metadata(directory,after,matches), previous=metadata(legacyDirectory,after,matches);
    let [a,b]=await Promise.all([current.next(),previous.next()]);
    const rows=[];
    try{
      while(!a.done||!b.done){
        if(b.done||(!a.done&&a.value.key>=b.value.key)){
          rows.push(a.value);a=await current.next();
        }else{
          if(!await directory.has(b.value.id))rows.push(b.value);
          b=await previous.next();
        }
        if(rows.length>limit){rows.pop();return {rows,next:rows.at(-1).key};}
      }
      return {rows,next:null};
    }finally{await Promise.all([current.return(),previous.return()]);}
  }
  async function summaries(matches=()=>true) {
    const rows=[];
    let after=null;
    do {
      const next=await page({after,matches});
      rows.push(...next.rows);after=next.next;
    }while(after!==null);
    return rows;
  }
  async function read(key,expectedRevision) {
    const attempt=physicalAttemptBase(key),record=attempt?await db.read(key):await attempts.read(key);
    if(record&&!validPhysicalCount(record,workspaceId))throw Error('Unsupported physical return record');
    if(record?.key===key&&!attempt&&expectedRevision!==undefined&&expectedRevision!==record.revision)
      await (await db.read(key)?directory:legacyDirectory).repair(key);
    return record;
  }
  async function list(matches=()=>true,isCurrent=()=>true){
    const output=[];
    let after=null;
    do{
      const result=await page({after,matches});
      for(const entry of result.rows){
        if(!isCurrent())return [];
        const record=await read(entry.id,entry.revision);
        if(record&&matches(record))output.push(record);
      }
      after=result.next;
      if(after!==null)await new Promise(resolve=>setTimeout(resolve,0));
    }while(after!==null);
    return output;
  }
  return {
    read, summaries, list, page, openCorrection:attempts.open, resumeCorrection:attempts.resume, history:attempts.history, hasCorrection:attempts.hasDraft,
    correctionPage:options=>attempts.pageDrafts({...options,rawPrefix:prefix}), readCorrectionDraft:attempts.readDraft,
    async readPortableSelection({key,waybill,revision,historical=false}) {
      if(!waybill||waybill!==physicalWaybill(waybill)||!Number.isSafeInteger(revision)||revision<1||
        typeof historical!=='boolean')return {status:'unsupported'};
      const base=scopedPhysicalCountKey(waybill,workspaceId);
      if(key!==base&&physicalAttemptBase(key)!==base)return {status:'unsupported'};
      return attempts.portable({base,key,revision,historical});
    },
    async save(record, expected, entries = [], current=()=>true) {
      if (record.workspaceId !== undefined && record.workspaceId !== workspaceId) throw Error('Invalid physical count workspace');
      const entry = {...record, kind:'physical-return-count', version:2, workspaceId, revision:(expected ?? 0) + 1};
      if (!validPhysicalCount(entry, workspaceId)) throw Error('Invalid physical return record');
      if(physicalAttemptBase(entry.key))return attempts.save(entry,expected,entries);
      const previous = local && expected !== null ? await legacy.read(entry.key) : null;
      const baseline = validPhysicalCount(previous,workspaceId) ? previous : null;
      return db.transact('readwrite',(store,finish)=>{
        const request=store.get(entry.key);
        request.onsuccess=()=>{
          if (!current()||(request.result??baseline)?.finishedAt || (request.result?.revision ?? baseline?.revision ?? null) !== expected) {finish('conflict');return;}
          writeCompletionDeliveries(store,entries,enrolled=>{
            if (!enrolled) {finish('capacity');return;}
            if (!current()) {store.transaction.abort();return;}
            try {
              store.put(entry);directory.put(store,entry,request.result);finish('saved');
            } catch {
              try { store.transaction.abort(); } catch { /* Already rejected. */ }
            }
          });
        };
      });
    },
  };
}
