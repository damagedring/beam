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


const append=(map,key,value)=>{
 const list=map.get(key);
 if(list)list.push(value);
 else map.set(key,[value]);
};
export const overlapPair=(a,b)=>[a,b].sort().join(':');
export const claimKey=f=>f.revision+':'+f.evidence;
const order=(a,b)=>a<b?-1:a>b?1:0;
const reasonRank=new Map(['missing-parent','ancestry-conflict','revision-conflict','multiple-roots','fork','correction','overlap','overlap-density','damaged']
 .map((reason,index)=>[reason,index]));

function workClaims(entries,damaged){
 const works=new Map();
 for(const e of entries){
  if(!e.facts)continue;
  const f=e.facts;
  let group=works.get(f.work);
  if(!group){group=new Map();works.set(f.work,group);}
  const key=claimKey(f);
  let claim=group.get(key);
  if(!claim){claim={facts:f,key,files:[],intact:[]};group.set(key,claim);}
  claim.files.push(e.hash);
  if(!damaged.has(e.hash))claim.intact.push(e.hash);
 }
 return works;
}

function ancestorLookup(byRevision,trusted){
 const preferred=new Map(trusted.map(key=>[key.slice(0,64),key]));
 const available=new Map([...byRevision].map(([revision,claims])=>[revision,claims.filter(c=>c.intact.length)]));
 return parent=>{
  const options=available.get(parent)??[];
  const anchor=preferred.get(parent);
  return anchor?options.find(c=>c.key===anchor):options.length===1?options[0]:null;
 };
}
function walkClaim(claim,parent,memo){
 let node=claim,valid=false;
 const visited=new Set(),proof=[];
 while(node?.intact.length){
  if(memo?.has(node.key)){valid=memo.get(node.key);break;}
  const revision=node.facts.revision;
  if(visited.has(revision))break;
  visited.add(revision);proof.push(node.key);
  if(!node.facts.parents.length){valid=true;break;}
  node=parent(node.facts.parents[0]);
 }
 if(memo)for(const key of proof)memo.set(key,valid);
 return {valid,proof};
}
const completeChain=(claim,parent)=>{
 const {valid,proof}=walkClaim(claim,parent);
 return valid?proof:null;
};
const sameChain=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((key,i)=>key===b[i]);

function model(works,selections){
 const rows=[];
 for(const [work,group] of works){
  const claims=[...group.values()].sort((a,b)=>order(a.key,b.key));
  const byRevision=new Map(),byParent=new Map(),reasons=new Set();
  for(const claim of claims){
   const f=claim.facts;
   append(byRevision,f.revision,claim);
   append(byParent,f.parents[0]??null,claim);
   if(!claim.intact.length)reasons.add('damaged');
  }
  const roots=byParent.get(null)??[];
  if(roots.length>1)reasons.add('multiple-roots');
  if([...byRevision.values()].some(values=>values.length>1))reasons.add('revision-conflict');
  if([...byParent].some(([key,values])=>key!==null&&new Set(values.map(v=>v.facts.revision)).size>1))reasons.add('fork');
  const selection=selections.get(work);
  const parentOf=ancestorLookup(byRevision,selection?.lineage??[]),memo=new Map();
  for(const c of claims){
   const parent=c.facts.parents[0];
   if(parent&&!byRevision.has(parent))reasons.add('missing-parent');
   if(c.intact.length&&!walkClaim(c,parentOf,memo).valid)reasons.add('ancestry-conflict');
  }
  const saved=selection&&group.get(selection.claim);
  const previous=selection?.lineage;
  const inherited=!!saved&&sameChain(completeChain(saved,parentOf),previous);
  // A previously verified chosen root/revision is never changed by an
  // unrelated later arrival. A damaged/invalid chosen chain is not counted.
  const representative=inherited?saved:selection?null:
   roots.length===1&&roots[0].intact.length?roots[0]:null;
  const chosen=representative&&((inherited&&selection)||{
   claim:representative.key,reason:'unique-root',lineage:[representative.key],
  });
  if(representative&&claims.some(c=>c.facts.parents[0]===representative.facts.revision&&c.intact.length)){
   reasons.add('correction');
  }
  rows.push({work,claims,chosen,accepted:representative,prior:inherited,reasons,claimable:claims.filter(c=>memo.get(c.key)).map(c=>c.key)});
 }
 return rows.sort((a,b)=>order(a.work,b.work));
}

function establishOverlaps(rows,decisions){
 // Group coarse references so unrelated orders do not enter the pair loop.
 const buckets=new Map(),seen=new Set();
 for(const row of rows){
  const keys=new Set();
  const evidence=row.accepted?[row.accepted]:row.claims.filter(c=>c.intact.length);
  for(const {facts:{workflow,refs:r}} of evidence){
   if(workflow==='inventory')keys.add(JSON.stringify(['location',r.location]));
   if(workflow==='outbound')keys.add(JSON.stringify(['outbound',r.order,r.carton]));
   if(r.receipt)keys.add(JSON.stringify(['receipt',r.receipt]));
   if(r.waybill)keys.add(JSON.stringify(['waybill',r.store,r.waybill]));
  }
  for(const key of keys)append(buckets,key,row);
 }
 for(const bucket of buckets.values()){
  if(bucket.length>64){
   const priors=bucket.filter(row=>row.prior);
   for(const row of bucket){
    row.reasons.add('overlap-density');
    if(priors.length!==1||row!==priors[0])row.overlapHeld=true;
   }
   continue;
  }
  for(let i=0;i<bucket.length;i++)for(let j=i+1;j<bucket.length;j++){
   const a=bucket[i],b=bucket[j],pair=overlapPair(a.work,b.work);
   if(seen.has(pair))continue;
   seen.add(pair);
   const af=(a.accepted?[a.accepted]:a.claims).filter(c=>c.intact.length);
   const bf=(b.accepted?[b.accepted]:b.claims).filter(c=>c.intact.length);
   let kind=null;
   for(const x of af)for(const y of bf)kind=kind??overlapKind(x.facts,y.facts);
   if(!kind)continue;
   const decision=decisions.get(pair);
   const applies=decision&&a.accepted?.key===decision.a&&b.accepted?.key===decision.b;
   if(applies&&decision.choice==='separate-round'&&kind!=='whole-and-carton')continue;
   if(applies&&decision.choice==='split'&&hasDistinctSplit(a.accepted.facts,b.accepted.facts))continue;
   if(applies&&decision.keep){
    const other=decision.keep===a.work?b:a;
    other.suppressed=true;
    other.relations??=[];
    other.relations.push({kind,pair,resolution:decision.choice});
    continue;
   }
   for(const x of [a,b]){
    x.reasons.add('overlap');
    x.relations??=[];
    x.relations.push({kind,pair,resolution:null});
   }
   if(!(b.prior&&!a.prior))b.overlapHeld=true;
   if(!(a.prior&&!b.prior))a.overlapHeld=true;
  }
 }
}

export function reconcileMaster(entries,selections,decisions,damaged=new Set()){
 const rows=model(workClaims(entries,damaged),selections);
 establishOverlaps(rows,decisions);
 return rows.map(row=>{
  const current=row.accepted,selected=current&&!row.overlapHeld&&!row.suppressed?current:null;
  const preview=selected??current??row.claims[0];
  return {work:row.work,status:row.suppressed?'excluded':selected?'accepted':'held',
   reasons:[...row.reasons].sort((a,b)=>reasonRank.get(a)-reasonRank.get(b)),relations:row.relations??[],
   facts:preview.facts,selected:selected?.key??null,chosen:current?.key??null,
   reason:row.chosen?.reason??null,
   claimable:row.claimable,chosenLineage:row.chosen?.lineage??[],

   claims:row.claims.map(({files,intact,facts,key})=>({files:files.slice().sort(),intact:intact.slice().sort(),facts,key})),
  };
 });
}

export function verifyDecision({work,claim,reason},catalog){
 const row=catalog.find(value=>value.work===work);
 if(!row?.claimable.includes(claim)||typeof reason!=='string'||!reason.trim()||reason.length>400||!reason.isWellFormed())fail('unresolved-claim');
 const byRevision=new Map();
 for(const evidence of row.claims)append(byRevision,evidence.facts.revision,evidence);
 const lineage=completeChain(row.claims.find(e=>e.key===claim),ancestorLookup(byRevision,row.chosenLineage));
 if(!lineage)fail('unresolved-claim');
 return {claim,reason:reason.trim(),lineage};
}
