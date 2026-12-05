import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { completionDatabase, writeCompletionDeliveries } from '../../platform/completion-deliveries.js';
import { validPhysicalPublication } from './physical-publication.js';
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
      record.key !== scopedPhysicalCountKey(record.waybill, workspaceId) || !bounded(record.store, 512) ||
      !Number.isSafeInteger(record.revision) || record.revision < 1 ||
      !(record.finishedAt === null || date(record.finishedAt)) ||
      !Array.isArray(record.events) || record.events.length > 100000) return false;
  if (record.version === 2 && record.kind !== 'physical-return-count') return false;
  if (record.publication !== undefined && (record.version !== 2 || !validPhysicalPublication(record.publication))) return false;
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
  const readAll = source => source.transact('readonly', (store, finish) => {
    const entries = [], cursor = store.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    cursor.onsuccess = () => {
      if (!cursor.result) { finish(entries); return; }
      if (validPhysicalCount(cursor.result.value, workspaceId)) entries.push(cursor.result.value);
      cursor.result.continue();
    };
  });
  return {
    async read(key) {
      const record = await db.read(key) ?? (local ? await legacy.read(key) : null);
      if (record && !validPhysicalCount(record, workspaceId)) throw Error('Unsupported physical return record');
      return record;
    },
    async save(record, expected, entries = []) {
      if (record.workspaceId !== undefined && record.workspaceId !== workspaceId) throw Error('Invalid physical count workspace');
      const entry = {...record, kind:'physical-return-count', version:2, workspaceId, revision:(expected ?? 0) + 1};
      if (!validPhysicalCount(entry, workspaceId)) throw Error('Invalid physical return record');
      const previous = local && expected !== null ? await legacy.read(entry.key) : null;
      const baseline = validPhysicalCount(previous,workspaceId) ? previous : null;
      return db.transact('readwrite',(store,finish)=>{
        const request=store.get(entry.key);
        request.onsuccess=()=>{
          if ((request.result?.revision ?? baseline?.revision ?? null) !== expected) {finish('conflict');return;}
          writeCompletionDeliveries(store,entries,enrolled=>{
            if (!enrolled) {finish('capacity');return;}
            store.put(entry);finish('saved');
          });
        };
      });
    },
    async list() {
      const current = await readAll(db);
      if (!local) return current;
      const previous = new Map((await readAll(legacy)).map(record=>[record.key,record]));
      for (const record of current) previous.set(record.key,record);
      return [...previous.values()];
    },
  };
}
