import {hasDistinctSplit,overlapKind} from './facts.js';
import {fail} from './master-frame.js';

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

function connected(claim,byRevision){
 let next=claim;
 const seen=new Set();
 while(next?.intact.length){
  const {revision,parents}=next.facts;
  if(seen.has(revision))return false;
  seen.add(revision);
  if(!parents.length)return true;
  const candidates=byRevision.get(parents[0])?.filter(x=>x.intact.length);
  if(candidates?.length!==1)return false;
  next=candidates[0];
 }
 return false;
}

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
  for(const c of claims){
   const parent=c.facts.parents[0];
   if(parent&&!byRevision.has(parent))reasons.add('missing-parent');
   if(c.intact.length&&!connected(c,byRevision))reasons.add('ancestry-conflict');
  }
  const selection=selections.get(work);
  const saved=selection&&group.get(selection.claim);
  const inherited=!!saved&&connected(saved,byRevision);
  // A previously verified chosen root/revision is never changed by an
  // unrelated later arrival. A damaged/invalid chosen chain is not counted.
  const representative=inherited?saved:selection?null:
   roots.length===1&&roots[0].intact.length?roots[0]:null;
  const chosen=representative&&((inherited&&selection)||{
   claim:representative.key,reason:'unique-root',
  });
  if(representative&&claims.some(c=>c.facts.parents[0]===representative.facts.revision&&c.intact.length)){
   reasons.add('correction');
  }
  rows.push({work,claims,byRevision,chosen,accepted:representative,prior:inherited,reasons});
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
   reason:row.chosen?.reason??null,claimable:row.claims.filter(claim=>connected(claim,row.byRevision)).map(claim=>claim.key),
   claims:row.claims.map(({files,intact,facts,key})=>({files:files.slice().sort(),intact:intact.slice().sort(),facts,key})),
  };
 });
}

export function verifyDecision({work,claim,reason},catalog){
 const row=catalog.find(value=>value.work===work);
 if(!row?.claimable.includes(claim)||typeof reason!=='string'||!reason.trim()||reason.length>400||!reason.isWellFormed())fail('unresolved-claim');
 return {claim,reason:reason.trim()};
}
