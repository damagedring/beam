import { actionSize,actionsPerPage,isInspectionEvidence,validateActionCoverage } from '../platform/inspection-action-history.js';
import { validCapturedProduct,scopedOutboundReferenceMatchesArchive,scopedOutboundActionMatchesReference } from '../platform/inspection-completion-record.js';
import { decodeOutboundScopedReference,outboundScopedReferenceProof } from '../platform/outbound-working-reference.js';
import { archiveCanonicalBytes } from './canonical-json.js';

const hidden='[unverified input omitted]';
const baseOmissions=['contacts','providerState','referenceWorkbook','siblings'];
const permittedOmissions=[...baseOmissions,'unverifiedInput'];
const checked=(value,max=200)=>typeof value==='string'&&!!value.length&&value.length<=max&&value.isWellFormed();
const exact=(value,fields)=>value&&typeof value==='object'&&Object.keys(value).sort().join(',')===fields;
const pick=(from,keys)=>Object.fromEntries(keys.filter(key=>from?.[key]!==undefined).map(key=>[key,from[key]]));
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value));
const unknown={sku:'',barcode:'',name:'',known:false};

function product(value){
  return value?.known ? pick(value,['sku','barcode','name','brand','known']) : unknown;
}

function projectEvent(value,redacted=false){
  const row=pick(value,['id','value','at','unit','caseUnitsOverride','recordedCaseQuantity','innerBox']);
  if(value.product)row.product=product(value.product);
  if(!row.product?.known||redacted)row.value=hidden;
  return row;
}

function projectAction(value){
  const row=pick(value,['id','sequence','at','timezone','kind','scanId','scanSequence','before','quantity','unit','outcome','innerBox','inputSource']);
  if(value.kind==='scan'){
    row.product=product(value.product);
    row.input=value.product?.known?value.input:hidden;
  }else if(value.kind==='reclassify'){
    row.product=product(value.product);
    row.reference=pick(value.reference,['before','after']);
  }
  return row;
}

function validProduct(value){
  if(!value)return true;
  if(!validCapturedProduct(value))return false;
  const copy=product(value);
  return Object.keys(copy).length===Object.keys(value).length && Object.entries(copy).every(([key,v])=>value[key]===v);
}

export function validatePortableOutbound(value){
  const scoped=value?.portableVersion===2;
  const fields='actionManifest,actions,carton,completedAt,effective,items,omissions,order,originalCompletedAt,outcome,parentRevisionIds,'+
    (scoped?'portableVersion,':'')+'revisionId,rules,runId,workId,workflow';
  if(!exact(value,fields)||
     value.workflow!=='outbound'||typeof value.workId!=='string'||!/^[0-9a-f]{64}$/.test(value.workId)||
     [value.order,value.carton,value.revisionId,value.runId].some(item=>!checked(item))||
     !date(value.originalCompletedAt)||!date(value.completedAt)||value.completedAt<value.originalCompletedAt||
     !['matched','difference'].includes(value.outcome)||
     !Array.isArray(value.omissions)||new Set(value.omissions).size!==value.omissions.length||
     !baseOmissions.every(item=>value.omissions.includes(item))||value.omissions.some(item=>!permittedOmissions.includes(item))||
     !Array.isArray(value.parentRevisionIds)||value.parentRevisionIds.length>1||value.parentRevisionIds.some(item=>!checked(item)||item===value.revisionId)||
     !Array.isArray(value.actions)||!Array.isArray(value.effective)||!value.effective.length||
     !Array.isArray(value.items)||!value.items.length||!Array.isArray(value.rules)||value.rules.length!==value.items.length||
     !isInspectionEvidence(value.actionManifest)||value.actionManifest.version!==(scoped?2:1)||value.actionManifest.partial||
     !exact(value.actionManifest,'bytes,capped,count,lastId,partial,version,workId'))return false;

  const owns=(row,project)=>row&&Object.keys(row).sort().join(',')===Object.keys(project(row)).sort().join(',');
  const scans=new Set();
  const redacted=new Set(scoped?value.actions.filter(row=>row?.kind==='scan'&&!row.product?.known).map(row=>row.scanId):[]);
  for(const row of value.effective){
    if(!owns(row,entry=>projectEvent(entry,redacted.has(entry.id)))||!validProduct(row.product)||!checked(row.id)||scans.has(row.id)||!Number.isSafeInteger(row.at)||
       ((!row.product?.known||redacted.has(row.id))?row.value!==hidden:!checked(row.value)))return false;
    scans.add(row.id);
  }
  let transitions=0;
  for(const row of value.actions){
    if(!row||row.kind==='reclassify'&&(!scoped||!exact(row.reference,'after,before')||
      ![row.reference.before,row.reference.after].every(digest=>typeof digest==='string'&&/^[a-f0-9]{64}$/u.test(digest))||
      row.reference.before===row.reference.after||!row.product?.known))return false;
    if(row.kind==='reclassify')transitions++;
    if(!owns(row,projectAction)||!Number.isSafeInteger(row.at)||!validProduct(row.product)||
      row.kind==='scan'&&!row.product?.known&&row.input!==hidden)return false;
  }
  if(scoped&&(transitions!==1||!value.omissions.includes('unverifiedInput')))return false;
  if(!validateActionCoverage(value.actions,value.actionManifest,value.effective))return false;

  let actual=0,unknownCount=0,hasDifference=false;
  const itemCounts=new Map();
  if(scoped)for(const row of value.effective){
    const quantity=row.caseUnitsOverride??row.recordedCaseQuantity??1;
    if(!row.product?.known){unknownCount+=quantity;if(!Number.isSafeInteger(unknownCount))return false;}
    else{
      const key=JSON.stringify([row.product.sku,row.product.barcode]),count=(itemCounts.get(key)??0)+quantity;
      if(!Number.isSafeInteger(count))return false;
      itemCounts.set(key,count);
    }
  }
  for(let i=0;i<value.items.length;i++){
    const item=value.items[i],rule=value.rules[i];
    if(!Array.isArray(item)||item.length!==6||
       item.slice(0,3).some((code,j)=>typeof code!=='string'||code.length>(j===2?1000:200))||
       !amount(item[3])||!amount(item[4])||!['','conflict','unknown'].includes(item[5])||
       item[5]==='unknown'&&(item[0]||item[1]||item[2])||
       value.outcome==='matched'&&(item[3]!==item[4]||item[5])||
       rule!==null&&(!Array.isArray(rule)||rule.length!==4||typeof rule[0]!=='string'||rule[0].length>200||
         rule.slice(1).some(n=>n!==null&&(!Number.isSafeInteger(n)||n<1))))return false;
    if(scoped){
      if(item[3]!==item[4]||item[5])hasDifference=true;
      if(item[5]==='unknown'){if(item[3]!==0)return false;unknownCount-=item[4];}
      else if(item[4]){
        const key=JSON.stringify(item.slice(0,2)),remainder=(itemCounts.get(key)??0)-item[4];
        if(remainder<0)return false;
        if(remainder===0)itemCounts.delete(key);else itemCounts.set(key,remainder);
      }
    }
    actual+=item[4];
    if(!Number.isSafeInteger(actual))return false;
  }
  const total=value.effective.reduce((sum,row)=>sum+(row.caseUnitsOverride??row.recordedCaseQuantity??1),0);
  return Number.isSafeInteger(total)&&total===actual&&(!scoped||(!itemCounts.size&&unknownCount===0&&hasDifference===(value.outcome==='difference')));
}

export async function loadPortableOutbound({source,readActions,isCurrent},{signal}={}){
  signal?.throwIfAborted();
  const evidence=source.evidence;
  const scoped=source.snapshot?.version===5;
  if(![2,5].includes(source.snapshot?.version)||!isInspectionEvidence(evidence)||evidence.version!==(scoped?2:1)||
    !!source.scopedReference!==scoped||evidence.partial||!evidence.count)return {status:'unsupported'};
  const actions=[];
  for(let index=0;index<Math.ceil(evidence.count/actionsPerPage);index++){
    const result=await readActions(evidence,index);
    signal?.throwIfAborted();
    if(result.status!=='ready')return {status:result.status};
    actions.push(...result.actions);
  }
  if(!validateActionCoverage(actions,evidence,source.events))return {status:'invalid'};
  if(scoped){
    const reference=decodeOutboundScopedReference(source.scopedReference,source.lineage.root[4],source.lineage.root[5]);
    if(!reference||!scopedOutboundActionMatchesReference(reference,actions)||
       !scopedOutboundReferenceMatchesArchive(reference,source.snapshot,source.events,source.outcome)||
       !await outboundScopedReferenceProof(reference))return {status:'invalid'};
    signal?.throwIfAborted();
  }
  if(!await isCurrent())return {status:'changed'};
  signal?.throwIfAborted();
  const projected=actions.map(projectAction);
  const redacted=new Set(scoped?actions.filter(row=>row.kind==='scan'&&!row.product?.known).map(row=>row.scanId):[]);
  const effective=source.events.map(row=>projectEvent(row,redacted.has(row.id)));
  const omissions=projected.some(row=>row.input===hidden)||effective.some(row=>row.value===hidden)?
    [...baseOmissions,'unverifiedInput']:[...baseOmissions];
  const work=await crypto.subtle.digest('SHA-256',archiveCanonicalBytes(['beam-outbound-work-v1',...source.lineage.root]));
  const workId=Array.from(new Uint8Array(work),byte=>byte.toString(16).padStart(2,'0')).join('');
  const actionManifest={...pick(evidence,['version','count','partial','capped','lastId','workId']),
    bytes:projected.reduce((count,row)=>count+actionSize(row),0)};
  const record={
    ...(scoped?{portableVersion:2}:{}),workflow:'outbound',workId,runId:source.lineage.root[3],revisionId:source.revision,
    parentRevisionIds:source.lineage.parent?[source.lineage.parent]:[],
    originalCompletedAt:source.lineage.originalCompletedAt,completedAt:source.completedAt,
    order:source.lineage.root[4],carton:source.lineage.root[5],outcome:source.outcome,omissions,
    items:source.snapshot.items.map(item=>item[5]==='unknown'?['','','',...item.slice(3)]:item.slice()),
    rules:source.snapshot.rules.map((rule,index)=>source.snapshot.items[index][5]==='unknown'?null:rule?.slice()??null),
    effective,actions:projected,actionManifest,
  };
  signal?.throwIfAborted();
  return validatePortableOutbound(record)?{status:'ready',record,isCurrent}:{status:'invalid'};
}
