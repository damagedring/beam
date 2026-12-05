import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planReturnWorkMove, unfiledReturnWorkId } from '../src/features/returns/work-folder-move.js';

const one={id:'one',batch:'B',qty:1,sku:'S',assignedAsn:'ASN-B'};
const two={id:'two',batch:'D',qty:1,sku:'S',assignedAsn:'ASN-D'};
const linked=['B',{mode:'B2B'}];
const first={id:'source',selection:{batches:['B','D','E'],observations:[one,two],workLinks:[linked],
  reference:[{asn:'ASN-B',sku:'S'},{asn:'ASN-D',sku:'S'}]},decisions:new Map([['one',{include:true}],['two',{include:false}]])};
const empty={id:unfiledReturnWorkId,selection:{batches:[],observations:[]},decisions:new Map()};

test('moving selected work transfers its observations, live link, decisions and reference evidence once',()=>{
  const [source,target]=planReturnWorkMove(first,empty,new Set(['B','E']));
  assert.deepEqual(source.selection.batches,['D']);
  assert.deepEqual(target.selection.batches,['B','E']);
  assert.deepEqual(source.selection.observations,[two]);
  assert.deepEqual(target.selection.observations,[one]);
  assert.deepEqual(target.selection.workLinks,[linked]);
  assert.deepEqual(target.selection.reference,[{asn:'ASN-B',sku:'S'}]);
  assert.deepEqual([...target.decisions],[['one',{include:true}]]);
  assert.deepEqual([...source.decisions],[['two',{include:false}]]);
  assert.deepEqual(first.selection.batches,['B','D','E']);
  assert.deepEqual(empty.selection.batches,[]);
});

test('a move may not split carton evidence, lose selected IDs or duplicate a destination batch',()=>{
  const carton={id:'boxed',entries:[{id:'one',qty:1},{id:'two',qty:1}]};
  const tied={...first,innerCartons:[carton]};
  assert.throws(()=>planReturnWorkMove(tied,empty,new Set(['B'])),/split-carton/);
  const [remainder,destination]=planReturnWorkMove(tied,empty,new Set(['B','D']));
  assert.deepEqual(remainder.innerCartons,[]);
  assert.deepEqual(destination.innerCartons,[{...carton,referenceSnapshot:first.selection.reference}]);
  assert.throws(()=>planReturnWorkMove(first,destination,new Set(['B'])),/already-filed/);
  assert.throws(()=>planReturnWorkMove(first,empty,new Set(['missing'])),/invalid-move/);
});
