import test from 'node:test';
import assert from 'node:assert/strict';
import {compareLegacyChecks,summarizeLegacyComparison,validLegacyReference} from '../src/features/returns/physical-legacy-comparison.js';
const source = '상세!E8';
test('compares previous checks to the new scan ledger without conflating zeros and unknowns', () => {
  const result=compareLegacyChecks([{sku:'001',checked:6,source},{sku:'1',checked:0,source},{sku:'2',checked:null,source}],
    [{sku:'001',qty:2},{sku:'001',qty:3},{sku:'1',qty:1},{sku:'2',qty:3},{sku:'other',qty:1},{sku:'',qty:2}]);
  assert.deepEqual(result,{rows:[
    {sku:'001',planned:6,actual:5,delta:-1,source},
    {sku:'1',planned:0,actual:1,delta:1,source},
    {sku:'2',planned:null,actual:3,delta:null,source},
    {sku:'other',planned:null,actual:1,delta:null,source:null},
  ],unresolvedUnits:2});
  assert.deepEqual(summarizeLegacyComparison(result),{short:1,extra:1,unplanned:1,unknownPlanRows:1,unresolved:2});
});
test('missing or duplicate reference values are not silently counted', () => {
  assert.throws(()=>compareLegacyChecks([{sku:'x',source}],[]));
  assert.throws(()=>compareLegacyChecks([{sku:'x',checked:2,source},{sku:'x',checked:2,source}],[]));
});
test('supports an explicitly listed SKU with zero new scans',()=> {
  assert.deepEqual(compareLegacyChecks([{sku:'x',checked:2,source}],[]).rows,[{sku:'x',planned:2,actual:0,delta:-2,source}]);
});

test('historical grade evidence must match aggregate and remain separate from physical grade',()=>{
 const gradeRows=[{grade:'A',checked:2,source:'Detail!C2'},{grade:'B',checked:3,source:'Detail!C3'}];
 const row={sku:'SKU',checked:5,source:'Detail!C2 · Detail!C3',gradeRows};
 assert.equal(validLegacyReference({file:'legacy.xlsx',rows:[row]}),true);
 for(const bad of [{...row,checked:4},{...row,gradeRows:[...gradeRows,gradeRows[1]]},
  {...row,gradeRows:[gradeRows[0],{...gradeRows[1],grade:'bad\u0000grade'}]}])
  assert.equal(validLegacyReference({file:'legacy.xlsx',rows:[bad]}),false);
 assert.deepEqual(compareLegacyChecks([row],[{sku:'SKU',qty:4,grade:'C'}]).rows,
  [{sku:'SKU',planned:5,actual:4,delta:-1,source:row.source,gradeRows}]);
});
