import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadPortableOutbound,validatePortableOutbound} from '../src/inspection-archive/outbound.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {actionSize} from '../src/platform/inspection-action-history.js';
import {outboundWorkingReferenceDigest} from '../src/platform/outbound-working-reference.js';
import {cartonScanHistory,scanHistoryWorkbook} from '../src/export/scan-history-xlsx.js';

const at=Date.UTC(2026,11,30);
const privateUnknown='PRIVATE_UNKNOWN_BC_ALIAS';
const known={sku:'A',barcode:'A1',name:'A product',known:true};
const added={sku:'B',barcode:'B1',name:'B product',known:true};
const unknown={sku:'',barcode:privateUnknown,name:'',known:false};
const row=product=>({group:'ORDER',box:'CARTON',external:'',store:'private-store',country:'',sku:product.sku,barcode:product.barcode,name:product.name,qty:1});
const hidden='[unverified input omitted]';
const baseOmissions=['contacts','providerState','referenceWorkbook','siblings','unverifiedInput'];

async function fixture(){
 const rows=[row(known),row(added)];
 const scopedReference={version:1,before:await outboundWorkingReferenceDigest(rows.slice(0,1)),after:await outboundWorkingReferenceDigest(rows),rows};
 const actions=[
  {kind:'box-open',innerBox:1},
  {kind:'scan',scanId:'a',input:'A1',unit:'each',quantity:1,product:known,outcome:'accepted',innerBox:1},
  {kind:'box-close',innerBox:1},
  {kind:'box-open',innerBox:2},
  {kind:'scan',scanId:'b',input:privateUnknown,unit:'each',quantity:1,product:unknown,outcome:'unexpected',innerBox:2},
  {kind:'reclassify',scanId:'b',scanSequence:5,innerBox:2,product:added,outcome:'accepted',reference:{before:scopedReference.before,after:scopedReference.after}},
  {kind:'box-close',innerBox:2},
 ].map((action,i)=>({...action,id:'action-'+(i+1),sequence:i+1,at:at+i,timezone:'UTC'}));
 const events=[
  {id:'a',value:'A1',at:actions[1].at,unit:'each',innerBox:1,product:known},
  {id:'b',value:privateUnknown,at:actions[4].at,unit:'each',innerBox:2,product:added},
 ];
 const completedAt=new Date(at+60).toISOString();
 const evidence={version:2,count:actions.length,lastId:actions.at(-1).id,bytes:actions.reduce((sum,a)=>sum+actionSize(a),0),partial:false,capped:false,workId:'work'};
 const source={snapshot:{version:5,external:'',items:[['A','A1','A product',1,1,''],['B','B1','B product',1,1,'']],rules:[['',null,null,null],['',null,null,null]]},
  scopedReference,events,evidence,revision:'revision',outcome:'matched',completedAt,lineage:{root:['workspace','outbound','reference','run','ORDER','CARTON'],parent:null,originalCompletedAt:completedAt}};
 const load=(input=source)=>loadPortableOutbound({source:input,readActions:async()=>({status:'ready',actions}),isCurrent:async()=>true});
 return {source,actions,events,load};
}

test('scoped outbound portable v2 preserves explicit new identity, old scan and original unknown redaction through canonical reopen',async()=>{
 const {load}=await fixture();
 const ready=await load();
 assert.equal(ready.status,'ready');
 const {record}=ready;
 assert.equal(record.portableVersion,2);
 assert.equal(record.actionManifest.version,2);
 assert.deepEqual(record.omissions,baseOmissions);
 assert.equal(record.actions[4].product.known,false);
 assert.equal(record.actions[4].input,hidden);
 assert.equal(record.actions[4].product.barcode,'');
 assert.deepEqual(record.actions[5].product,added);
 assert.deepEqual(record.effective[1].product,added);
 assert.equal(record.effective[1].value,hidden);
 assert.ok(!JSON.stringify(record).includes(privateUnknown));
 assert.ok(!JSON.stringify(record).includes('private-store'));
 assert.ok(!('scopedReference' in record));
 assert.equal(validatePortableOutbound(record),true);
 const codec=createInspectionFileCodec({validateProjection:validatePortableOutbound});
 const sealed=await codec.seal(record,{mode:'plain',authorize:()=>true});
 assert.deepEqual((await codec.open(new Blob([sealed.file]),{mode:'plain',authorize:()=>true})).record,record);
});

test('scoped outbound archive rejects tampered source proof, comparison, effective and original identity or downgrade',async()=>{
 const {source,load}=await fixture();
 const {record}=await load();
 function rebytes(value){
  value.actionManifest.bytes=value.actions.reduce((n,a)=>n+actionSize(a),0);
  return value;
 }
 for(const edit of [
  v=>{delete v.portableVersion;},
  v=>{v.actionManifest.version=1;},
  v=>{v.effective[1].value=privateUnknown;},
  v=>{v.actions[4].input=privateUnknown;},
  v=>{v.actions[4].product.barcode=privateUnknown;},
  v=>{v.effective[1].product={...known};},
  v=>{v.effective[1].innerBox=1;},
  v=>{v.actions[5].scanSequence=2;},
  v=>{v.actions[5].innerBox=1;},
  v=>{v.actions[5].reference.after=v.actions[5].reference.before;},
  v=>{v.actions[5].reference.rawFile='private';},
  v=>{v.items[0][4]=2;v.items[1][4]=0;v.outcome='difference';},
  v=>{v.omissions=v.omissions.filter(x=>x!=='unverifiedInput');},
 ]){
  const altered=structuredClone(record);edit(altered);assert.equal(validatePortableOutbound(rebytes(altered)),false);
 }
 for(const edit of [v=>{delete v.actions[4].product;},v=>{delete v.actions[5].reference;},v=>{v.actions[5]=null;}]){
  const altered=structuredClone(record);edit(altered);assert.equal(validatePortableOutbound(altered),false);
 }
 for(const edit of [
  v=>{v.snapshot.version=2;},v=>{delete v.scopedReference;},v=>{v.scopedReference.rows[1].qty=2;},v=>{v.scopedReference.after='c'.repeat(64);},
  v=>{v.snapshot.items[1][3]=2;v.outcome='difference';},v=>{v.scopedReference.rows[1].name='Wrong product';},
 ]){
  const altered=structuredClone(source);edit(altered);assert.notEqual((await load(altered)).status,'ready');
 }
});

test('scoped outbound XLSX separates original unexpected and reference reclassification evidence',async()=>{
 const {actions,events}=await fixture();
 const projected=events.map(e=>({...e,qty:1,covered:1,key:e.id,coverageEligible:true,sku:e.product.sku,barcode:e.product.barcode,name:e.product.name}));
 const result=cartonScanHistory({mode:'outbound',scope:'ORDER',events:projected,actions,evidence:{partial:false}});
 assert.deepEqual(result.accepted.map(e=>[e.id,e.sku]),[['a','A'],['b','B']]);
 const original=result.audit.find(row=>row.id==='b'&&row.action==='scan');
 const resolution=result.audit.find(row=>row.action==='reclassify');
 assert.equal(original.observed,'unexpected');
 assert.equal(original.input,privateUnknown);
 assert.equal(resolution.input,privateUnknown);
 assert.equal(resolution.sku,'B');
 assert.equal(resolution.barcode,'B1');
 assert.equal(resolution.status,'reclassified');
 const bytes=Buffer.from(await scanHistoryWorkbook(result,true).arrayBuffer());
 assert.ok(bytes.includes('reclassify'));
});
