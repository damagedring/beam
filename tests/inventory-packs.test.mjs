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

import { inventoryPackLock, sameInventoryPackProduct } from '../src/features/cartons/inventory-pack-lock.js';

test('pack lock uses retained accepted units, bounded final group, and current exact product identity',()=>{
  const product={key:'a',sku:'SKU-A',barcode:'0001'};
  const accepted={...product,coverageEligible:true,covered:1,result:'accepted'};
  const rows=count=>[{...product,expected:7,actual:count}];
  const pack=()=>4;
  for(const [count,remaining] of [[0,null],[1,3],[2,2],[3,1],[4,null],[5,2],[6,1],[7,null]])
    assert.equal(inventoryPackLock(count?[accepted]:[],rows(count),pack)?.remaining??null,remaining);
  assert.equal(inventoryPackLock([accepted,{result:'unexpected',covered:0}],rows(2),pack).remaining,2);
  assert.equal(inventoryPackLock([accepted],rows(2),()=>1),null);
  assert.equal(inventoryPackLock([accepted],rows(2),()=>null),null);
  const alternative={...product,key:'another',barcode:'0002',expected:3,actual:1};
  assert.equal(sameInventoryPackProduct(product,alternative),true);
  assert.equal(inventoryPackLock([accepted],[{...product,expected:4,actual:2},alternative],pack).remaining,1);
  assert.equal(sameInventoryPackProduct(product,{...alternative,sku:'SKU-B'}),false);
});
