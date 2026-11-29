import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeProductBrands, optionalBrandColumn, scannedProductLabel} from '../src/domain/product-identity.js';
import {masterInfo, reconcile} from '../src/domain/reconcile.js';
import {cartonAdapter, createCartonIndex, matchCartonScan} from '../src/domain/carton-verification.js';

test('existing profile finds one standard brand header without claiming another mapped column',()=>{
 assert.equal(optionalBrandColumn(['SKU','Brand','Name'],{sku:0,name:2}),1);
 assert.equal(optionalBrandColumn(['SKU','Brand','브랜드 명'],{sku:0}),undefined);
 assert.equal(optionalBrandColumn(['SKU','Brand','Maker'],{sku:0,brand:2}),2);
 assert.equal(optionalBrandColumn(['SKU','Brand'],{sku:0,name:1}),undefined);
});
test('badge separates only a verified brand prefix and never invents a brand',()=>{
 assert.deepEqual(scannedProductLabel('Helmut Lang · Relaxed Shirt / Royal Blue','Helmut Lang'),{name:'Relaxed Shirt / Royal Blue',brand:'Helmut Lang'});
 assert.deepEqual(scannedProductLabel('Helmut Langline · Shirt','Helmut Lang'),{name:'Helmut Langline · Shirt',brand:'Helmut Lang'});
 assert.deepEqual(scannedProductLabel('Helmut Lang · Shirt',null),{name:'Helmut Lang · Shirt',brand:''});
 assert.deepEqual(scannedProductLabel('Asymmetric Top','Rick Owens'),{name:'Asymmetric Top',brand:'Rick Owens'});
 assert.equal(mergeProductBrands(['','Rick Owens','RICK OWENS']),'Rick Owens');
 assert.equal(mergeProductBrands(['Yohji Yamamoto','Rick Owens']),null);
});
test('return and carton scopes retain brands, without changing the inspection totals',()=>{
 const sku=[{sku:'A',barcode:'B',name:'Top',brand:'Rick Owens'}];
 const raw=[{...sku[0],receipt:'O',qty:2}];
 const event={kind:'barcode',barcode:'B',receipt:'O'};
 assert.equal(masterInfo({sku,raw},event).brand,'Rick Owens');
 const [row]=reconcile({sku,raw},'O',[event]);
 assert.deepEqual([row.brand,row.actual,row.expected],['Rick Owens',1,2]);
 const adapter=cartonAdapter('outbound');
 const lines=adapter.table('cartonLines',[[],['O','Carton','A','B','Top','Rick Owens','2']],{columns:{receipt:0,id:1,sku:2,barcode:3,name:4,brand:5,qty:6}});
 const group=createCartonIndex(lines).groups.get('O');
 assert.deepEqual([matchCartonScan(group,'Carton','B').brand,group.qty],['Rick Owens',2]);
});

test('outbound uses only unique catalog piece barcodes and preserves case labels, quantities and supplied codes',()=>{
 const productCatalog=[
  {sku:'S1',barcode:'000123'},{sku:'S1',barcode:'000123'},
  {sku:'S2',barcode:'AMB1'},{sku:'S2',barcode:'AMB2'},
  {sku:'S3',barcode:'SHARED'},{sku:'S4',barcode:'SHARED'},
  {sku:'S6',barcode:'CROSS-CARTON'},
 ];
 const adapter=cartonAdapter('outbound');
 const columns={receipt:0,id:1,sku:2,barcode:3,name:4,qty:5,verificationUnit:6,unitsPerCase:7,caseBarcode:8};
 const lines=adapter.table('cartonLines',[[],
  ['ORD','C1','S1','','Top','2','each'],
  ['ORD','C1','S1','000123','Top','1','each'],
  ['ORD','C2','S1','','Top','10','case','10','CASE-S1'],
  ['ORD','C3','S1','OVERRIDE','Top','10','case','10',''],
  ['ORD','C4','S2','','Trousers','2','each'],
  ['ORD','C5','S3','','Gloves','2','each'],
  ['ORD','C6','S6','','Coat','2','each'],
 ],{columns});
 // Parse a second batch separately, as the streaming importer does.
 const conflicting=adapter.table('cartonLines',[[],['ORD','C7','S7','CROSS-CARTON','Cap','2','each']],{columns});
 assert.deepEqual(lines.map(r=>r.barcode),['','000123','','OVERRIDE','','','']);
 const group=createCartonIndex([...lines,...conflicting],{productCatalog}).groups.get('ORD');
 assert.equal(matchCartonScan(group,'C1','000123').expected,3);
 assert.equal(matchCartonScan(group,'C2','000123',0,'case').status,'wrong-unit');
 assert.equal(matchCartonScan(group,'C2','CASE-S1',0,'case').qty,10);
 assert.equal(matchCartonScan(group,'C3','OVERRIDE',0,'case').status,'wrong-unit');
 assert.equal(matchCartonScan(group,'C4','AMB1').status,'unexpected');
 assert.equal(matchCartonScan(group,'C5','SHARED').status,'unexpected');
 assert.equal(matchCartonScan(group,'C6','CROSS-CARTON').status,'unexpected');
 assert.equal(matchCartonScan(group,'C7','CROSS-CARTON').status,'accepted');
});

test('separate catalog brands fill blank scan rows only for an exact unambiguous product',()=>{
 const productCatalog=[
  {sku:'A',barcode:'B',name:'Top',brand:'Catalog Brand'},
  {sku:'C',barcode:'D',name:'Hat',brand:'One'},
  {sku:'C',barcode:'D',name:'Hat',brand:'Two'},
 ];
 const boxes=[
  {sku:'A',barcode:'B',name:'Top',box:'C1'},
  {sku:'A',barcode:'B',name:'Top',box:'C2',brand:'Export Brand'},
  {sku:'A',barcode:'OTHER',name:'Top',box:'C3'},
  {sku:'C',barcode:'D',name:'Hat',box:'C4'},
  {sku:'A',barcode:'',name:'Top',box:'C5'},
 ];
 const group=createCartonIndex(boxes.map(r=>({...r,group:'O',qty:2})),{productCatalog,inferBarcode:false}).groups.get('O');
 assert.equal(matchCartonScan(group,'C1','B').brand,'Catalog Brand');
 assert.equal(matchCartonScan(group,'C2','B').brand,'Export Brand');
 assert.equal(matchCartonScan(group,'C3','OTHER').brand,undefined);
 assert.equal(matchCartonScan(group,'C4','D').brand,undefined);
 assert.equal(matchCartonScan(group,'C5','B').status,'unexpected');
 const [row]=reconcile({sku:productCatalog,raw:[{sku:'A',barcode:'B',name:'Top',receipt:'O',qty:2}]},'O',[]);
 assert.deepEqual(scannedProductLabel(row.name,row.brand),{name:'Top',brand:'Catalog Brand'});
});
