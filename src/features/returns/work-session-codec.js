import {validEntryValues} from '../../domain/legacy-return-limits.js';
import {validReturnBoxCollections} from './box-collection-record.js';
import { eventCode, getIndex, invalidate, reconcile, units } from '../../domain/reconcile.js';
import { MappingCore } from '../../import/mapping/profiles.js';

import {validWorkDetails} from './work-details.js';

const outcomes = new Set(['accepted', 'excess', 'unknown', 'conflict', 'held']);
const dataKinds = ['raw', 'sku', 'loc'];

function validEvent(event) {
  if (!event || !validEntryValues(event.entries) ||
      (event.grade!==undefined&&(typeof event.grade!=='string'||event.grade.length>40)) || (event.scanOutcome !== undefined && !outcomes.has(event.scanOutcome))) return false;
  const code = eventCode(event), quantity = units(event);
  return typeof code === 'string' && !!code.trim() && Number.isFinite(Date.parse(event.at)) &&
    Number.isSafeInteger(quantity) && quantity > 0;
}

function assignedEvent(event) {
  return validEvent(event) && typeof event.receipt === 'string' && !!event.receipt.trim();
}

function validConfirmation(entry) {
  return entry && !Object.prototype.propertyIsEnumerable.call(entry,'archive') && typeof entry.receipt === 'string' && !!entry.receipt &&
    typeof entry.batch === 'string' && typeof entry.signature === 'string' &&
    (entry.originalBatch === undefined || (typeof entry.originalBatch === 'string' && !!entry.originalBatch &&
      entry.originalBatch !== entry.batch && entry.signature.startsWith('v2:sha256-chunks:'))) &&
    (entry.outcome === undefined || ['matched', 'difference'].includes(entry.outcome)) &&
    Number.isFinite(Date.parse(entry.at));
}

function validAudit(entry) {
  return entry && typeof entry.id === 'string' && Number.isFinite(Date.parse(entry.at)) &&
    typeof entry.action === 'string' && Array.isArray(entry.events) && entry.events.every(validEvent);
}

function optionalList(value, accepts) {
  return value === undefined || Array.isArray(value) && value.every(accepts);
}

export function validateReturnsWorkSession(session, { preserveIndex = false } = {}) {
  if (session?.searchMode !== undefined && !['b2b', 'b2c'].includes(session.searchMode)) {
    throw Error('검색 방식 설정이 올바르지 않습니다.');
  }
  if(session&&!validWorkDetails(session))throw Error('작업 이름 또는 실물 반송장번호가 올바르지 않습니다.');
  const data = session?.data;
  if (session?.version !== 1 || !data || !Array.isArray(session.scans) ||
      !dataKinds.every(kind => Array.isArray(data[kind]))) {
    throw Error('지원하지 않는 작업파일입니다.');
  }
  MappingCore.checkedCustomerNames(session.customerNames, data.raw);
  if (data.raw.some(row => !row || typeof row.receipt !== 'string' || !row.receipt.trim() ||
      typeof row.barcode !== 'string' || !Number.isSafeInteger(row.qty) || row.qty < 0)) {
    throw Error('예정 데이터가 올바르지 않습니다.');
  }
  for (const kind of ['sku', 'loc']) {
    if (data[kind].some(row => !row || typeof row.barcode !== 'string')) {
      throw Error('기준 데이터가 올바르지 않습니다.');
    }
  }
  if (!validReturnBoxCollections(session.boxCollections,session.currentBatch)) throw Error('박스 모으기 기록이 올바르지 않습니다.');
  if (!session.scans.every(assignedEvent)) throw Error('검수 기록이 올바르지 않습니다.');
  if (!optionalList(session.confirmations, validConfirmation)) throw Error('검수 확인 기록이 올바르지 않습니다.');
  if (session.pending !== undefined && !Array.isArray(session.pending)) throw Error('보류 스캔 형식이 올바르지 않습니다.');
  if (!optionalList(session.pending, validEvent)) throw Error('보류 기록이 올바르지 않습니다.');
  if (!optionalList(session.archivedScans, event => validEvent(event) && typeof event.receipt === 'string' && !!event.receipt)) {
    throw Error('이전 작업 검수 기록이 올바르지 않습니다.');
  }
  if (!optionalList(session.archivedPending, validEvent)) throw Error('이전 작업 보류 기록이 올바르지 않습니다.');
  if (session.audit !== undefined && !Array.isArray(session.audit)) throw Error('이력 형식이 올바르지 않습니다.');
  if (!optionalList(session.audit, validAudit)) throw Error('이력 사건이 올바르지 않습니다.');
  for (const kind of dataKinds) {
    for (const row of data[kind]) {
      if (Object.entries(row).some(([field, value]) => field !== 'qty' && typeof value !== 'string')) {
        throw Error('셀 값은 텍스트여야 합니다.');
      }
    }
  }
  const selection = session.storeSelection;
  if (selection !== undefined && (!selection || typeof selection !== 'object' || Array.isArray(selection) ||
      !['name', 'company', 'address'].every(field => typeof selection[field] === 'string') ||
      !selection.name.trim() || session.store !== selection.name)) {
    throw Error('매장 선택 정보가 올바르지 않습니다.');
  }
  const sources = session.sources;
  if (sources !== undefined && (!sources || typeof sources !== 'object' || Array.isArray(sources))) {
    throw Error('출처 형식이 올바르지 않습니다.');
  }
  if (session.receiptLocked !== undefined && (typeof session.receiptLocked !== 'boolean' || (session.receiptLocked && !session.receipt))) {
    throw Error('검수 대상 고정 상태가 올바르지 않습니다.');
  }
  if (session.availabilityEnabled !== undefined && typeof session.availabilityEnabled !== 'boolean') {
    throw Error('피킹 위치 안내 설정이 올바르지 않습니다.');
  }
  if (session.autoPaused !== undefined && typeof session.autoPaused !== 'boolean') {
    throw Error('자동 연결 상태가 올바르지 않습니다.');
  }
  const events = [...session.scans, ...(session.pending || []), ...(session.archivedPending || []), ...(session.archivedScans || [])];
  for (const event of events) {
    if (event.holdForStore !== undefined && (typeof event.holdForStore !== 'string' || typeof event.holdOrigin !== 'string')) {
      throw Error('보류 배정 정보가 올바르지 않습니다.');
    }
    if (event.allocationConfirmed !== undefined && typeof event.allocationConfirmed !== 'boolean') {
      throw Error('배정 상태가 올바르지 않습니다.');
    }
  }
  if (events.some(event => event.batch !== undefined && typeof event.batch !== 'string')) {
    throw Error('묶음 식별자가 올바르지 않습니다.');
  }
  if (['receipt', 'store', 'currentBatch', 'assignment'].some(field => session[field] !== undefined && typeof session[field] !== 'string')) {
    throw Error('조회 조건이 올바르지 않습니다.');
  }
  if (!Number.isSafeInteger(events.reduce((total, event) => total + units(event), 0)) ||
      !Number.isSafeInteger(data.raw.reduce((total, row) => total + row.qty, 0))) {
    throw Error('총 수량이 너무 큽니다.');
  }
  if (!preserveIndex) invalidate(data);
  for (const receipt of getIndex(data).rawByReceipt.keys()) reconcile(data, receipt, []);
  return session;
}
