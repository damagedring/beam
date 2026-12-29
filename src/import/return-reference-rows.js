import {sourceCapture,sourceFromRow} from '../domain/source-projection.js';
import { normalizeExpectedInventoryStatus } from '../domain/expected-inventory-status.js';
import { normalizeReturnReceiptStatus, optionalReturnReceiptStatusColumn } from '../domain/return-receipt-status.js';
import { optionalBrandColumn } from '../domain/product-identity.js';
import { key } from '../domain/reconcile.js';
import { identifierValue, quantityValue, rawReturnDay } from './cell-values.js';
import { MappingCore, returnChannelExact, returnChannelKey, returnChannelValues } from './mapping/profiles.js';

const text = value => String(value ?? '').trim();
const identifiers = new Set(['receipt', 'external', 'barcode', 'sku', 'returnTracking', 'originalTracking', 'returnReasonCode', 'storeCode']);
export const headerKey = value => value == null ? '' : String(value);
export const headerIndex = (_kind, _rows, mapping) => Number.isInteger(mapping?.headerRow) ? mapping.headerRow : -1;

function channelReader(kind, columns, mapping) {
  if (kind !== 'raw' || !Object.hasOwn(columns, 'returnChannel')) return null;
  const selected = returnChannelValues(mapping.returnChannelValues) || { b2b: 'B2B', b2c: 'B2C' };
  const channels = new Map(['b2b', 'b2c'].flatMap(mode => [].concat(selected[mode]).map(code => [code, mode])));
  const normalize = selected.exact ? returnChannelExact : returnChannelKey;
  return value => {
    const code = normalize(value);
    return code ? channels.get(code) || 'unknown' : '';
  };
}

function checkQuantities(records) {
  if (!Number.isSafeInteger(records.reduce((total, row) => total + row.qty, 0))) {
    throw Error('총 예정 수량이 너무 큽니다.');
  }
  const totals = new Map();
  for (const row of records) {
    const scope = JSON.stringify([row.receipt, key(row)]);
    const total = (totals.get(scope) || 0) + row.qty;
    if (!Number.isSafeInteger(total)) throw Error('합산 예정 수량이 너무 큽니다.');
    totals.set(scope, total);
  }
}

export function createReferenceRowAdapter(phoneOrders) {
  return function table(kind, rows, mapping) {
    if (kind === 'phoneOrders') return phoneOrders.table('orders', rows, mapping);
    const index = mapping?.headerRow;
    if (!Array.isArray(rows) || !Number.isInteger(index) || index < 0 || index >= rows.length) {
      throw Error('제목 행과 열 연결을 먼저 선택하세요.');
    }
    const columns = MappingCore.validateColumns(kind, rows[index], mapping.columns);
    const brandColumn = kind === 'raw' || kind === 'sku' ? optionalBrandColumn(rows[index], columns) : undefined;
    const receiptStatusColumn = kind === 'raw' ? optionalReturnReceiptStatusColumn(rows[index], columns) : undefined;
    const channel = channelReader(kind, columns, mapping);
    const originalSource=kind==='raw'?sourceCapture(rows[index],columns):null;
    const records = [], phoneRecords = [], customerNames = Object.create(null);
    const summary = { missingIdentifier: 0, missingLocation: 0, skuOnly: 0 };
    for (let i = index + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row.some(text)) continue;
      const get = field => identifiers.has(field) ? identifierValue(row[columns[field]]) : text(row[columns[field]]);
      const barcode = get('barcode'), sku = get('sku'), brand = brandColumn === undefined ? '' : text(row[brandColumn]);
      const intakeItemType = get('intakeItemType'), name = get('name');
      if (kind === 'raw') {
        const receipt = get('receipt');
        let qty;
        try {
          qty = quantityValue(row[columns.qty]);
        } catch (error) {
          throw Error((i + 1) + '행: ' + error.message);
        }
        if (!receipt) throw Error(`${i + 1}행: 주문 식별자가 비어 있습니다.`);
        const customerName = get('customerName');
        try {
          const lookup = phoneOrders.contactRecord(receipt, {
            customerName, phone: row[columns.customerPhone], address: get('customerAddress'),
            originalTracking: get('originalTracking'),
          });
          if (lookup) phoneRecords.push(lookup);
        } catch (error) {
          throw Error((i + 1) + '행: ' + error.message);
        }
        if (customerName) {
          if (customerName.length > 4096) throw Error(`${i + 1}행: 고객명은 4096자 이하여야 합니다.`);
          (customerNames[receipt] ??= new Set()).add(customerName);
        }
        const expectedInventoryStatus = normalizeExpectedInventoryStatus(get('expectedInventoryStatus'));
        const returnReceiptStatus = normalizeReturnReceiptStatus(row[receiptStatusColumn]);
        const date = get('date'), returnReason = get('returnReason'), returnReasonCode = get('returnReasonCode'), storeCode = get('storeCode');
        records.push(sourceFromRow(row,{
          receipt, barcode, sku, name,
          ...(intakeItemType ? { intakeItemType } : {}),
          ...(returnReceiptStatus ? { returnReceiptStatus } : {}),
          ...(expectedInventoryStatus ? { expectedInventoryStatus } : {}),
          ...(returnReason ? { returnReason } : {}),
          ...(returnReasonCode ? { returnReasonCode } : {}),
          ...(storeCode ? { storeCode } : {}),
          ...(brand ? { brand } : {}),
          qty, seller: get('seller') || get('company'), company: get('company'), address: get('address'),
          external: get('external'), returnTracking: get('returnTracking'), memo: get('memo'),
          ...(date ? { date: rawReturnDay(date) } : {}),
          ...(channel ? { returnChannel: channel(get('returnChannel')) } : {}),
          ...(!barcode && !sku ? { unresolvedId: 'row-' + (i + 1) } : {}),
        },originalSource,i+1));
      } else if (kind === 'sku') {
        if (!barcode && !sku) throw Error(`${i + 1}행: 상품 식별 정보가 비어 있습니다.`);
        const unitsPerCase = get('unitsPerCase');
        records.push({ barcode, sku, name, ...(intakeItemType ? { intakeItemType } : {}),
          ...(brand ? { brand } : {}), ...(unitsPerCase ? { unitsPerCase } : {}) });
      } else {
        const loc = get('loc');
        if (!barcode && !sku) { summary.missingIdentifier++; continue; }
        if (!loc) { summary.missingLocation++; continue; }
        if (!barcode) summary.skuOnly++;
        records.push({ barcode, sku, loc, locationType: get('locationType'), zone: get('zone'),
          putawayZone: get('putawayZone'), warehouse: get('warehouse') });
      }
    }
    if (kind === 'raw') {
      checkQuantities(records);
      Object.defineProperties(records, {
        returnOrderLayout: { value: {header:Array.from(rows[index],headerKey),columns:{...columns}} },
        customerNames: { value: Object.fromEntries(Object.entries(customerNames).map(([id, names]) => [id, [...names]])), configurable: true },
        phoneRecords: { value: phoneRecords, configurable: true },
      });
    }
    if (kind === 'loc') Object.defineProperty(records, 'importSummary', { value: summary });
    return records;
  };
}
