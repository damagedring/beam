import {canAdvanceReturnDiscrepancy,returnDiscrepancyNote,returnDiscrepancyStage}
  from '../features/returns/discrepancy-steps.js';

const limit=200;
const maxRows=50_000;
const hidden='[unverified input omitted]';
const mustOmit=['contacts','providerState','referenceWorkbook','siblings','uncapturedActions'];
const optionalOmissions=['unverifiedInput','grade','carton','physicalWaybill','asnWaybill','originalSequence','clockZone','observedAsn','inputSource'];
const stamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const text=(value,max=limit,optional=false)=>typeof value==='string'&&(optional||value.length>0)&&value.length<=max&&value.isWellFormed();
const exact=(value,fields)=>value&&typeof value==='object'&&Object.keys(value).sort().join(',')===fields;
const nullable=(value,max=limit)=>value===null||text(value,max);
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;

function freeze(record){
  for(const value of Object.values(record)){
    if(value&&typeof value==='object'&&!Object.isFrozen(value))freeze(value);
  }
  return Object.freeze(record);
}

export function validatePortableReturns(value){
  const followUp=value&&Object.hasOwn(value,'followUp');
  if(!exact(value,`asnWaybill,batch,completedAt,events,${followUp?'followUp,':''}items,omissions,originalCompletedAt,originalConfirmation,outcome,parentRevisionIds,physicalWaybill,receipt,reference,revisionId,store,workId,workflow`)||
     value.workflow!=='returns'||![value.batch,value.revisionId,value.receipt].every(key=>text(key))||
     !text(value.store,limit,true)||!text(value.workId,900)||!nullable(value.physicalWaybill)||!nullable(value.asnWaybill)||
     typeof value.reference!=='string'||!/^[a-f0-9]{64}$/.test(value.reference)||!stamp(value.completedAt)||!stamp(value.originalCompletedAt)||
     value.completedAt<value.originalCompletedAt||!['matched','difference'].includes(value.outcome)||
     !exact(value.originalConfirmation,'batch,outcome,receipt')||
     !text(value.originalConfirmation.batch)||!['matched','difference'].includes(value.originalConfirmation.outcome)||
     value.originalConfirmation.receipt!==value.receipt||
     value.workId!==JSON.stringify(['return',value.originalConfirmation.batch,value.receipt])||
     !Array.isArray(value.parentRevisionIds)||value.parentRevisionIds.length>1||
     value.parentRevisionIds.some(id=>!text(id)||id===value.revisionId)||
     !Array.isArray(value.items)||!value.items.length||value.items.length>maxRows||
     !Array.isArray(value.events)||!value.events.length||value.events.length>maxRows||
     !Array.isArray(value.omissions)||new Set(value.omissions).size!==value.omissions.length||
     mustOmit.some(item=>!value.omissions.includes(item))||
     value.omissions.some(item=>![...mustOmit,...optionalOmissions].includes(item))||
     followUp&&(value.outcome!=='difference'||!validFollowUp(value.followUp,value.completedAt)))return false;

  let expected=0, actual=0, discrepancy=false, unknown=false;
  const seenCounts=new Map();
  let unknownActual=0,unknownScanned=0;
  for(const item of value.items){
    if(!Array.isArray(item)||item.length!==6||!item.slice(0,3).every((v,i)=>text(v,i===2?1000:limit,true))||
       !amount(item[3])||!amount(item[4])||!['','conflict','unknown'].includes(item[5])||
       item[5]==='unknown'&&!!(item[0]||item[1]||item[2]))return false;
    unknown||=item[5]==='unknown';discrepancy||=item[3]!==item[4]||!!item[5];
    expected+=item[3];actual+=item[4];
    if(item[5]==='unknown')unknownActual+=item[4];
  }
  if(!Number.isSafeInteger(actual)||!Number.isSafeInteger(expected)||!expected)return false;
  const {codes:byBarcode,skus:bySku}=frozenItemIndexes(value.items);
  const ids=new Set();
  let counted=0, previousSequence=0;
  for(const event of value.events){
    if(!exact(event,'assignedAsn,at,barcode,carton,grade,id,inputSource,observedAsn,offsetMinutes,quantity,result,sequence,sku,timezone')||
       !text(event.id)||ids.has(event.id)||!stamp(event.at)||!amount(event.quantity)||!event.quantity||
       !nullable(event.observedAsn)||!nullable(event.carton)||!nullable(event.grade)||!nullable(event.timezone,80)||
       !(event.offsetMinutes===null||Number.isInteger(event.offsetMinutes)&&Math.abs(event.offsetMinutes)<=840)||
       !(event.sequence===null||amount(event.sequence)&&event.sequence>previousSequence)||
       !text(event.barcode,limit,true)||!text(event.sku,limit,true)||!['assigned','pending'].includes(event.result)||
       ![null,'scanner','camera','manual','unified','paste'].includes(event.inputSource)||
       (event.result==='assigned'?event.assignedAsn!==value.receipt:event.assignedAsn!==null||event.observedAsn!==value.receipt)||
       event.barcode===hidden&&!!event.sku)return false;
    if(event.sequence!==null)previousSequence=event.sequence;
    ids.add(event.id);
    unknown||=event.barcode===hidden;
    const redacted=event.barcode===hidden;
    const sku=bySku.get(event.sku),barcode=byBarcode.get(event.barcode);
    if(!redacted&&((event.sku&&!sku)||(event.barcode&&!barcode)||
       (sku&&barcode&&sku!==barcode)||(!sku&&!barcode)))return false;
    if(event.result==='assigned'){
      counted+=event.quantity;
      if(redacted)unknownScanned+=event.quantity;
      else{
        const item=sku??barcode;
        seenCounts.set(item,(seenCounts.get(item)??0)+event.quantity);
      }
    }else discrepancy=true;
  }
  const missing=(key,condition)=>!condition||value.omissions.includes(key);
  return unknownActual===unknownScanned&&
    value.items.every(item=>item[5]==='unknown'||(seenCounts.get(item)??0)===item[4])&&
    counted===actual&&discrepancy===(value.outcome==='difference')&&missing('unverifiedInput',unknown)&&
    missing('physicalWaybill',value.physicalWaybill===null)&&missing('asnWaybill',value.asnWaybill===null)&&
    missing('grade',value.events.some(event=>event.grade===null))&&missing('carton',value.events.some(event=>event.carton===null))&&
    missing('originalSequence',value.events.some(event=>event.sequence===null))&&missing('clockZone',value.events.some(event=>event.timezone===null))&&
    missing('observedAsn',value.events.some(event=>event.observedAsn===null))&&missing('inputSource',value.events.some(event=>event.inputSource===null));
}

function validFollowUp(entries,completedAt){
  if(!Array.isArray(entries)||entries.length<1||entries.length>4)return false;
  let previousAt=completedAt, stage='counted';
  const ids=new Set();
  return entries.every(entry=>{
    if(!exact(entry,'at,id,stage')||!text(entry.id)||ids.has(entry.id)||
       !stamp(entry.at)||entry.at<previousAt||!canAdvanceReturnDiscrepancy(stage,entry.stage))return false;
    previousAt=entry.at;stage=entry.stage;ids.add(entry.id);return true;
  });
}

function projectFollowUp(confirmation,audit){
  if(confirmation.outcome!=='difference'||audit===undefined)return [];
  if(!Array.isArray(audit))return null;
  const note=returnDiscrepancyNote(confirmation),steps=[];
  for(const entry of audit){
    if(entry?.receipt!==confirmation.receipt||entry.note!==note)continue;
    const stage=returnDiscrepancyStage(entry.action);
    if(stage===null)continue;
    if(!Array.isArray(entry.events)||entry.events.length||steps.length>=4)return null;
    steps.push({id:entry.id,at:entry.at,stage});
  }
  return !steps.length||validFollowUp(steps,confirmation.at)?steps:null;
}

function pickText(value,max=limit){return text(value,max)?value:null;}
function projectItems(rows){
  return rows.map(row=>{
    const status=row.conflict||row.unresolved?'conflict':row.unregistered?'unknown':'';
    return status==='unknown'?['','','',row.expected,row.actual,status]:
      [row.sku??'',row.barcode??'',row.name??'',row.expected,row.actual,status];
  });
}

function frozenItemIndexes(items){
  const codes=new Map(),skus=new Map();
  const add=(map,key,item)=>{
    if(key)map.set(key,map.has(key)||item[5]==='conflict'?null:item);
  };
  for(const item of items){add(codes,item[1],item);add(skus,item[0],item);}
  return {codes,skus};
}

function scanIdentifiers(scan,{codes,skus}){
  const barcodeItem=codes.get(scan.barcode),skuItem=skus.get(scan.sku);
  if(scan.kind==='code'){
    const alias=skus.get(scan.barcode);
    // Null is an explicit ambiguous or conflicting key, unlike an absent key.
    if(barcodeItem===null||alias===null||barcodeItem&&alias&&barcodeItem!==alias)return null;
    if(!barcodeItem)return alias?{primary:'sku',sku:scan.barcode,barcode:''}:null;
  }
  if(scan.kind==='sku')return skuItem?{primary:'sku',sku:scan.sku,barcode:barcodeItem===skuItem?scan.barcode:''}:null;
  return barcodeItem?{primary:'barcode',barcode:scan.barcode,sku:skuItem===barcodeItem?scan.sku:''}:null;
}

function captureEvents(assigned,pending,audit,receipt,items,prior){
  const inputs=[...assigned.map(scan=>({scan,pending:false})),...pending.map(scan=>({scan,pending:true}))];
  const earlier=new Map((prior?.events??[]).map(event=>[event.id,event]));
  const observed=new Map(),historicalZones=new Map(),selected=new Set(inputs.map(({scan})=>scan.id));
  // Audit snapshots deliberately omit their arbitrary notes/raw input.
  for(const entry of audit){
    for(const scan of entry.events??[]){
      if(!selected.has(scan.id))continue;
      if(!historicalZones.has(scan.id)&&stamp(iso(scan.at)))historicalZones.set(scan.id,entry);
      if(!observed.has(scan.id)&&entry.receipt&&['스캔','ASN 밖 입력 보류'].includes(entry.action))
        observed.set(scan.id,entry.receipt);
    }
  }
  const indexes=frozenItemIndexes(items);
  // A meaningful cross-lane order needs the recorded monotonic sequence.
  // The effective assigned bucket then held bucket is otherwise explicitly partial.
  const sequences=inputs.map(({scan})=>scan.sequence);
  const knownOrder=sequences.every(n=>Number.isSafeInteger(n)&&n>0)&&new Set(sequences).size===sequences.length;
  if(knownOrder)inputs.sort((a,b)=>a.scan.sequence-b.scan.sequence);
  return inputs.map(({scan,pending:held})=>{
    const identifiers=scanIdentifiers(scan,indexes);
    const old=earlier.get(scan.id);
    const sameObservation=old?.at===iso(scan.at)&&old.quantity===(scan.qty??1);
    const clock=historicalZones.get(scan.id)??(sameObservation?old:null);
    const observedAsn=pickText(scan.holdOrigin)||pickText(observed.get(scan.id))||(sameObservation?old.observedAsn:null);
    return {
      id:scan.id,at:iso(scan.at),sequence:knownOrder?scan.sequence:null,
      quantity:scan.qty??1,result:held?'pending':'assigned',assignedAsn:held?null:receipt,
      observedAsn,
      barcode:identifiers?.barcode??hidden,sku:identifiers?.sku??'',
      grade:pickText(scan.grade)||(sameObservation?old.grade:null),carton:pickText(scan.boxLabel)||(sameObservation?old.carton:null),
      inputSource:['scanner','camera','manual','unified','paste'].includes(scan.inputSource)?scan.inputSource:null,
      timezone:pickText(clock?.timezone,80),offsetMinutes:Number.isInteger(clock?.offsetMinutes)?clock.offsetMinutes:null,
    };
  });
}

// Seal display facts on local Finish. This takes only the owning scope, not
// a workbook; portable reading never invokes reconciliation or a live master.
export function capturePortableReturns({confirmation,reference,rows,assigned,pending=[],audit=[],store='',waybills,prior,revisionId}){
  const {batch,receipt,at,outcome}=confirmation;
  const originalConfirmation=prior?.originalConfirmation??{batch,receipt,outcome};
  const items=projectItems(rows), omissions=[...mustOmit];
  const events=captureEvents(assigned,pending,audit,receipt,items,prior);
  const physicalWaybill=pickText(waybills?.physical), asnWaybill=pickText(waybills?.asn);
  if(physicalWaybill===null)omissions.push('physicalWaybill');
  if(asnWaybill===null)omissions.push('asnWaybill');
  if(events.some(event=>event.grade===null))omissions.push('grade');
  if(events.some(event=>event.carton===null))omissions.push('carton');
  if(events.some(event=>event.sequence===null))omissions.push('originalSequence');
  if(events.some(event=>event.timezone===null))omissions.push('clockZone');
  if(events.some(event=>event.observedAsn===null))omissions.push('observedAsn');
  if(events.some(event=>event.inputSource===null))omissions.push('inputSource');
  if(items.some(item=>item[5]==='unknown')||events.some(event=>event.barcode===hidden))omissions.push('unverifiedInput');
  const record={workflow:'returns',workId:JSON.stringify(['return',originalConfirmation.batch,receipt]),
    originalCompletedAt:prior?.originalCompletedAt??at,completedAt:at,originalConfirmation,
    revisionId,parentRevisionIds:prior?[prior.revisionId]:[],batch,receipt,reference,store,
    outcome,physicalWaybill,asnWaybill,events,items,omissions};
  return validatePortableReturns(record)?freeze(structuredClone(record)):null;
}

export function attachReturnArchive(confirmation,archive){
  if(archive)Object.defineProperty(confirmation,'archive',{value:freeze(archive),enumerable:false,configurable:true});
  return confirmation;
}

export function splitReturnArchive(confirmation,archive,revisionId){
  if(!archive)return confirmation;
  const moved={...archive,batch:confirmation.batch,parentRevisionIds:[archive.revisionId],revisionId};
  return validatePortableReturns(moved)?attachReturnArchive(confirmation,freeze(structuredClone(moved))):confirmation;
}

async function confirmed(checkpoint,scope){
  if(!checkpoint||typeof checkpoint.text!=='string'||checkpoint.text.length>50e6)return {status:'missing'};
  try{
    const saved=JSON.parse(checkpoint.text);
    if(saved?.format!=='beam-return-recovery'||saved.version!==2||saved.source!=='asn-baseline'||
       saved.workspaceId!==scope.workspace||saved.envelope?.format!=='logistics-work-delta'||
       saved.envelope.version!==1)return {status:'unsupported'};
    const work=saved.envelope.work;
    const sheets=[work,...(work?.workSheets??[])].filter(sheet=>sheet.currentBatch===scope.batch);
    if(sheets.length!==1)return {status:sheets.length?'damaged':'missing'};
    const records=(sheets[0].confirmations??[]).filter(entry=>entry.batch===scope.batch&&entry.receipt===scope.receipt);
    if(records.length!==1)return {status:records.length?'damaged':'missing'};
    const confirmation=records[0], value=confirmation.archive;
    if(!value)return {status:'unsupported'};
    if(!validatePortableReturns(value)||value.batch!==scope.batch||value.receipt!==scope.receipt||
       value.outcome!==confirmation.outcome||
       value.completedAt!==confirmation.at)return {status:'damaged'};
    // Physical Finish and later workflow actions are separate evidence. A stored
    // confirmation cannot supply its own follow-up; read it from the owning audit.
    if(Object.hasOwn(value,'followUp')||!returnArchiveMatchesConfirmation(confirmation,value))return {status:'damaged'};
    const followUp=projectFollowUp(confirmation,sheets[0].audit);
    if(!followUp)return {status:'damaged'};
    if(!followUp.length)return {status:'ready',record:value,sealedRevisionId:value.revisionId};
    const followUpRevision=async steps=>{
      const input=new TextEncoder().encode(JSON.stringify(['beam-returns-follow-up-v1',value.revisionId,steps]));
      const digest=await crypto.subtle.digest('SHA-256',input);
      return 'fu-'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    };
    const revisionId=await followUpRevision(followUp);
    const parentRevisionIds=[followUp.length===1?value.revisionId:await followUpRevision(followUp.slice(0,-1))];
    return {status:'ready',record:{...value,followUp,revisionId,parentRevisionIds},sealedRevisionId:value.revisionId};
  }catch{return {status:'damaged'};}
}

export function returnArchiveMatchesConfirmation(confirmation,record=confirmation?.archive){
  const prefix='v2:sha256-chunks:';
  if(!validatePortableReturns(record)||typeof confirmation?.signature!=='string'||
     confirmation.signature.length>50e6||!confirmation.signature.startsWith(prefix))return false;
  try{
    const [reference,batch,receipt,scans,pending]=JSON.parse(confirmation.signature.slice(prefix.length));
    if(reference!==record.reference||batch!==(confirmation.originalBatch??confirmation.batch)||
       receipt!==record.receipt||confirmation.receipt!==record.receipt||confirmation.batch!==record.batch||
       confirmation.outcome!==record.outcome||confirmation.at!==record.completedAt||
       !Array.isArray(scans)||!Array.isArray(pending))return false;
    const selected=[...scans,...pending.filter(scan=>scan.holdOrigin===receipt)];
    if(selected.length!==record.events.length)return false;
    const ids=new Map(selected.map(scan=>[scan.id,scan])),indexes=frozenItemIndexes(record.items);
    return ids.size===selected.length&&record.events.every(event=>{
      const scan=ids.get(event.id);
      const identifiers=scan&&event.barcode!==hidden?scanIdentifiers(scan,indexes):null;
      return scan && (scan.qty??1)===event.quantity&&iso(scan.at)===event.at&&
        (event.sequence===null||event.sequence===scan.sequence)&&
        (event.result==='pending'?scan.holdOrigin===receipt&&!scan.receipt:scan.receipt===receipt)&&
        (event.barcode===hidden||!!identifiers&&event[identifiers.primary]===identifiers[identifiers.primary]&&
          (!event.barcode||event.barcode===identifiers.barcode)&&(!event.sku||event.sku===identifiers.sku));
    });
  }catch{return false;}
}

export function createReturnPortableSource({workspace,readCheckpoint,allowed=()=>true}){
  if(!text(workspace)||typeof readCheckpoint!=='function')throw Error('Invalid Returns archive owner');
  const read=async scope=>{
    if(!allowed())return {status:'unsupported'};
    return confirmed(await readCheckpoint(),scope);
  };
  return {
    // Caller gives the exact B2B work/ASN as confirmed by its selected
    // completion view; this provider never reads active application state.
    async portableSelection(selected,{signal}={}){
      signal?.throwIfAborted();
      if(!text(selected?.batch)||!text(selected?.receipt)||!stamp(selected?.completedAt))
        return {status:'unsupported'};
      const scope={workspace,batch:selected.batch,receipt:selected.receipt};
      let result;
      try {result=await read(scope);} catch{return {status:'unavailable'};}
      signal?.throwIfAborted();
      if(!allowed())return {status:'unsupported'};
      if(result.status!=='ready')return result;
      const record=freeze(result.record);
      if(record.completedAt!==selected.completedAt||selected.revisionId&&result.sealedRevisionId!==selected.revisionId)
        return {status:'changed'};
      const archived=JSON.stringify(record);
      async function isCurrent(){
        if(signal?.aborted||!allowed())return false;
        try {
          const latest=await read(scope);
          return !signal?.aborted&&allowed()&&latest.status==='ready'&&JSON.stringify(latest.record)===archived;
        }catch{return false;}
      }
      return {status:'ready',record,isCurrent};
    },
  };
}
