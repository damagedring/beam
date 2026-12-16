import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicalScanProjection} from '../src/features/returns/physical-scan-projection.js';

const reference={rows:[{sku:'AB',checked:2},{sku:'UNKNOWN-QTY',checked:null}]};
const event=(id,sku,qty=1,grade='')=>({id,sku,qty,grade,code:sku||'unknown'});
test('legacy projections preserve true per-SKU totals and historical threshold crossings',()=>{
 const a=event('a','AB',1), b=event('b','AB',1,'A'), c=event('c','AB',2,'A');
 const d=event('d','UNKNOWN-QTY'), e=event('e','OTHER'), f=event('f','');
 const p=createPhysicalScanProjection([a,b],18,reference);
 assert.equal(p.comparison(a).kind,'progress');
 assert.equal(p.comparison(b).kind,'complete');
 for(const x of [c,d,e,f])p.append(x);
 assert.deepEqual(p.comparison(c),{kind:'excess',actual:4,expected:2});
 assert.equal(p.comparison(d).kind,'review');
 assert.equal(p.comparison(e).kind,'unexpected');
 assert.equal(p.comparison(f).kind,'unknown');
 assert.deepEqual(p.counts,{matched:2,excess:2,unexpected:1,unverified:1});
 assert.deepEqual(p.history('').unknown.map(({kind,number})=>[kind,number]),[['excess',3],['unknown',5],['unknown',6]]);
 assert.equal(p.history('A').units(c),3);
 const edited=createPhysicalScanProjection([a,b,d,e,f],18,reference);
 assert.equal(edited.counts.excess,0);
 assert.equal(edited.history('').unknown.length,2);
});
test('a reference quantity of zero is a real limit but no workbook stays scan-only',()=>{
 const a=event('a','ZERO'), f=event('f','');
 const p=createPhysicalScanProjection([a,f],18,{rows:[{sku:'ZERO',checked:0}]});
 assert.equal(p.comparison(a).kind,'excess');
 const local=createPhysicalScanProjection([a,f],18);
 assert.equal(local.counts,null);
 assert.equal(local.comparison(a),undefined);
 assert.deepEqual(local.history('').unknown.map(({event})=>event.id),['f']);
});
