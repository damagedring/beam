import assert from 'node:assert/strict';
import {test} from 'node:test';
import {returnScanHistory,cartonScanHistory,physicalScanHistory,scanHistoryWorkbook} from '../src/export/scan-history-xlsx.js';

test('remaining accepted quantities are chronological with no undo/excess/unknown in first sheet',async()=>{
 const data={raw:[{receipt:'ORDER',barcode:'000123',sku:'=SAFE',name:'Item',qty:3}],sku:[],loc:[]};
 const e=(id,qty,barcode,at,scanOutcome)=>({id,kind:'barcode',qty,barcode,at,scanOutcome,receipt:'ORDER'});
 const first=e('a',1,'000123','2026-01-01T00:00:00Z','accepted'),cross=e('b',4,'000123','2026-01-01T00:00:01Z','excess'),unknown=e('c',1,'ZZ','2026-01-01T00:00:02Z','unknown');
 const events=[unknown,cross,first],audit=[{id:'undo-1',at:'2026-01-01T00:00:03Z',action:'오더 최근 입력 취소',receipt:'ORDER',events:[e('d',1,'000123','2026-01-01T00:00:02Z','accepted')]}];
 const result=returnScanHistory({data,events,allScans:events,audit});
 assert.deepEqual(result.accepted.map(x=>[x.id,x.quantity,x.status]),[['a',1,'accepted'],['b',2,'accepted']]);
 assert.deepEqual(result.exceptions.map(x=>[x.id,x.quantity,x.status]),[['b',2,'excess'],['c',1,'unknown']]);
 assert.equal(result.audit[0].status,'canceled');assert.equal(result.audit[0].id,'d');
 const bytes=Buffer.from(await scanHistoryWorkbook(result,true).arrayBuffer());
 assert.ok(bytes.includes('<t xml:space="preserve">=SAFE</t>'));assert.ok(bytes.includes('<t xml:space="preserve">000123</t>'));assert.ok(!bytes.includes('<f>'));
});
test('outbound split case quantity and actual undo action preserve evidence',()=>{
 const events=[{id:'scan2',at:2000,value:'001',sku:'0001',qty:5,covered:3,key:'K',coverageEligible:true,result:'excess'}];
 const actions=[{kind:'scan',scanId:'scan1',id:'a1',sequence:1,at:1000,input:'001',product:{sku:'0001',barcode:'001'},quantity:1,outcome:'accepted'},{kind:'undo',scanId:'scan1',id:'a2',sequence:2,at:1100,before:1},{kind:'scan',scanId:'scan2',id:'a3',sequence:3,at:2000,input:'001',product:{sku:'0001',barcode:'001'},quantity:5,outcome:'excess'}];
 const r=cartonScanHistory({mode:'outbound',scope:'BOX',events,actions,evidence:{partial:false}});
 assert.deepEqual(r.accepted.map(x=>[x.id,x.quantity]),[['scan2',3]]);assert.equal(r.exceptions[0].quantity,2);
 assert.deepEqual(r.audit.map(x=>[x.action,x.status]),[['scan','removed'],['undo','canceled'],['scan','retained']]);assert.equal(r.audit[1].originalAt,1000);
 const inv=cartonScanHistory({mode:'inventory',scope:'LOC',events,actions:[],evidence:null});
 assert.equal(inv.coverage,'inventory');assert.equal(inv.audit.length,0);
});
test('blind physical accepted units require verified SKU and grade; no fabricated historical cancellations',()=>{
 const r=physicalScanHistory({waybill:'001',store:'Store',events:[{id:'b',sku:'001',code:'=DATA',grade:'A',qty:2,at:'actual'},{id:'u',sku:'',grade:'B',qty:1}]});
 assert.equal(r.accepted[0].quantity,2);assert.equal(r.exceptions[0].status,'unverified');assert.equal(r.audit.length,0);
});
