import test from 'node:test';
import assert from 'node:assert/strict';
import {entryChanges,validEntryValue} from '../src/domain/scan-history.js';
import {decodeInspectionEvents} from '../src/platform/inspection-completion-record.js';
import {scanHistoryWorkbook,physicalScanHistory} from '../src/export/scan-history-xlsx.js';
import {inspectionTableProjection,projectEntryFields} from '../src/components/inspection-console/inspection-table-model.js';
import {validateDataEntry} from '../src/import/mapping/profiles.js';
import {createCartonIndex} from '../src/domain/carton-verification.js';
import {createCartonWork} from '../src/features/cartons/model.js';

const fields=[{id:'f-id',type:'code',name:'Serial',required:true},{id:'grade',type:'enum',options:['A','B']}];
const base={qty:1,unit:'each',id:'1',sku:'same',grade:'Historical'};
const patch={id:'1',values:[['f-id','00000000000000000017']]};
test('entry patches require real single units, complete ranges, stable identity and typed values',()=>{
 for(const invalid of [{qty:2},{unit:'case'},{source:'import'},{id:''}]){
  assert.equal(entryChanges([{...base,...invalid}],fields,[patch]),null);
 }
 assert.equal(entryChanges([base,base],fields,[patch]),null);
 assert.equal(entryChanges([base],fields,[patch,{...patch,id:'2'}]),null);
 for(const values of [[['sku','B']],[['grade','new']],[['f-id','']]])assert.equal(entryChanges([base],fields,[{id:'1',values}]),null);
 const next=entryChanges([base],fields,[patch]).get('1');
 assert.equal(next.grade,'Historical');
 assert.equal(next.entries['f-id'].value,'00000000000000000017');
 assert.ok(validEntryValue({type:'date'},'2024-02-29'));
 assert.ok(!validEntryValue({type:'date'},'2026-02-29'));
 assert.ok(validEntryValue({type:'number'},'-10.1'));
 assert.ok(!validEntryValue({type:'number'},'1e999'));
 assert.throws(()=>validateDataEntry({fields:[fields[0],fields[0]]}));
});
test('retained units export literal values and safe unique split sheets',async()=>{
 const events=['A/B','a:b','A&B','=1+2'].map((value,i)=>({...base,id:String(i),entries:{'f-id':{name:'Serial',value}}}));
 const history=physicalScanHistory({events});
 const text=await scanHistoryWorkbook(history,true,'f-id').text();
 assert.match(text,/name="A_B"/);assert.match(text,/name="a_b \(2\)"/);
 assert.match(text,/name="A&amp;B"/);assert.match(text,/>=1\+2</);assert.doesNotMatch(text,/<f>/);
});
for(const mode of ['outbound','inventory'])test(mode+' duplicate SKU entries replay and undo without changing quantity or order',()=>{
 const index=createCartonIndex([{group:'G',box:'C',sku:'same',barcode:'0001',name:'Item',qty:5}]);
 const group=index.groups.get('G');
 let id=0;
 const make=()=>{const work=createCartonWork(()=>1000,()=>String(++id));work.connect(mode,'test',index);return work;};
 const work=make();
 for(const value of ['001','002']){
  work.scan(mode,group,'C','0001');
  const event=work.latest(mode,group,'C');
  Object.assign(event,entryChanges([event],fields,[{id:event.id,values:[['f-id',value]]}]).get(event.id));
 }
 const snapshot=work.completionSnapshot(mode,group,'C');
 const restored=make();
 assert.ok(restored.restoreCompletion(mode,group,'C',decodeInspectionEvents(snapshot,mode)));
 assert.deepEqual(restored.activityEvents(mode,group,'C').map(e=>e.entries['f-id'].value),['001','002']);
 work.undo(mode,group,'C');
 assert.equal(work.latest(mode,group,'C').entries['f-id'].value,'001');
 assert.equal(work.scanCount(mode,group,'C'),1);
});

test('recorded grade appears once and equal IDs on another ASN are read-only',()=>{
 const accepted=['one','two'].map(scope=>({...base,scope,quantity:1}));
 const model=inspectionTableProjection({accepted,exceptions:[],audit:[],workflow:'returns'},[],()=>'',row=>row.scope);
 projectEntryFields(model,[{...fields[1],name:'Physical Grade'}],new Set(['1']),'one');
 assert.deepEqual(model.headers.filter(header=>/Grade/.test(header)),['Physical Grade']);
 assert.deepEqual(model.accepted.map(row=>row.editable),[true,false]);
 assert.deepEqual(model.accepted.map(row=>row.cells.at(-1)),['Historical','Historical']);
});
