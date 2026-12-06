import assert from 'node:assert/strict';
import {test} from 'node:test';
import {delimitedLimits, parseDelimited} from '../src/import/delimited.js';

test('a 60,000-row reference table retains exact identifiers and quantities', () => {
  const count = 60_000;
  const records = Array.from({length: count}, (_, i) => ['00' + i, '02', 'Synthetic 상품', '3'].join('\t'));
  const rows = parseDelimited(['Barcode\tSKU\tName\tQty', ...records].join('\r\n') + '\r\n');
  assert.equal(rows.length, count + 1);
  for (let i = 0; i < count; i++) {
    assert.deepEqual(rows[i + 1], ['00' + i, '02', 'Synthetic 상품', '3']);
  }
});

test('delimited fields preserve escaped quotes, line breaks, leading zeroes and formula-like text', () => {
  assert.deepEqual(parseDelimited('000123,"A, ""B""\nC",=100\r\n0000,01,\r\n', ','), [
    ['000123', 'A, "B"\nC', '=100'], ['0000', '01', ''],
  ]);
  assert.throws(() => parseDelimited('SKU\t"unfinished'), /따옴표/);
});

test('the parser enforces independent source, record, column, cell and field budgets', () => {
  const {sourceUnits, rows, columns, cells, cellUnits} = delimitedLimits;
  const expected = {code: 'reference-text-limit'};
  assert.throws(() => parseDelimited(' '.repeat(sourceUnits + 1)), expected);
  assert.throws(() => parseDelimited('\n'.repeat(rows + 1)), expected);
  assert.throws(() => parseDelimited('\t'.repeat(columns)), expected);
  assert.throws(() => parseDelimited(('\t'.repeat(columns - 1) + '\n').repeat(Math.floor(cells / columns) + 1)), expected);
  assert.throws(() => parseDelimited('x'.repeat(cellUnits + 1)), expected);
  assert.equal(parseDelimited('x'.repeat(cellUnits))[0][0].length, cellUnits);
});
