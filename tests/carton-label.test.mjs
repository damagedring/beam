import test from 'node:test';
import assert from 'node:assert/strict';
import {A4_LABEL_PAPER, LABEL_BATCH, planProductLabels, labelPageLayout, fitsBarcode, labelsInRange, validateLabelPapers} from '../dist/domain/product-labels.js';
import { productBarcodeSvg } from '../dist/components/print/barcode.js';
import {cartonAdapter, catalogCasePacks, cartonCaseOptions, cartonCaseSizes, cartonLocation, createCartonIndex, cartonSearch, matchCartonScan, outboundCandidates, outboundFolders, wrapOutboundIndex, outboundDispatch, validateDispatchProfile} from '../dist/domain/carton-verification.js';
import {createCartonWork} from '../dist/features/cartons/model.js';

const first={group:'ORDER',box:'BOX 01',external:'EXT-001',sku:'SKU-01',barcode:'0012345678901',name:'Test product',qty:3};
const second={...first,box:'BOX 02',qty:2};
const third={...first,group:'OTHER',box:'BOX 01',external:'EXT-002',qty:1};
test('outbound preserves carton scopes even when order, carton and product identifiers repeat',()=>{
 const index=createCartonIndex([first,second,third]), order=index.groups.get('ORDER');
 const work=createCartonWork();work.connect('outbound','fixture',index);
 assert.equal(work.scan('outbound',order,'BOX 01',first.barcode),'accepted');
 assert.equal(work.rows('outbound',order,'BOX 01')[0].actual,1);
 assert.equal(work.rows('outbound',order,'BOX 02')[0].actual,0);
 assert.equal(work.rows('outbound',order,null)[0].expected,5);
 assert.equal(work.rows('outbound',order,null)[0].actual,1);
 assert.equal(index.boxes.get('BOX 01').size,2);
 assert.deepEqual(cartonSearch(index,'EXT-002').map(g=>g.id),['OTHER']);
 assert.equal(matchCartonScan(order,'BOX 02','no such barcode').status,'unexpected');
});
test('carton undo retains aggregate ordering across scopes and never changes earlier verdicts',()=>{
 const index=createCartonIndex([first,second]),order=index.groups.get('ORDER'),work=createCartonWork(()=>1);
 work.connect('inventory','fixture',index);
 for(const [box,code] of [['BOX 01','a'],['BOX 02','b'],['BOX 02','a']])assert.equal(work.scan('inventory',order,box,code),'unexpected');
 assert.equal(work.undo('inventory',order,'BOX 01'),true);
 assert.deepEqual(work.rows('inventory',order,null).filter(row=>row.unregistered).map(row=>row.barcode),['b','a']);
 assert.equal(work.canScan('inventory',order,null),false);
 for(let i=0;i<3;i++) work.scan('inventory',order,'BOX 02',first.barcode);
 assert.deepEqual(work.recent('inventory',order,'BOX 02').slice(0,3).map(event=>event.result),['excess','accepted','accepted']);
});
test('inventory splits only the last configured separator or uses explicit carton, never hardcoded work codes',()=>{
 assert.deepEqual(cartonLocation('27 105 C | CTN 21','','|'),['27 105 C','CTN 21']);
 assert.deepEqual(cartonLocation('27 / 105 C / CTN 21','','/'),['27 / 105 C','CTN 21']);
 assert.deepEqual(cartonLocation('27 / 105 C','ABC','/'),['27 / 105 C','ABC']);
 assert.throws(()=>cartonLocation('27 105 C |','','|'));
 const a=cartonAdapter('inventory','|'), headers=['Qty','Location','Name','SKU'];
 const columns=a.validateColumns('cartonLines',headers,{receipt:1,name:2,sku:3,qty:0});
 assert.deepEqual(a.table('cartonLines',[headers,['3','27 105 C | CTN 21','Product','SKU-A']],{columns}),[
  {group:'27 105 C',box:'CTN 21',external:'',name:'Product',sku:'SKU-A',barcode:'',qty:3}]);
 assert.throws(()=>a.validateColumns('',headers,{receipt:1,name:2,sku:3,qty:2}));
 assert.throws(()=>cartonAdapter('outbound').validateColumns('',headers,columns));
});
test('labels use exactly the remaining units and never turn a SKU into a product barcode',()=>{
 const item={...first,expected:7,actual:3};
 const plan=planProductLabels([item,{...item,expected:3,actual:3},{...item,expected:2,actual:3},
   {...item,barcode:'',sku:'NOT-BARCODE'},{...item,barcode:'한글'},{...item,conflict:true},{...item,unregistered:true}]);
 assert.equal(plan.total,4);
 assert.equal(plan.blocked.length,3);
 assert.equal(labelsInRange(plan.items,2,3).length,2);
 assert.deepEqual(plan.items[0].code.codes.slice(0,3),[104,16,16]);
 assert.match(productBarcodeSvg(plan.items[0].code),/<rect x="10"/);
});
test('labels sort by displayed Korean and English names before splitting batches',()=>{
 const row={...first,expected:1,actual:0};
 const plan=planProductLabels([
  {...row,name:'Zebra',sku:'A'}, {...row,name:'',sku:'B'},
  {...row,name:'나비',sku:'C'}, {...row,name:'beta',sku:'D'},
  {...row,name:'Studio · alpha 10',brand:'Studio',sku:'E'},
  {...row,name:'Alpha 2',sku:'F'}, {...row,name:'가방',sku:'G',expected:LABEL_BATCH+1},
 ]);
 assert.deepEqual(plan.items.map(x=>x.name),['가방','나비','Alpha 2','alpha 10','beta','Zebra','']);
 assert.deepEqual(labelsInRange(plan.items,LABEL_BATCH-1,4).map(x=>x.sku),['G','G','C','F']);
 assert.equal(plan.total,LABEL_BATCH+7);
});

test('profiles store multiple physical sizes and landscape swaps actual width and height',()=>{
 assert.deepEqual(validateLabelPapers(),[]);
 const [small,large]=validateLabelPapers([{name:'Small',width:78,height:34},{name:'Large',width:101.6,height:152.4}]);
 assert.equal(labelPageLayout(small,true,false).labelWidth,78);
 assert.equal(labelPageLayout(small,false,false).labelWidth,34);
 assert.equal(labelPageLayout(large,false,false).rows,1);
 assert.equal(labelPageLayout(A4_LABEL_PAPER,true,true).height,210);
 assert.equal(labelPageLayout(A4_LABEL_PAPER,false,true).rows,6);
 const [label]=planProductLabels([{...first,barcode:'A'.repeat(80),expected:1,actual:0}]).items;
 assert(!fitsBarcode(label.code,labelPageLayout(large,true,false)));
 assert.throws(()=>validateLabelPapers([{name:'A4',width:60,height:60}]));
 assert.throws(()=>validateLabelPapers([{name:'Label',width:Infinity,height:60}]));
});


test('outbound search can select an exact carton but never chooses an ambiguous repeated carton',()=>{
 const idx=createCartonIndex([{...first,store:'Fictional Site A',country:'KR'},second,{...third,country:'JP'}]);
 assert.equal(outboundCandidates(idx,'BOX 01').exact,null);
 assert.deepEqual(outboundCandidates(idx,'BOX 01').groups.map(x=>x.id),['ORDER','OTHER']);
 assert.equal(outboundCandidates(idx,'BOX 02').carton,'BOX 02');
 assert.equal(outboundCandidates(idx,'BOX 02').exact.id,'ORDER');
 assert.equal(outboundCandidates(idx,'Fictional Site A').exact.id,'ORDER');
 assert.equal(outboundCandidates(idx,'ORDER').carton,'');
 assert.deepEqual(outboundDispatch(idx.groups.get('ORDER')),{orderId:'ORDER',externalId:'EXT-001',stores:['Fictional Site A'],countries:['KR'],cartons:['BOX 01','BOX 02']});
});
test('destination fields are optional workbook mappings on outbound',()=>{
 const headers=['Order ID','Carton Label ID','Expected Units','Product Name','SKU','Destination Store','Country'];
 const map={receipt:0,id:1,qty:2,name:3,sku:4,store:5,country:6};
 const a=cartonAdapter('outbound'),columns=a.validateColumns('cartonLines',headers,map);
 const [r]=a.table('cartonLines',[headers,['OUT-01','BOX 01','4','Hoodie','S1','DemoAb',' KR ']],{columns});
 assert.equal(r.store,'DemoAb');assert.equal(r.country,'KR');
 delete columns.country;
 assert(!('country' in a.table('cartonLines',[headers,['OUT-01','BOX 01','4','Hoodie','S1','DemoAb',' JP ']],{columns})[0]));
});


test('shipment summary profile roundtrips flags and header names without imported values',()=>{
 const pref={fields:['externalId','country'],mapping:{sheet:'My shipments',headers:{country:'Ship to nation'}}};
 assert.deepEqual(validateDispatchProfile(JSON.parse(JSON.stringify(validateDispatchProfile(pref)))),pref);
 assert.equal(validateDispatchProfile().fields.length,6);
 assert.throws(()=>validateDispatchProfile({fields:[]}));
 assert.throws(()=>validateDispatchProfile({fields:['externalId','data']}));
 assert.throws(()=>validateDispatchProfile({fields:['store'],mapping:{sheet:'Sheet',headers:{store:'Same',country:'Same'}}}));
});

test('preview shows one card per product, including split batches, without changing print copies',async()=>{
 const {labelPreviewItems}=await import('../dist/components/product-labels/view.js');
 const a={count:4,sku:'A'},b={count:3,sku:'B'};
 const copies=labelsInRange([a,b],2,4);
 assert.deepEqual(labelPreviewItems(copies),[{item:a,count:2},{item:b,count:2}]);
 assert.deepEqual(copies,[a,a,b,b]);
 assert.deepEqual(labelPreviewItems([]),[]);
});

test('unscanned labels keep copy counts while splitting an explicit brand from the product name',()=>{
 const plan=planProductLabels([
  {name:'HOUSE STUDIO · Long Sleeve Shirt',brand:'House Studio',sku:'A',barcode:'00012345',expected:6,actual:1},
  {name:'Another Studio · Coat',brand:null,sku:'B',barcode:'00012346',expected:1,actual:0},
  {name:'Actual brand is not part of the name',brand:'Third House',sku:'C',barcode:'00012347',expected:2,actual:1},
 ]);
 assert.deepEqual(plan.items.map(({name,brand,count,barcode})=>[name,brand,count,barcode]),[
  ['Actual brand is not part of the name','Third House',1,'00012347'],
  ['Another Studio · Coat','',1,'00012346'],
  ['Long Sleeve Shirt','House Studio',5,'00012345'],
 ]);
 assert.equal(plan.total,7);
});


test('outbound store folders keep destination boundaries and wrap without losing order identity',()=>{
 const i=createCartonIndex([
  {...first,store:'Demo',country:'KR'},
  {...third,store:'  DEMO  ',country:'kr'},
  {...third,group:'JAPAN',store:'Demo',country:'JP'},
  {...third,group:'UNKNOWN'}, {...third,group:'UNKNOWN2'}
 ]);
 assert.deepEqual(outboundFolders(i.groups.values()).map(f=>f.orders.map(o=>o.id)),[['ORDER','OTHER'],['JAPAN'],['UNKNOWN'],['UNKNOWN2']]);
 const narrowed=outboundCandidates(i,'EXT-001');
 assert.deepEqual(outboundFolders(narrowed.groups)[0].orders.map(o=>o.id),['ORDER']);
 assert.equal(wrapOutboundIndex(0,-1,3),2);assert.equal(wrapOutboundIndex(2,1,3),0);
});

test('inspection PDFs and product views share the square badge and do not repeat a known brand',async()=>{
 const {productIdentityMarkup}=await import('../dist/components/product-identity/view.js');
 const {renderInspectionReport}=await import('../dist/components/print/inspection-report.js');
 const mark=productIdentityMarkup('House · <Shirt>', 'House');
 assert.match(mark,/>House<.*>&lt;Shirt&gt;</);
 assert.doesNotMatch(mark,/House ·/);
 assert.doesNotMatch(productIdentityMarkup('House · Shirt',null),/scan-brand-badge/);
 const r=renderInspectionReport({mode:'outbound',orderId:'1',rows:[{name:'House · Shirt',brand:'House',expected:1,actual:0,status:'short'}]});
 assert.match(r.markup,/scan-brand-badge product-brand-inline">House<.*product-name-inline">Shirt</);
});

test('outbound progress never applies an extra unit in one box to another box’s shortage',()=>{
 const extra={...first,sku:'SKU-02',barcode:'0002',name:'Another product',qty:1};
 const index=createCartonIndex([first,second,extra]),order=index.groups.get('ORDER');
 const work=createCartonWork(()=>1700000000000);work.connect('outbound','fixture',index);
 for(const code of [first.barcode,first.barcode,first.barcode,'unknown',first.barcode])work.scan('outbound',order,'BOX 01',code);
 const markers=work.outboundOverages(order,'BOX 01');
 assert.deepEqual(markers.map(({position,covered,actual,expected,delta})=>({position,covered,actual,expected,delta})),[{position:5,covered:3,actual:4,expected:3,delta:1}]);
 work.scan('outbound',order,'BOX 01',extra.barcode);
 work.scan('outbound',order,'BOX 02',second.barcode);
 assert.deepEqual(work.outboundOrderProgress(order),{covered:5,excess:1,unverified:1});
 assert.equal(markers[0].covered,3);
 assert.deepEqual(work.outboundOverages(order,'BOX 02'),[]);
 work.undo('outbound',order,'BOX 01');work.undo('outbound',order,'BOX 01');
 assert.deepEqual(work.outboundOrderProgress(order),{covered:4,excess:0,unverified:1});
 assert.equal(markers.length,0);
});

test('outbound packaging metadata is optional, preserves scan quantities and distinguishes case from pieces',()=>{
 const headers=['Order ID','Carton Label ID','SKU','Product Barcode','Product Name','Picked Units','Verification Unit','Units per Case','Case Barcode'];
 const adapter=cartonAdapter('outbound');
 const columns=adapter.validateColumns('',headers,{receipt:0,id:1,sku:2,barcode:3,name:4,qty:5,verificationUnit:6,unitsPerCase:7,caseBarcode:8});
 const lines=adapter.table('',[headers,['ORDER','A','X','123','Coat',10,'CASE',10,'CASE123'],['ORDER','A','Y','456','Top',2,'EACH'],['ORDER','A','Z','789','Shirt',3,'CASE',2,'CASE789']],{columns});
 assert.deepEqual(lines.map(x=>x.verification),[{unit:'case',unitsPerCase:10,caseBarcode:'CASE123'},{unit:'each'},undefined]);
 const index=createCartonIndex(lines),group=index.groups.get('ORDER'),work=createCartonWork();
 work.connect('outbound','fictional',index);
 assert.equal(work.scan('outbound',group,'A','CASE123'),'wrong-unit');
 work.scan('outbound',group,'A','123');
 assert.equal(work.rows('outbound',group,'A').find(r=>r.sku==='X').actual,1);
 assert.equal(work.outboundPieceEvidence(group,'A').pieceScans,0);
});
test('piece evidence distinguishes grouping for the same counts, ignores exceptions, and follows undo',()=>{
 const mk=(sku,qty)=>({...first,box:'A',name:sku,sku,barcode:sku,qty,verification:{unit:'each'}});
 const index=createCartonIndex([mk('X',2),mk('Y',2),mk('Z',2)]),group=index.groups.get('ORDER');
 const run=values=>{
  const work=createCartonWork();work.connect('outbound','fictional',index);
  for(const v of values)work.scan('outbound',group,'A',v);
  return work;
 };
 const grouped=run(['X','X','?','Y','Y','Z','Z']);
 assert.deepEqual(grouped.outboundPieceEvidence(group,'A'),{pieceScans:6,distinctSku:3,repeatedSkuRuns:0});
 const alternating=run(['X','Y','X','Z','Y','Z']);
 assert.deepEqual(alternating.outboundPieceEvidence(group,'A'),{pieceScans:6,distinctSku:3,repeatedSkuRuns:3});
 alternating.undo('outbound',group,'A');
 assert.deepEqual(alternating.outboundPieceEvidence(group,'A'),{pieceScans:5,distinctSku:3,repeatedSkuRuns:2});
});

test('completed scans can be rehydrated for one scope without rewriting timestamps or locking another carton',()=>{
 const index=createCartonIndex([first,second]),order=index.groups.get('ORDER');
 const active=createCartonWork(()=>2400);active.connect('outbound','sample',index);
 assert.deepEqual(active.completionSnapshot('outbound',order,'BOX 01'),[]);
 active.scan('outbound',order,'BOX 01',first.barcode);
 const snapshot=active.completionSnapshot('outbound',order,'BOX 01');
 active.finish('outbound',order,'BOX 01');
 assert.equal(active.hasScans(),false);
 const fresh=createCartonWork(()=>8000);fresh.connect('outbound','sample',index);
 assert.equal(fresh.restoreCompletion('outbound',order,'BOX 01',[...snapshot,{value:'',at:3999}]),false);
 assert.equal(fresh.rows('outbound',order,'BOX 01')[0].actual,0);
 assert.equal(fresh.restoreCompletion('outbound',order,'BOX 01',snapshot),true);
 assert.equal(fresh.latest('outbound',order,'BOX 01').at,2400);
 assert.equal(fresh.locked('outbound',order,'BOX 01'),true);
 assert.equal(fresh.locked('outbound',order,'BOX 02'),false);
 assert.equal(fresh.undo('outbound',order,'BOX 01'),false);
 assert.deepEqual(fresh.outboundOrderProgress(order),{covered:1,excess:0,unverified:0});
});

test('a full-case scan uses verified SKU pack size, keeps pieces separate, undoes atomically and restores its unit',()=>{
 const headers=['Order ID','Carton Label ID','SKU','Product Barcode','Product Name','Picked Units','Verification Unit','Units per Case','Case Barcode'];
 const packs=catalogCasePacks([{sku:'DEMO',unitsPerCase:'10'},{sku:'BAD',unitsPerCase:'10'},{sku:'BAD',unitsPerCase:'12'}]);
 const adapter=cartonAdapter('outbound','',packs);
 const columns=adapter.validateColumns('',headers,{receipt:0,id:1,sku:2,barcode:3,name:4,qty:5,verificationUnit:6,unitsPerCase:7,caseBarcode:8});
 const lines=adapter.table('',[headers,['ORDER','A','DEMO','ITEM','Top',10,'CASE','','CASE-DEMO'],
  ['ORDER','B','DEMO','ITEM','Top',20,'CASE','20','BAD-SIZE'],
  ['ORDER','C','BAD','B-ITEM','Coat',10,'CASE','10','BAD-PACK'],
  ['ORDER','D','DEMO','ITEM','Top',10,'CASE','10','ITEM']],{columns});
 const index=createCartonIndex(lines),group=index.groups.get('ORDER'),work=createCartonWork();
 assert.deepEqual(cartonCaseSizes(group,'A'),[10]);
 for(const carton of ['B','C','D'])assert.deepEqual(cartonCaseSizes(group,carton),[]);
 work.connect('outbound','example',index);
 const scan=(value,unit)=>work.scan('outbound',group,'A',value,4200,unit);
 assert.equal(scan('ITEM','case'),'accepted');
 assert.equal(work.rows('outbound',group,'A')[0].actual,10);
 work.undo('outbound',group,'A');
 assert.equal(scan('CASE-DEMO','each'),'wrong-unit');
 assert.equal(scan('ITEM','each'),'accepted');
 assert.equal(scan('CASE-DEMO','case'),'excess');
 assert.deepEqual(work.outboundOrderProgress(group),{covered:10,excess:1,unverified:0});
 assert.equal(work.outboundOverages(group,'A')[0].delta,1);
 assert.equal(work.rows('outbound',group,'A')[0].actual,11);
 work.undo('outbound',group,'A');
 assert.deepEqual(work.outboundOrderProgress(group),{covered:1,excess:0,unverified:0});
 work.undo('outbound',group,'A');assert.equal(scan('CASE-DEMO','case'),'accepted');
 const snap=work.completionSnapshot('outbound',group,'A');
 assert.equal(typeof snap[0].id,'string');
 assert.deepEqual(snap,[{id:snap[0].id,value:'CASE-DEMO',at:4200,unit:'case'}]);
 const next=createCartonWork();next.connect('outbound','same',index);
 assert.equal(next.restoreCompletion('outbound',group,'A',snap),true);
 assert.equal(next.rows('outbound',group,'A')[0].actual,10);
});


test('an override only adjusts case quantities and is preserved per event on replay',()=>{
 const headers=['Order ID','Carton ID','SKU','Barcode','Product Name','Qty','Verification Unit','Units per Case','Case Barcode'];
 const adapter=cartonAdapter('outbound','',catalogCasePacks([{sku:'A',unitsPerCase:10}]));
 const columns=Object.fromEntries(['receipt','id','sku','barcode','name','qty','verificationUnit','unitsPerCase','caseBarcode'].map((name,i)=>[name,i]));
 const rows=adapter.table('',[headers,['ORDER','BOX','A','PIECE-A','A',10,'CASE','1','CASE-A'],
  ['ORDER','BOX','B','PIECE-B','B',4,'CASE','4','CASE-B'],['ORDER','BOX','C','PIECE-C','C',2,'CASE','2','BOX']],{columns});
 const index=createCartonIndex(rows),group=index.groups.get('ORDER'),work=createCartonWork();
 const scan=(code,unit,override)=>work.scan('outbound',group,'BOX',code,4200,unit,override);
 work.connect('outbound','demo',index);
 assert.deepEqual(cartonCaseOptions(group,'BOX'),{sizes:[4],hints:[1],needsSize:true,editable:true});
 assert.equal(scan('CASE-A','case'),'case-size');
 assert.equal(scan('CASE-A','case',0),'case-size');
 assert.equal(scan('CASE-A','case',1.5),'case-size');
 assert.equal(scan('CASE-A','each'),'wrong-unit');
 assert.equal(scan('PIECE-A','case'),'wrong-unit');
 assert.equal(scan('BOX','case',4),'wrong-unit');
 assert.equal(scan('PIECE-A','case',4),'accepted');
 assert.equal(scan('A','case',6),'accepted');
 assert.equal(scan('CASE-B','case'),'accepted');
 assert.deepEqual(work.scopeProgress('outbound',group,'BOX'),{covered:14,excess:0,unverified:0});
 const saved=work.completionSnapshot('outbound',group,'BOX');
 assert.deepEqual(saved.map(x=>x.caseUnitsOverride),[4,6,undefined]);
 work.undo('outbound',group,'BOX');work.undo('outbound',group,'BOX');
 assert.equal(work.rows('outbound',group,'BOX')[0].actual,4);
 const fresh=createCartonWork();fresh.connect('outbound','demo',index);
 assert.equal(fresh.restoreCompletion('outbound',group,'BOX',saved),true);
 assert.deepEqual(fresh.rows('outbound',group,'BOX').map(x=>x.actual),[10,4,0]);
});

test('completion replay rejects an overflowing later case without importing its earlier scan', () => {
 const qty=Number.MAX_SAFE_INTEGER-1;
 const index=createCartonIndex([{group:'ORDER',box:'CARTON',sku:'SYNTHETIC',barcode:'ITEM',name:'Example',qty,
  verification:{unit:'case',unitsPerCase:qty,caseBarcode:'CASE'}}]);
 const group=index.groups.get('ORDER'),work=createCartonWork();
 work.connect('outbound','sample',index);
 const scans=[{id:'one',value:'CASE',at:10,unit:'case'},{id:'two',value:'CASE',at:10,unit:'case'}];
 assert.equal(work.restoreCompletion('outbound',group,'CARTON',scans),false);
 assert.equal(work.rows('outbound',group,'CARTON')[0].actual,0);
 assert.equal(work.locked('outbound',group,'CARTON'),false);
 assert.equal(work.restoreCompletion('outbound',group,'CARTON',scans.slice(0,1)),true);
 assert.equal(work.rows('outbound',group,'CARTON')[0].actual,qty);
});

test('correcting one FULL entry recalculates counts, excess, and replay without changing other events',()=>{
 const index=createCartonIndex(['B','OTHER'].map(box=>({group:'ORDER',box,sku:'SKU',barcode:'ITEM',name:'Example',qty:12,verification:{unit:'case',unitsPerCase:6,caseBarcode:'CASE'}})));
 const group=index.groups.get('ORDER'),work=createCartonWork();
 work.connect('outbound','demo',index);
 for(const [box,at] of [['B',10],['OTHER',20],['B',30]])assert.equal(work.scan('outbound',group,box,'ITEM',at,'case'),'accepted');
 const before=work.completionSnapshot('outbound',group,'B');
 assert.equal(work.reviseCaseUnits(group,'B',before[0].id,8),true);
 assert.deepEqual(work.scopeProgress('outbound',group,'B'),{covered:12,excess:2,unverified:0});
 assert.deepEqual(work.outboundOrderProgress(group),{covered:18,excess:2,unverified:0});
 assert.deepEqual(work.completionSnapshot('outbound',group,'B'),[{...before[0],caseUnitsOverride:8},before[1]]);
 assert.equal(work.outboundOverages(group,'B')[0].at,30);
 const fresh=createCartonWork();fresh.connect('outbound','demo',index);
 assert.equal(fresh.restoreCompletion('outbound',group,'B',work.completionSnapshot('outbound',group,'B')),true);
 assert.equal(fresh.rows('outbound',group,'B')[0].actual,14);
 assert.equal(fresh.reviseCaseUnits(group,'B',before[0].id,4),false);
 assert.equal(work.reviseCaseUnits(group,'B',before[0].id,4),true);
 assert.deepEqual(work.outboundOrderProgress(group),{covered:16,excess:0,unverified:0});
 assert.equal(work.undo('outbound',group,'B'),true);
 assert.equal(work.rows('outbound',group,'B')[0].actual,4);
});

test('inner boxes count closed nonempty Each groups plus FULL scans, preserving scope and replay',async()=>{
 const {decodeInspectionCompletion,encodeInspectionCompletion}=await import('../src/platform/inspection-completion-record.js');
 const index=createCartonIndex(['B','OTHER'].map(box=>({group:'ORDER',box,sku:'SKU',barcode:'ITEM',name:'Example',qty:12,verification:{unit:'case',unitsPerCase:6,caseBarcode:'CASE'}})));
 const group=index.groups.get('ORDER'),work=createCartonWork();
 work.connect('outbound','demo',index);
 const cmd=value=>work.innerBoxCommand(group,'B',value),count=()=>work.innerBoxCounts(group,'B');
 const scan=(unit,box='B')=>work.scan('outbound',group,box,'ITEM',10,unit);
 assert.equal(cmd(']'),'not-open');
 assert.equal(cmd('['),'opened');
 assert.equal(cmd('['),'already-open');
 assert.equal(scan('case'),null);
 assert.equal(scan('each'),'accepted');
 assert.deepEqual(count(),{open:1,full:0,grouped:0});
 assert.equal(scan('each'),'accepted');
 assert.equal(cmd(']'),'closed');
 assert.equal(scan('each'),'accepted'); // loose
 assert.equal(scan('case'),'accepted');
 assert.equal(scan('case','OTHER'),'accepted');
 assert.deepEqual(count(),{open:0,full:1,grouped:1});
 const snapshot=work.completionSnapshot('outbound',group,'B');
 assert.deepEqual(snapshot.map(event=>event.innerBox),[1,1,undefined,undefined]);
 assert.equal(work.reviseCaseUnits(group,'B',snapshot.at(-1).id,5),true);
 assert.deepEqual(count(),{open:0,full:1,grouped:1});
 const restored=createCartonWork();restored.connect('outbound','demo',index);
 const record=encodeInspectionCompletion('key',{id:'completion',revision:'test',completedAt:'2026-01-01T00:00:00Z',outcome:'difference',events:work.completionSnapshot('outbound',group,'B')});
 const decoded=decodeInspectionCompletion(record,'outbound');
 assert.equal(decoded.status,'ready');
 assert.equal(decodeInspectionCompletion({...record,events:[{...record.events[0],innerBox:0}]},'outbound').status,'unsupported');
 assert.equal(restored.restoreCompletion('outbound',group,'B',decoded.completion.events),true);
 assert.deepEqual(restored.innerBoxCounts(group,'B'),count());
 assert.equal(restored.rows('outbound',group,'B')[0].actual,8);
 for(let i=0;i<4;i++)assert.equal(work.undo('outbound',group,'B'),true);
 assert.deepEqual(count(),{open:0,full:0,grouped:0});
 assert.deepEqual(work.innerBoxCounts(group,'OTHER'),{open:0,full:1,grouped:0});
});

test('a planned piece line uses its catalog pack in FULL without changing the recorded plan',()=>{
 const catalog=[{sku:'SOFT-BLK-M',unitsPerCase:6}];
 const lines=[{group:'ORDER',box:'BOX',sku:'SOFT-BLK-M',barcode:'ITEM',name:'Coat',qty:2,verification:{unit:'each'}}];
 const index=createCartonIndex(lines,{productCatalog:catalog}),group=index.groups.get('ORDER'),work=createCartonWork();
 work.connect('outbound','fixture',index);
 assert.deepEqual(cartonCaseSizes(group,'BOX'),[6]);
 assert.equal(group.boxes.get('BOX').values().next().value.verification.unit,'each');
 assert.equal(work.scan('outbound',group,'BOX','SOFT-BLK-M',4200,'case'),'excess');
 assert.equal(work.latest('outbound',group,'BOX').qty,6);
 assert.equal(work.completionSnapshot('outbound',group,'BOX')[0].caseUnitsOverride,6);
 assert.equal(work.scan('outbound',group,'BOX','ITEM',5200,'each'),'excess');
 assert.equal(work.latest('outbound',group,'BOX').qty,1);
 assert.equal(matchCartonScan(group,'BOX','BOX',0,'case').status,'wrong-unit');
 const ambiguous=createCartonIndex(lines,{productCatalog:[...catalog,{sku:'SOFT-BLK-M',unitsPerCase:8}]});
 assert.deepEqual(cartonCaseSizes(ambiguous.groups.get('ORDER'),'BOX'),[]);
});

test('outbound drafts reproject their original quantity and product without guessing across refreshed RAW',()=>{
 const source=(qty,barcode,sku='STYLE-BLK-M')=>createCartonIndex([
  {group:'ORDER',box:'LABEL',sku,barcode,name:'Coat',qty,verification:{unit:'case',unitsPerCase:qty}},
 ]);
 const work=createCartonWork(()=>100,()=> 'event'),before=source(6,'OLD');
 const first=before.groups.get('ORDER');
 work.connect('outbound','before',before);
 assert.equal(work.scan('outbound',first,'LABEL','OLD',100,'case'),'accepted');
 const draft=work.draftSnapshot(first,'LABEL');
 const newer=source(12,'NEW'),target=newer.groups.get('ORDER');
 work.connect('outbound','after',newer,true);
 assert.equal(work.restoreDraft(target,'LABEL',draft),true);
 assert.deepEqual(work.scopeProgress('outbound',target,'LABEL'),{covered:6,excess:0,unverified:0});
 assert.equal(work.latest('outbound',target,'LABEL').at,100);
 assert.equal(work.latest('outbound',target,'LABEL').value,'OLD');
 assert.equal(work.locked('outbound',target,'LABEL'),false);
 assert.equal(work.reviseCaseUnits(target,'LABEL','event',4),true);
 assert.equal(work.scopeProgress('outbound',target,'LABEL').covered,4);
 const replacement=source(12,'OLD','OTHER-SKU'),other=replacement.groups.get('ORDER');
 work.connect('outbound','replacement',replacement,true);
 assert.equal(work.restoreDraft(other,'LABEL',work.draftSnapshot(target,'LABEL')),true);
 assert.deepEqual(work.scopeProgress('outbound',other,'LABEL'),{covered:0,excess:0,unverified:4});
 assert.equal(work.innerBoxCounts(other,'LABEL').full,1);
 assert.equal(work.rows('outbound',other,'LABEL')[0].actual,0);
});
