import test from 'node:test';
import assert from 'node:assert/strict';
import {activeExceptionKeys,createExceptionIndex} from '../src/components/inspection-console/exception-shelf.js';
const verdict=e=>e.verdict;
test('fixed rows retain actual ordinals across appends, out-of-order records and undo',()=>{
 const get=createExceptionIndex({chronological:true});
 const a={id:'a',at:'2026-01-01T00:00:01Z'},b={id:'b',at:'2026-01-01T00:00:02Z',verdict:'excess'},
  c={id:'c',at:'2026-01-01T00:00:03Z',verdict:'unknown'};
 const scans=[a,b];
 assert.deepEqual(get(scans,verdict),[{event:b,kind:'excess',number:2}]);
 scans.push(c);
 assert.deepEqual(get(scans,verdict).map(row=>row.number),[2,3]);
 scans.push({id:'old',at:'2026-01-01T00:00:00Z'});
 assert.deepEqual(get(scans,verdict).map(row=>row.number),[3,4]);
 scans.pop();scans.pop();
 assert.deepEqual(get(scans,verdict).map(row=>row.event.id),['b']);
 assert.deepEqual(get([a,c],verdict).map(row=>[row.event.id,row.number]),[['c',2]]);
});
test('only outstanding excess and unknown comparison keys are pinnable',()=>{
 const {over,unknown}=activeExceptionKeys([
  {key:'over',actual:2,expected:1},{key:'normal',actual:2,expected:2},
  {key:'unknown',actual:2,expected:0,unregistered:true},{key:'short',actual:1,expected:2},{key:'warning',actual:2,expected:1,conflict:true}
 ]);
 assert.deepEqual([...over],['over']);assert.deepEqual([...unknown],['unknown']);
});
