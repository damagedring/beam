import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogCasePacks, inventoryCaseUnitCount } from '../src/domain/carton-verification.js';

test('Location reads only recognizable single-quantity pack labels', () => {
  for (const text of ['10', 'A10', 'a10', 'in10', 'IN-10', '10 EA', '10입', '10개']) {
    assert.equal(inventoryCaseUnitCount(text), 10, text);
  }
  for (const text of ['10×2', '10x2', 'A10/B12', 'SKU-10', 'LOC10', '10.5', '10²', '-10', '0', '9007199254740992', '']) {
    assert.equal(inventoryCaseUnitCount(text), null, text);
  }
});

test('Location pack aliases agree only on a single count and never enable Outbound FULL', () => {
  const rows = [
    { sku: 'ONE', unitsPerCase: 'A10' }, { sku: 'ONE', unitsPerCase: '10 EA' },
    { sku: 'TWO', unitsPerCase: 'IN10' }, { sku: 'TWO', unitsPerCase: '12' },
  ];
  const location = catalogCasePacks(rows, inventoryCaseUnitCount);
  assert.equal(location.get('ONE'), 10);
  assert.equal(location.get('TWO'), null);
  assert.equal(catalogCasePacks(rows).get('ONE'), null);
});
