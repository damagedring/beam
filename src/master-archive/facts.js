import {archiveCanonicalBytes} from '../inspection-archive/canonical-json.js';
import {digestPattern,fail,hashBytes,safeText,shape,workflows} from './master-frame.js';

const id=(type,...parts)=>hashBytes(archiveCanonicalBytes(['beam-master-v1',type,...parts]));
const validDigest=value=>typeof value==='string'&&digestPattern.test(value);
const refsShape='asnWaybill,carton,location,order,receipt,store,waybill';
const refsKeys=refsShape.split(',');
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const readRef=record=>({
 asnWaybill:record.asnWaybill??null,carton:record.carton??null,location:record.location??null,
 order:record.order??null,receipt:record.receipt??null,store:record.store||null,
 waybill:record.untracked?null:record.waybill??record.physicalWaybill??null,
});
export const validFacts=f=>shape(f,'completedAt,events,evidence,parents,refs,revision,run,units,work,workflow')&&
 workflows.includes(f.workflow)&&[f.evidence,f.revision,f.work].every(validDigest)&&
 (f.run===null||validDigest(f.run))&&stamp(f.completedAt)&&Array.isArray(f.parents)&&f.parents.length<=1&&
 f.parents.every(x=>validDigest(x)&&x!==f.revision)&&
 Number.isSafeInteger(f.events)&&f.events>0&&Number.isSafeInteger(f.units)&&f.units>=0&&
 shape(f.refs,refsShape)&&refsKeys.every(k=>f.refs[k]===null||safeText(f.refs[k],512));

export async function archiveWorkFacts({record,contentHash}){
 if(!record||!validDigest(contentHash)||!workflows.includes(record.workflow))fail('invalid-record');
 const key=await id('work',record.workflow,record.workId);
 const revision=await id('revision',key,record.revisionId);
 const parents=await Promise.all((record.parentRevisionIds??[]).map(parent=>id('revision',key,parent)));
 const refs=readRef(record);
 const actual=record.workflow==='blind-returns'?item=>item.quantity:
  record.workflow==='b2c-intake'?item=>item[5]:item=>item[4];
 const units=record.items.reduce((sum,item)=>sum+actual(item),0);
 const facts={
  work:key,revision,parents,refs,workflow:record.workflow,
  run:record.runId===undefined?null:await id('run',record.workflow,record.runId),
  evidence:contentHash,completedAt:new Date(record.completedAt).toISOString(),
  events:(record.effective??record.events).length,units,
 };
 if(!validFacts(facts))fail('invalid-record');
 return facts;
}
export function overlapKind(a,b){
 const x=a.refs,y=b.refs;
 if(a.workflow==='inventory'&&b.workflow==='inventory'&&x.location&&x.location===y.location){
  if((x.carton===null)!==(y.carton===null))return a.run!==b.run?'possible-whole-round':'whole-and-carton';
  return x.carton===y.carton?'same-location-scope':null;
 }
 if(a.workflow==='outbound'&&b.workflow==='outbound')return x.order&&x.order===y.order&&x.carton===y.carton?'same-carton':null;
 const returns=new Set(['returns','blind-returns']);
 if(returns.has(a.workflow)&&returns.has(b.workflow)){
  if(x.receipt&&x.receipt===y.receipt)return 'same-receipt';
  if(x.waybill&&x.waybill===y.waybill&&x.store===y.store)return 'same-waybill';
 }
 if(a.workflow==='b2c-intake'&&b.workflow==='b2c-intake'&&x.receipt&&x.receipt===y.receipt)return 'same-receipt';
 return null;
}

export function hasDistinctSplit(a,b){
 // The current single-inspection schema proves a split only when each ASN
 // or blind return names a different physical waybill. Unknown and same-box
 // references cannot override an overlapping physical count.
 const returns=new Set(['returns','blind-returns']);
 return returns.has(a.workflow)&&returns.has(b.workflow)&&
  !!a.refs.waybill&&!!b.refs.waybill&&a.refs.waybill!==b.refs.waybill;
}
