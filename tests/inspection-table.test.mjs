import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captureSourceRow,sourceCapture,sourceFromRow,sourceRow} from '../src/domain/source-projection.js';
import {inspectionTableProjection,applyTableFilters,cellAvailable,columnType,controlDown,tableDistinct,tableSelectionTSV,safeClipboardCell} from '../src/components/inspection-console/inspection-table-model.js';
const headers=['고유 코드','Literal  title','숫자','Date','Blank','Formula'];
const source=sourceCapture(headers);
const attach=(record,cells,number,origin=source)=>{const row=[];captureSourceRow(row,origin,cells,number);return sourceFromRow(row,record);};
const event=(id,sku,barcode,at=1000)=>({id,sku,barcode,at,scope:'ASN',quantity:1,status:'accepted'});
test('source projection keeps original literals and never serializes additional RAW data',()=>{
 const row=attach({receipt:'ASN',sku:'001',barcode:'0001'},['001','  exact  ','10','2026-01-10','',null],2);
 assert.deepEqual(Object.keys(row),['receipt','sku','barcode']);
 assert.equal(JSON.stringify(row),'{"receipt":"ASN","sku":"001","barcode":"0001"}');
 assert.equal(sourceRow({...row}),null);
 const events=[event('b','001','0001',2000),event('a','001','0001',1000)];
 const r=inspectionTableProjection({accepted:events,exceptions:[],audit:[]},[row],r=>r.receipt,e=>e.scope);
 assert.deepEqual(r.headers,headers);assert.deepEqual(r.accepted.map(e=>e.id),['a','b']);
 assert.equal(r.accepted[0].cells[1],'  exact  ');assert.equal(cellAvailable(r.accepted[0],4),true);assert.equal(cellAvailable(r.accepted[0],5),false);
 assert.deepEqual(tableDistinct(r.accepted,4),['']);assert.deepEqual(tableDistinct(r.accepted,5),[]);
 const filters=new Map([[4,{op:'blank'}]]);assert.equal(applyTableFilters(r.accepted,filters).length,2);
 assert.equal(applyTableFilters(r.accepted,new Map([[5,{op:'blank'}]])).length,0);
 assert.equal(applyTableFilters(r.accepted,new Map([[5,{op:'unavailable'}]])).length,2);
});
test('repeated product source rows with different literal cells remain explicitly ambiguous',()=>{
 const a=attach({receipt:'ASN',sku:'D',barcode:'Z'},['D','one'],3),b=attach({receipt:'ASN',sku:'D',barcode:'Z'},['D','two'],4);
 const same=attach({receipt:'OTHER',sku:'D',barcode:'Z'},['D','one'],5);
 const r=inspectionTableProjection({accepted:[event('a','D','Z')],exceptions:[],audit:[{id:'undo',scope:'ASN',sku:'D',barcode:'Z',action:'undo',at:2000}]},[a,b,same],r=>r.receipt,e=>e.scope);
 assert.equal(r.accepted.length,1);assert.equal(r.accepted[0].join,'ambiguous');assert.equal(r.accepted[0].cells.length,0);assert.equal(r.exceptions.length,1);
 assert.equal(applyTableFilters(r.accepted,new Map([[1,{op:'blank'}]])).length,0);
 const missing=inspectionTableProjection({accepted:[event('a','D','Z')],exceptions:[],audit:[]},[{...a}],r=>r.receipt,e=>e.scope);
 assert.equal(missing.state,'missing');assert.equal(missing.recorded,true);assert.ok(missing.headers.includes('SKU'));assert.ok(missing.headers.includes('Product barcode'));
});
test('filters, typed sorting, literal TSV and Ctrl Shift Down do not mutate source or event order',()=>{
 const cols=['Code','Name','Amount','When'],origin=sourceCapture(cols);
 const rows=[['001','=TEST','12','2026-02-01'],['002','a\tb','2','2026-01-01'],['003','Normal','20','2026-03-01']].map((cells,i)=>attach({receipt:'ASN',sku:cells[0],barcode:cells[0]},cells,i+2,origin));
 const events=rows.map((row,i)=>event(String(i),row.sku,row.barcode,i));
 const r=inspectionTableProjection({accepted:events,exceptions:[],audit:[]},rows,x=>x.receipt,e=>e.scope);
 assert.equal(columnType(r.accepted,0),'text');assert.equal(columnType(r.accepted,2),'number');assert.equal(columnType(r.accepted,3),'date');
 const filtered=applyTableFilters(r.accepted,new Map([[2,{op:'gt',term:'2',type:'number'}]]),{col:2,dir:'desc',type:'number'});
 assert.deepEqual(filtered.map(x=>x.id),['2','0']);assert.deepEqual(r.accepted.map(x=>x.id),['0','1','2']);
 assert.equal(controlDown(r.accepted,{row:0,col:0}),2);
 assert.equal(tableSelectionTSV(r.accepted,{anchor:{row:0,col:0},end:{row:1,col:1}}),"'001\t'=TEST\n'002\t\"a\tb\"");
 assert.equal(safeClipboardCell('  +1+1'),"'  +1+1");
});

test('display column move retains actual selected cells or clears a noncontiguous range',async()=>{
 const {moveTableColumn,remapTableSelection,tableSelectionTSV}=await import('../src/components/inspection-console/inspection-table-model.js');
 const original=[0,1,2,3],moved=moveTableColumn(original,0,3);
 assert.deepEqual(moved,[1,2,0,3]);assert.deepEqual(original,[0,1,2,3]);
 const selection={anchor:{row:0,col:0},end:{row:1,col:0}};
 const updated=remapTableSelection(selection,original,moved);
 assert.deepEqual(updated,{anchor:{row:0,col:2},end:{row:1,col:2}});
 assert.equal(remapTableSelection({anchor:{row:0,col:0},end:{row:1,col:1}},original,moved),null);
 assert.equal(tableSelectionTSV([{join:'matched',cells:['A','B','C','D']}],{anchor:{row:0,col:0},end:{row:0,col:2}},moved),'B\tC\tA');
});

test('variable virtual offsets and important column roles remain positional even with duplicate literal labels',async()=>{
 const {tableRowOffsets,tableRowAtOffset}=await import('../src/components/inspection-console/inspection-table-model.js');
 const origin=sourceCapture(['Same label','Same label','Product','Extra'],{sku:1,name:2});
 const raw=attach({receipt:'ASN',barcode:'Z',sku:'D'},['other','D','Name','secret'],2,origin);
 const projected=inspectionTableProjection({accepted:[event('a','D','Z')],exceptions:[],audit:[]},[raw],r=>r.receipt,e=>e.scope);
 assert.deepEqual(projected.headers,['Same label','Same label','Product','Extra']);
 assert.deepEqual(projected.defaultColumns,[1,2]);
 const rows=Array.from({length:3000},(_,i)=>({rowId:'row'+i}));
 const offsets=tableRowOffsets(rows,new Map([['row0',104],['row1500',70]]));
 assert.equal(offsets[1],104);assert.equal(offsets[1501]-offsets[1500],70);
 assert.equal(tableRowAtOffset(offsets,offsets[2999]+1),2999);
 assert.equal(offsets.at(-1),3000*34+106);
});


test('literal header-only and header-inclusive TSV preserve duplicate labels, visible order and safe text',()=>{
 const rows=[{join:'matched',cells:['0001','DATA','=FORMULA']}],headers=['Same','Same','=Header'],order=[1,0,2];
 assert.equal(tableSelectionTSV(rows,{anchor:{row:-1,col:0},end:{row:-1,col:2}},order,headers),"Same\tSame\t'=Header");
 assert.equal(tableSelectionTSV(rows,{anchor:{row:0,col:2},end:{row:-1,col:0}},order,headers),"Same\tSame\t'=Header\nDATA\t'0001\t'=FORMULA");
 assert.equal(tableSelectionTSV(rows,{anchor:{row:0,col:0},end:{row:0,col:1}},order,headers),"DATA\t'0001");
});


test('recovered grid preserves only genuinely recorded normalized fields and safe mapped product headers',async()=>{
 const {mappedRecoveryLabels,attachRecoveredHeaderLabels,checkedRecoveredHeaderLabels}=await import('../src/domain/source-projection.js');
 const row=attach({receipt:'ASN',sku:'0007',barcode:'000123',name:'Stored name',qty:4},['0007','000123','Stored name','4','Synthetic private value'],1,sourceCapture(['품번 raw','BARCODE','Product name original','Plan','Unmapped contact'],{sku:0,barcode:1,name:2,qty:3,customerPhone:4}));
 const labels=mappedRecoveryLabels([row]);assert.deepEqual(labels,{sku:'품번 raw',barcode:'BARCODE',name:'Product name original',qty:'Plan'});
 assert.equal(checkedRecoveredHeaderLabels({sku:'=DANGEROUS'}),null);assert.equal(checkedRecoveredHeaderLabels({customerPhone:'Phone'}),null);assert.equal(checkedRecoveredHeaderLabels({sku:'Phone 010-1234-5678'}),null);
 const saved=JSON.parse(JSON.stringify(row));assert.equal(sourceRow(saved),null);assert.equal(attachRecoveredHeaderLabels([saved],labels),true);
 const history={workflow:'returns',accepted:[{...event('1','0007','000123'),expectedQuantity:4}],exceptions:[{id:'2',scope:'ASN',input:'Unknown input',quantity:1,status:'unknown'}],audit:[],coverage:'returns'};
 const grid=inspectionTableProjection(history,[saved],r=>r.receipt,e=>e.scope);
 assert.equal(grid.recorded,true);assert.ok(grid.headers.includes('품번 raw'));assert.ok(grid.headers.includes('Plan · Expected'));assert.ok(grid.headers.includes('Recorded quantity'));
 assert.ok(grid.accepted[0].cells.includes('Stored name'));assert.ok(grid.accepted[0].cells.includes('000123'));
 assert.equal(grid.exceptions[0].cells[grid.headers.indexOf('Product name original')],null);
 assert.equal(JSON.stringify(grid).includes('Synthetic private value'),false);assert.equal(JSON.stringify(labels).includes('Unmapped contact'),false);
});
