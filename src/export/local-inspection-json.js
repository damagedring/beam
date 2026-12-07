const timestamp=value=>{
 if(typeof value!=='string'&&typeof value!=='number')return null;
 const time=new Date(value);
 return Number.isFinite(time.getTime())?time.toISOString():null;
};
const token=(value,max=260)=>typeof value==='string'&&value.length<=max&&/^[^\u0000-\u001f\u007f]+$/.test(value)?value:null;
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const array=value=>Array.isArray(value)?value:[];

function scan(event,kind,code){
 const id=token(event?.id),at=timestamp(event?.at);
 if(!id||!at)return null;
 const sku=code(event.sku??event.product?.sku);
 const input=code(event.value??event.code??event.barcode??event.sku);
 return {id,at,code:input,sku,
  ...(kind==='carton'
   ? {quantity:event.unit==='case'?count(event.caseUnitsOverride??event.recordedCaseQuantity):1,unit:event.unit==='case'?'case':'each',innerBox:count(event.innerBox)}
   : {quantity:count(event.qty)??1})};
}
function returnSheet(sheet,code){
 if(!sheet)return null;
 const scans=[];
 for(const [field,status] of [['scans','counted'],['pending','pending'],['archivedScans','archived'],['archivedPending','archived-pending']])
  for(const event of array(sheet[field])){
   const item=scan(event,'return',code);
   if(item)scans.push({...item,status,order:token(event.receipt),box:code(event.boxLabel)});
  }
 const confirmations=array(sheet.confirmations).map(c=>({order:token(c?.receipt),at:timestamp(c?.at),
  outcome:c?.outcome==='matched'||c?.outcome==='difference'?c.outcome:null})).filter(c=>c.order&&c.at);
 if(!scans.length&&!confirmations.length)return null;
 return {batch:token(sheet.currentBatch),mode:sheet.searchMode==='b2c'?'b2c':'b2b',scans,confirmations};
}
const sheets=(work,code)=>work?[work,...array(work.workSheets)].map(sheet=>returnSheet(sheet,code)).filter(Boolean):[];

function folderEvidence(folders,covered,code){
 const observations=new Map();
 for(const folder of array(folders))for(const event of array(folder.selection?.observations)){
  if(covered.has(event?.id)||observations.has(event?.id))continue;
  const item=scan(event,'return',code);
  if(!item)continue;
  observations.set(item.id,{...item,batch:token(event.batch),sourceScanId:token(event.sourceScanId),box:code(event.box),
   status:event.pending?'pending':'counted',order:token(event.assignedAsn),observedOrder:token(event.observedAsn),
   grade:code(event.physicalGrade?.code)});
 }
 return [...observations.values()];
}

// The portable file is a review report, not the Work Delta or a restore file.
// Project allowlisted fields only; never serialize a source record or workbook.
export function localInspectionJSON({active,recovered,folders,blind,completed,drafts,intake,failures=[],at}){
 // The completion codec admits identifiers up to 200 characters; preserve
 // spaces, punctuation and Unicode verbatim. Control characters never export.
 let omittedIdentifierFields=0;
 const code=value=>{
  const result=token(value,200);
  if(result===null&&value!==''&&value!==null&&value!==undefined)omittedIdentifierFields++;
  return result;
 };
 const current=sheets(active,code), coveredBatches=new Set([active,...array(active?.workSheets)].map(sheet=>token(sheet?.currentBatch)).filter(Boolean));
 const returns=current.concat(recovered?[recovered,...array(recovered.workSheets)]
  .filter(sheet=>!coveredBatches.has(token(sheet?.currentBatch)))
  .map(sheet=>returnSheet(sheet,code)).filter(Boolean):[]);
 const physical=array(blind).map(r=>({status:r.finishedAt?'completed':'in-progress',completedAt:timestamp(r.finishedAt),
  scans:array(r.events).map(e=>{const item=scan(e,'return',code);return item?{...item,grade:code(e.grade),
   sourceScanId:token(e.source)}:null;}).filter(Boolean)})).filter(r=>r.scans.length);
 const coveredEvents=new Set([...returns,...physical].flatMap(sheet=>sheet.scans.map(e=>e.id)));
 const records={
  returns,folderEvidence:folderEvidence(folders,coveredEvents,code),blindReturns:physical,
  completedOutbound:[],completedInventory:[],
  outboundDrafts:array(drafts).map(d=>({order:token(d.order),box:token(d.box),savedAt:timestamp(d.savedAt),
   scans:array(d.events).map(e=>scan(e,'carton',code)).filter(Boolean)})),
  intake:array(intake).map(s=>({order:token(s.receipt),at:timestamp(s.at),expected:count(s.expected),counted:count(s.recorded),
   items:array(s.counts).map(([item,qty])=>({code:code(item),quantity:count(qty)}))})),
 };
 for(const {entry,record} of array(completed)){
  const target=entry.kind==='outbound'?records.completedOutbound:records.completedInventory;
  target.push({orderOrLocation:token(entry.group),box:token(entry.box),externalOrder:token(entry.external),
   revision:token(entry.revision),completedAt:timestamp(record.completedAt),outcome:record.outcome,
   scans:record.events.map(e=>scan(e,'carton',code)).filter(Boolean),
   comparison:record.snapshot?.items.map(([sku,barcode,,expected,actual,status])=>
    ({sku:code(sku),barcode:code(barcode),expected:count(expected),actual:count(actual),status}))??null});
 }
 const size=Object.values(records).reduce((sum,list)=>sum+list.length,0);
 const envelope={format:'beam-local-inspection-report',version:1,exportedAt:at,importSupported:false,unavailableSources:failures,...(omittedIdentifierFields?{omittedIdentifierFields}:{}),records};
 const json=JSON.stringify(envelope);
 if(new TextEncoder().encode(json).length>50_000_000)throw Error('Inspection archive too large');
 return {json,size,at,partial:failures.length>0||omittedIdentifierFields>0};
}
