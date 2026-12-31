import {decodeManagedInventoryState} from '../platform/managed-inventory-record.js';
import { workbook } from './physical-returns-xlsx.js';
import { eventCode, inspectEntry, units } from '../domain/reconcile.js';
// Timestamps are original persisted values. Never use an export-time fallback.
const time=value=>typeof value==='string'?value:Number.isFinite(value)&&Math.abs(value)<=8.64e15?new Date(value).toISOString():'';
const order=events=>events.map((event,index)=>({event,index,at:Date.parse(time(event.at))})).sort((a,b)=>
 (Number.isFinite(a.at)?a.at:Infinity)-(Number.isFinite(b.at)?b.at:Infinity)||a.index-b.index).map(x=>x.event);
const qty=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const row=({at,scope,input,barcode,sku,quantity,status,id,grade,source,originalAt,note,action,observed,actor,sequence})=>
 [time(at),scope,input,barcode,sku,qty(quantity),status,id,grade,source,time(originalAt),note,action,observed,actor,sequence];
const base=(e,scope)=>({at:e.at,scope,input:e.value??e.code??eventCode(e),barcode:e.barcode,sku:e.sku,quantity:e.qty??1,
 id:e.id,grade:e.grade,...(e.entries?{entries:e.entries}:{}),source:e.inputSource??e.source??e.observation?.method,actor:e.operator??e.actor,sequence:e.sequence});
const empty=Object.freeze([]);
export function returnScanHistory({data,events,allScans,audit}) {
 const included=new Set(events),retained=new Set(allScans),counts=new Map(),accepted=[],exceptions=[];
 // Allocate against all surviving scans on the reference, including earlier batches.
 for(const e of order(allScans)){
  const receipt=e.receipt;
  if(!receipt)continue;
  const {row:product,ambiguous}=inspectEntry(data,receipt,empty,e);
  const key=JSON.stringify([receipt,product?.key]);
  const previous=counts.get(key)||0, known=!!product&&!product.conflict&&!product.unresolved&&!ambiguous;
  const covered=known?Math.min(units(e),Math.max(0,product.expected-previous)):0;
  if(known)counts.set(key,previous+units(e));
  if(!included.has(e))continue;
  const b={...base(e,receipt),barcode:product?.barcode??(e.kind==='sku'?'':e.barcode),sku:product?.sku??e.sku,observed:e.scanOutcome,expectedQuantity:known?product.expected:null,carton:e.carton,recordedIdentity:known?{sku:product.sku,barcode:product.barcode}:{sku:e.sku,barcode:null}};
  if(covered)accepted.push({...b,quantity:covered,status:'accepted'});
  if(covered<units(e))exceptions.push({...b,quantity:units(e)-covered,status:known?'excess':ambiguous||product?.conflict||product?.unresolved||e.scanOutcome==='conflict'?'conflict':'unknown'});
 }
 for(const e of events)if(!e.receipt||!retained.has(e))exceptions.push({...base(e,e.holdOrigin),status:'held',observed:e.scanOutcome,recordedIdentity:{sku:e.sku,barcode:null}});
 const auditRows=audit.flatMap(a=>(a.events?.length?a.events:[{}]).map(e=>({
  ...base(e,a.receipt),quantity:e.qty,at:a.at,id:e.id,originalAt:e.at,action:a.action,
  note:a.note,status:/(취소|초기화)/.test(a.action)?'canceled':'',sequence:a.id,actor:a.operator??a.actor,source:e.inputSource,observed:e.scanOutcome,recordedIdentity:{sku:e.sku,barcode:null}
 })));
 return {accepted,exceptions,audit:auditRows,coverage:'returns',workflow:'returns'};
}
function managedInventoryAudit(events,scope,state){
 const effective=events.map(({id,value,at,unit,caseUnitsOverride,innerBox,observation})=>({id,value,at,unit,
  ...(caseUnitsOverride!==undefined?{caseUnitsOverride}:{}),...(innerBox!==undefined?{innerBox}:{}),observation}));
 const decoded=decodeManagedInventoryState(state,effective);
 if(!decoded||events.some((event,index)=>event.qty!==(decoded.events[index].caseUnitsOverride??1)||
  !Number.isSafeInteger(event.covered)||event.covered<0||event.covered>event.qty))throw Error('Invalid managed Inventory scan history');
 const retained=new Set(effective.map(event=>event.id)),originals=new Map(),projected=new Map(),rows=[];
 const asRow=(event,sequence,action,status,at=event.at)=>({
  at,scope,input:event.value,barcode:event.observation.product?.barcode,sku:event.observation.product?.sku,name:event.observation.product?.name,
  quantity:event.caseUnitsOverride??1,id:event.id,
  source:event.observation.method==='paste'?['paste',event.observation.importId,event.observation.importRow].join(' · '):event.observation.method,
  originalAt:event.observation.physicalAt,observed:event.observation.result,action,status,sequence,
  note:[event.unit==='case'?'FULL':'',event.innerBox===undefined?'':'Inner carton: '+event.innerBox].filter(Boolean).join(' · ')
 });
 for(const [index,action] of decoded.managedInventory.audit.entries()){
  const sequence=index+1;
  if(action.kind==='scan'){
   originals.set(action.event.id,action.event);projected.set(action.event.id,action.event);
   rows.push(asRow(action.event,sequence,'scan',retained.has(action.event.id)?'retained':'removed'));
  }else if(action.kind==='undo'){
   rows.push(asRow(projected.get(action.scanId),sequence,'undo','canceled',action.at));
  }else if(action.kind==='reclassify'){
   for(const {scanId,observation} of action.changes){
    const event={...originals.get(scanId),observation};
    projected.set(scanId,event);
    const row=asRow(event,sequence,'reclassify','reclassified',action.at);
    rows.push({...row,note:[row.note,observation.product.name].filter(Boolean).join(' · ')});
   }
  }else if(action.kind==='reconcile'){
   for(const id of action.kept)rows.push(asRow(projected.get(id),sequence,'reconcile','retained',action.at));
   for(const id of action.separated)rows.push(asRow(projected.get(id),sequence,'reconcile','separated',action.at));
  }else rows.push({at:action.at,scope,action:action.kind,note:'Inner carton: '+action.innerBox,sequence});
 }
 return rows;
}
export function cartonScanHistory({events,scope,actions,evidence,mode,managedInventory}) {
 const accepted=[],exceptions=[],finalIds=new Set(events.map(e=>e.id)), scans=new Map(),projected=new Map();
 for(const e of events){
  const b={...base(e,scope),observed:e.observation?.result??e.result,originalAt:e.observation?.physicalAt,name:e.coverageEligible?e.name:e.observation?.product?.name,brand:e.coverageEligible?e.brand:undefined,expectedQuantity:e.coverageEligible?e.expected:null,carton:e.box}, covered=e.covered??0;
  if(managedInventory)b.note=[e.unit==='case'?'FULL':'',e.innerBox===undefined?'':'Inner carton: '+e.innerBox].filter(Boolean).join(' · ');
  if(covered)accepted.push({...b,quantity:covered,status:'accepted'});
  if(covered<e.qty)exceptions.push({...b,quantity:e.qty-covered,status:e.key===null?'unknown':e.coverageEligible?'excess':'unverified'});
 }
 const audit=mode==='inventory'&&managedInventory?managedInventoryAudit(events,scope,managedInventory):(actions??[]).map(a=>{
  if(a.kind==='scan'){scans.set(a.scanId,a);projected.set(a.scanId,a.product);}
  const original=scans.get(a.scanId);
  if(a.kind==='reclassify')projected.set(a.scanId,a.product);
  const product=a.product??projected.get(a.scanId);
  return {at:a.at,scope,input:a.input??original?.input,barcode:product?.barcode,sku:product?.sku,
   quantity:a.quantity??a.before??(a.kind==='reclassify'?original?.quantity:undefined),id:a.scanId,
   source:a.inputSource??original?.inputSource,originalAt:a.kind==='scan'?null:original?.at,
   action:a.kind,status:a.kind==='scan'?(finalIds.has(a.scanId)?'retained':'removed'):a.kind==='undo'?'canceled':a.kind==='reclassify'?'reclassified':'',
   observed:a.outcome,note:a.kind==='adjust'?'Before: '+a.before:a.kind==='reclassify'?[a.product.name,'Inner carton: '+a.innerBox].filter(Boolean).join(' · '):
   a.innerBox===undefined?'':'Inner carton: '+a.innerBox,sequence:a.sequence};
 });
 return {accepted,exceptions,audit,coverage:mode==='inventory'?(managedInventory?'managedInventory':'inventory'):evidence?.partial===false?'complete':actions?.length?'partial':'unavailable',workflow:mode};
}
export function physicalScanHistory(record){
 const accepted=[],exceptions=[];
 for(const e of record.events){
  const b={...base(e,record.waybill),scope:record.waybill,note:record.store,
   ...(record.legacyReference?.order?.grade?{sourceGrade:record.legacyReference.order.grade}:{})};
  if(e.sku&&e.grade)accepted.push({...b,status:'accepted'});
  else exceptions.push({...b,status:'unverified'});
 }
 return {accepted,exceptions,audit:[],coverage:'physical',workflow:'physical'};
}
const labels={
 returns:['저장된 반품 작업 감사 기록 · 미기록 상세는 추가하지 않음','Recorded returns work audit; unavailable details are not reconstructed'],
 complete:['저장된 출고 작업 이력','Recorded outbound action history'],
 partial:['일부 작업 이력만 저장됨 · 누락된 기록은 복원하지 않음','Partial recorded action history; missing events are not reconstructed'],
 unavailable:['저장된 작업 이력이 없음 · 잔존 입력만 제공','No saved action history; surviving inputs only'],
 managedInventory:['저장된 재고 박스 작업 이력 · 분리 및 되돌림 포함','Recorded managed inventory action history, including separated items and undo'],
 inventory:['재고 실사는 취소 이력을 저장하지 않음 · 잔존 입력만 제공','Inventory does not retain cancellation history; surviving inputs only'],
 physical:['실물 반품 검수는 취소 이력을 저장하지 않음 · 잔존 입력만 제공','Physical returns does not retain cancellation history; surviving inputs only'],
};
export function entryColumns(data){
 const columns=new Map();
 for(const events of [data.accepted,data.exceptions,data.audit])for(const e of events)
  for(const [id,cell] of Object.entries(e.entries??{}))columns.set(id,cell.name);
 return columns;
}
export function splitEntrySheets(events,key,sheet,reserved){
 const groups=new Map(),names=new Set(reserved.map(s=>s.toLowerCase()));
 for(const event of events){
  const value=key==='grade'?event.grade:event.entries?.[key]?.value;
  if(!value)continue;
  if(!groups.has(value))groups.set(value,[]);
  groups.get(value).push(event);
  if(groups.size>500)throw Error('Too many worksheets');
 }
 return Array.from(groups,([value,rows])=>{
  const base=value.replace(/[\\/?*:\[\]\u0000-\u001f']/gu,'_').trim()||'_';
  let name,i=0;
  do{
   const suffix=i?' ('+(i+1)+')':'';
   name=base.slice(0,31-suffix.length).replace(/[\ud800-\udbff]$/,'')+suffix;i++;
  }while(names.has(name.toLowerCase())||name.toLowerCase()==='history');
  names.add(name.toLowerCase());
  return sheet(name,rows);
 });
}
export function scanHistoryWorkbook(data,english=false,split){
 const header=english?['Recorded time (original)','Scope','Scanned input','Product barcode','SKU','Quantity','Final status','Scan ID','Grade','Input source / ID','Original scan time','Note','Recorded action','Recorded outcome','Recorded operator','Sequence / audit ID']:
 ['기록 시각 (원본)','검수 범위','입력값','상품 바코드','SKU','수량','최종 상태','스캔 ID','등급','입력 출처 / ID','원래 스캔 시각','비고','기록된 작업','기록된 결과','기록 작업자','순번 / 감사 ID'];
 const koStatus={accepted:'정상',excess:'초과',unknown:'미확인',held:'보류',conflict:'정보 충돌',unverified:'미검증',retained:'잔존',removed:'제거됨',canceled:'취소',separated:'분리',reclassified:'분류 변경'};
 const columns=entryColumns(data);
 if(data.workflow==='physical'&&[...data.accepted,...data.exceptions].some(e=>e.sourceGrade)){
  header[8]=english?'Physical Grade':'실물 등급';
  columns.set('sourceGrade',english?'Source Grade':'기준 등급');
 }
 for(const name of columns.values()){
  let label=name,n=1;
  while(header.includes(label))label=name+' ('+(++n)+')';
  header.push(label);
 }
 const sheet=(name,events)=>({name,header,rows:order(events).map(e=>[
  ...row({...e,status:english?e.status:koStatus[e.status]??e.status}),
  ...Array.from(columns.keys(),id=>id==='sourceGrade'?e.sourceGrade??'':e.entries?.[id]?.value??'')
 ]),numeric:new Set([5])});
 const sheets=[
  sheet(english?'Accepted scans':'정상 스캔',data.accepted.map(({observed,...e})=>e)),
  sheet(english?'Exceptions':'예외 스캔',data.exceptions),
  sheet(english?'Action history':'작업 이력',data.audit),
  {name:english?'Evidence scope':'기록 범위',header:[english?'History availability':'이력 보존 범위'],rows:[[labels[data.coverage][english?1:0]]],numeric:new Set()},
 ];
 if(split)sheets.push(...splitEntrySheets(data.accepted,split,sheet,sheets.map(s=>s.name)));
 return workbook(sheets);
}
export async function downloadScanHistory({host,project,english,isCurrent,scope,split}){
 if(!isCurrent())return false;
 const data=await project();
 if(!data||!isCurrent())return false;
 const blob=scanHistoryWorkbook(data,english,split);
 if(!isCurrent())return false;
 const document=host.ownerDocument,window=document.defaultView,url=window.URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download='beam-scan-history-'+String(scope??'').replace(/[^\p{L}\p{N}_.-]/gu,'-').slice(0,80)+'.xlsx';
 host.append(link);link.click();link.remove();window.setTimeout(()=>window.URL.revokeObjectURL(url),30000);
 return true;
}
