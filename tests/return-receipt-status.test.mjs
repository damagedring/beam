import assert from 'node:assert/strict';
import { test } from 'node:test';
import { key } from '../src/domain/reconcile.js';
import { createReferenceRowAdapter } from '../src/import/return-reference-rows.js';
import { MappingCore } from '../src/import/mapping/profiles.js';
import {
  isPostedReturnReceipt, normalizeReturnReceiptStatus, optionalReturnReceiptStatusColumn,
} from '../src/domain/return-receipt-status.js';

const columns = { receipt: 0, barcode: 1, qty: 2 };
const table = createReferenceRowAdapter({ contactRecord: () => undefined });

test('only explicit fully received values count as receipt-posted', () => {
  for (const value of [' received ', 'ＦＵＬＬＹ　ＲＥＣＥＩＶＥＤ', ' 입고  확정 ', '전산 입고 완료']) {
    assert.equal(normalizeReturnReceiptStatus(value), 'posted');
  }
  for (const value of ['', 'partial', 'Not received', 'inspection complete', '입고 예정', '부분 입고 완료', true, 'Y', '1', 'posted', null]) {
    assert.equal(normalizeReturnReceiptStatus(value), '');
  }
});

test('optional status mapping honors explicit and exact unique role-specific columns', () => {
  const header = ['ASN', 'Barcode', 'Qty', '전산 입고 상태'];
  assert.equal(optionalReturnReceiptStatusColumn(header, columns), 3);
  assert.equal(optionalReturnReceiptStatusColumn([...header, 'Goods Receipt Status'], columns), undefined);
  assert.equal(optionalReturnReceiptStatusColumn([...header.slice(0, 3), 'ASN Status'], columns), undefined);
  assert.equal(optionalReturnReceiptStatusColumn([...header.slice(0, 3), 'Expected Inventory Status'], columns), undefined);
  assert.equal(optionalReturnReceiptStatusColumn(header, { ...columns, memo: 3 }), undefined);
  const headers = [...header, 'custom warehouse column'];
  const profile = MappingCore.makeProfile('raw', 'Return Orders', [headers], { headerRow: 0, columns: { ...columns, returnReceiptStatus: 4 } });
  assert.equal(profile.headerNames.returnReceiptStatus, 'custom warehouse column');
  assert.equal(optionalReturnReceiptStatusColumn(headers, MappingCore.knownColumns(profile, headers).columns), 4);
});

test('only orders with evidence on every imported line are hidden', () => {
  const raw = table('raw', [
    ['ASN', 'Barcode', 'Qty', 'Receipt Posting Status'],
    ['A', '0123', '1', 'RECEIVED'], ['A', '4567', '1', '입고확정'],
    ['B', '2345', '1', 'RECEIVED'], ['B', '3456', '1', ''],
    ['C', '3456', '5', 'Partially received'], ['D', '7890', '3', 'client-packed'],
  ], { headerRow: 0, columns });
  const get = id => raw.filter(row => row.receipt === id);
  assert.equal(isPostedReturnReceipt(get('A')), true);
  assert.equal(isPostedReturnReceipt(get('B')), false);
  assert.equal(isPostedReturnReceipt(get('C')), false);
  assert.equal(isPostedReturnReceipt(get('D')), false);
  assert.equal(isPostedReturnReceipt([]), false);
  assert.deepEqual(raw.map(row => row.qty), [1, 1, 1, 1, 5, 3]);
  assert.equal(raw.at(-1).returnReceiptStatus, undefined);
});

test('XLSX projects a recognized status column and discards formulas and errors as unknown', async () => {
  const { readWorkbook } = await import('../src/import/workbook.js');
  const { zip } = await import('./fixtures/scan-workload.mjs');
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const packageNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const relationNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const cell = (column, number, value) => `<c r="${column}${number}" t="inlineStr"><is><t>${value}</t></is></c>`;
  const line = (number, status) => `<row r="${number}">${cell('A', number, 'ASN-'+number)}${cell('B', number, '0123')}<c r="C${number}"><v>1</v></c>${status}</row>`;
  const rows = Array.from({ length: 110 }, (_,i) => {
    const n = i + 2;
    return line(n, n === 110 ? '<c r="D110" t="str"><f>1</f><v>RECEIVED</v></c>' :
      n === 111 ? '<c r="D111" t="e"><v>#N/A</v></c>' : cell('D', n, 'Receipt Posted'));
  });
  const bytes = zip({
    'xl/workbook.xml': '<workbook/>',
    'xl/_rels/workbook.xml.rels': '<relationships/>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}"><sheetData>
      <row r="1">${[['A','ASN'], ['B','Barcode'], ['C','Qty'], ['D','Receipt Status']].map(([l,v]) => cell(l, 1, v)).join('')}</row>
      ${rows.join('')}</sheetData></worksheet>`,
  });
  const sheet = {
    namespaceURI: ns,
    getAttribute: name => name === 'name' ? 'Return Orders' : null,
    getAttributeNS: (uri, name) => uri === relationNs && name === 'id' ? 'r1' : null,
  };
  const relation = {
    namespaceURI: packageNs,
    getAttribute: name => ({ Id:'r1', Target:'worksheets/sheet1.xml' })[name] ?? null,
  };
  class MetadataParser {
    parseFromString(xml) {
      return { doctype: null, getElementsByTagNameNS: (_ns, name) =>
        xml.includes('<workbook') && name === 'sheet' ? [sheet] :
          xml.includes('<relationships') && name === 'Relationship' ? [relation] : [] };
    }
  }
  const result = await readWorkbook(new File([bytes], 'returns.xlsx'), 'raw', null, {
    selectSheets: () => [{kind:'raw', sheetIndex:0}],
    selectColumns: () => ({headerRow:0, columns}),
  }, {
    Engine: { identifierValue: value=>value, quantityValue: value=>Number(value), key, table },
    MappingCore, MetadataParser,
  });
  assert.equal(result.raw.length, 110);
  assert.equal(result.raw[0].returnReceiptStatus, 'posted');
  assert.equal(result.raw.at(-3).returnReceiptStatus, 'posted');
  assert.equal(result.raw.at(-2).returnReceiptStatus, undefined);
  assert.equal(result.raw.at(-1).returnReceiptStatus, undefined);
});
