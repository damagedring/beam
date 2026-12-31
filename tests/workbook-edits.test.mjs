import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editRange,columnLetter,overlayRows,mergeEdits} from '../src/import/workbook-edits.js';

test('literal TSV preserves blank offsets, exact identifiers, and atomic bounds',()=>{
 const draft=new Map(),empty=()=>'';
 const data='00001\t"one\ttwo"\n\n12345678901234567890\t12345678901234567891\n"two\nlines"\t=1+1';
 assert.deepEqual(editRange(draft,'A',1,0,data,empty),{row:4,col:1});
 const rows=draft.get('A');
 assert.equal(rows.get(1).get(1),'one\ttwo');
 assert.equal(rows.get(3).get(0),'12345678901234567890');
 assert.equal(rows.get(3).get(1),'12345678901234567891');
 assert.equal(rows.get(4).get(0),'two\nlines');
 assert.equal(rows.get(4).get(1),'=1+1');
 for(const [r,c,text] of [[750000,0,'a\nb'],[1,16383,'a\tb'],[0,0,'bad'],[1,1,'x'.repeat(32768)],[1,1,'"unterminated']])
  assert.throws(()=>editRange(draft,'A',r,c,text,empty));
 assert.equal(rows,draft.get('A'));
 assert.equal(columnLetter(16383),'XFD');
 for(const n of [16384,Infinity,-1,NaN])assert.throws(()=>columnLetter(n));
 editRange(draft,'B',750000,16383,'x',empty);
 editRange(draft,'B',750000,16383,[['']],empty);
 assert.equal(draft.has('B'),false);
});
test('overlay preserves untouched formats and inert formula cache, inserts sparse rows in order',async()=>{
 const base=new Map(),draft=new Map();
 editRange(base,'A',2,0,'0001',()=>'');
 editRange(draft,'A',3,2,'=1',()=>'');
 editRange(draft,'A',5,1,'end',()=>'');
 const source=Object.assign([{r:'A3',s:'8',type:'n',v:{value:'123'}},{r:'B3',formula:true,v:{value:'8'}}],{rowNumber:3});
 const visit=async(path,tag,emit,name,after)=>{emit(source);await after(true);};
 const actual=[];
 await overlayRows(visit,mergeEdits(base,draft))('sheet','row',row=>actual.push(row),'A',()=>{});
 assert.deepEqual(actual.map(row=>row.rowNumber),[2,3,5]);
 assert.deepEqual(actual[1].slice(0,2),source.slice());
 assert.equal(actual[1][2].type,'inlineStr');
 assert.equal(source.length,2);
 assert.equal(base.get('A').size,1);
 source[0].r='XFE3';
 await assert.rejects(overlayRows(visit,draft)('sheet','row',()=>{},'A',()=>{}));
});
