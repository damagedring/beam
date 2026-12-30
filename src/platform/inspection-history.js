import {outboundScopedReferenceProof} from './outbound-working-reference.js';
import { inventoryWorkingReferenceDigest } from './inventory-working-reference.js';
import { loadPortableInventory } from '../inspection-archive/inventory.js';
import { loadPortableOutbound } from '../inspection-archive/outbound.js';
import { correctionHeadKind, correctionScope, originalSummaryKey, validCorrectionHead, isCorrectionSlot } from './carton-completion-lineage.js';
import { createIndexedRecoveryStore } from './indexed-recovery.js';
import { completionDatabase } from './completion-deliveries.js';
import { completionRetentionMs, decodeInspectionCompletion, isCompletionSummary, validCaseQuantity, scopedOutboundActionMatchesReference, scopedOutboundSummaryMatchesCompletion } from './inspection-completion-record.js';
import { actionsPerPage, decodeInspectionActionPage, inspectionActionPageKey, isInspectionEvidence, validateActionCoverage } from './inspection-action-history.js';

const kinds=['outbound','inventory'];
const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const maxRows=200000;

// Save only what was shown on the selected scope at completion, never the workbook.
export function captureInspectionHistory({group,rows}) {
  if(!Array.isArray(rows)||!rows.length||rows.length>maxRows)return undefined;
  let budget=1_500_000;
  const items=[];
  for(const row of rows) {
    if(!row||!amount(row.expected)||!amount(row.actual))return undefined;
    const codes=[text(row.sku,200),text(row.barcode,200),text(row.name,1000)];
    budget-=codes.reduce((n,code)=>n+code.length,0)+32;
    if(budget<0)return undefined;
    items.push([...codes,row.expected,row.actual,row.conflict?'conflict':row.unregistered?'unknown':'']);
  }
  return {version:1,external:text(group?.external,200),items};
}

// Unlike the legacy projection, current Outbound evidence must identify
// clipped scope or product fields instead of silently changing a code.
export function captureOutboundInspection({group,box,rows,scopedReference}) {
  const overflow = (value, max) => typeof value === 'string' && value.length > max;
  if ([group?.external,group?.id,box].some(value => overflow(value,200))) return {snapshotStatus:'clipped'};
  if (!Array.isArray(rows) || rows.length > maxRows) return {snapshotStatus:'omitted'};
  const planned = group?.boxes?.get(box);
  for (const row of rows) {
    const item = planned?.get(row?.key);
    if (overflow(row?.sku,200) || overflow(row?.barcode,200) || overflow(row?.name,1000) ||
        overflow(item?.caseInput?.code ?? item?.verification?.caseBarcode,200)) return {snapshotStatus:'clipped'};
  }
  const snapshot = captureInspectionHistory({group,rows});
  if (!snapshot) return {snapshotStatus:'omitted'};
  let rulesBudget = 500_000;
  const rules = rows.map(row => {
    const item = planned?.get(row.key);
    const pack = item?.catalogPack ?? null;
    const units = item?.verification?.unit === 'case' ? item.verification.unitsPerCase : null;
    const code = item?.caseInput?.code ?? item?.verification?.caseBarcode ?? '';
    const hint = item?.caseInput?.hint ?? null;
    rulesBudget -= 32 + code.length;
    return item ? [code, hint, units, pack] : null;
  });
  if (rulesBudget < 0 || rules.some(value => !validRule(value))) return {snapshotStatus:'omitted'};
  return {archive:{...snapshot,version:scopedReference?5:2,rules}};
}

function validRule(rule) {
  return rule === null || Array.isArray(rule) && rule.length === 4 &&
    typeof rule[0] === 'string' && rule[0].length <= 200 &&
    rule.slice(1).every(value => value === null || validCaseQuantity(value));
}

export function captureInventoryInspection({group,box,rows,managedInventory}) {
  if([group?.id,group?.external,box].some(value=>typeof value==='string'&&value.length>200)||
    rows?.some(row=>row.sku?.length>200||row.barcode?.length>200||row.name?.length>1000))return {snapshotStatus:'clipped'};
  const snapshot=captureInspectionHistory({group,rows});
  return snapshot?{archive:{...snapshot,version:managedInventory?4:3}}:{snapshotStatus:'omitted'};
}

export function readInspectionSnapshot(value){
  if(![1,2,3,4,5].includes(value?.version)||typeof value.external!=='string'||value.external.length>200||
    !Array.isArray(value.items)||!value.items.length||value.items.length>maxRows)return null;
  let budget=1_500_000;
  for(const row of value.items){
    if(!Array.isArray(row)||row.length!==6||![200,200,1000].every((max,i)=>typeof row[i]==='string'&&row[i].length<=max)||
      !amount(row[3])||!amount(row[4])||!['','conflict','unknown'].includes(row[5]))return null;
    budget-=row[0].length+row[1].length+row[2].length+32;
    if(budget<0)return null;
  }
  if(value.version===4&&Object.keys(value).sort().join(',')!=='external,items,version')return null;
  if(value.version===5&&Object.keys(value).sort().join(',')!=='external,items,rules,version')return null;
  if (value.version === 2||value.version===5) {
    if (!Array.isArray(value.rules) || value.rules.length !== value.items.length) return null;
    let rulesBudget = 500_000;
    for (const rule of value.rules) {
      if (!validRule(rule)) return null;
      rulesBudget -= 32 + (rule?.[0].length ?? 0);
      if (rulesBudget < 0) return null;
    }
  }
  return value;
}

function scopeOf(key,workspaceId) {
  try{
    const parts=JSON.parse(key);
    if(!Array.isArray(parts)||parts.length!==7||parts[0]!=='inspection-summary'||parts[1]!==workspaceId||
      !kinds.includes(parts[2])||parts.slice(3,6).some(x=>typeof x!=='string'||!x)||
      parts[6]!==null&&(typeof parts[6]!=='string'||!parts[6]))return null;
    return parts;
  }catch{return null;}
}

export function createInspectionHistory(workspaceId,{
  store=createIndexedRecoveryStore(undefined,completionDatabase),
  now=Date.now, range=(start,end)=>IDBKeyRange.bound(start,end),
}={}) {
  const current=entry=>Date.parse(entry?.completedAt)>now()-completionRetentionMs;
  const bodyKey = scope => JSON.stringify(['inspection-record',...scope.slice(1)]);
  async function readResult(entry) {
    const scope=scopeOf(entry?.key,workspaceId);
    if(!scope)return {status:'missing'};
    const key=bodyKey(scope);
    try {
      const raw=await store.read(key);
      if(!raw||raw.key!==key)return {status:'missing'};
      if(Number.isFinite(Date.parse(raw.completedAt))&&!current(raw))return {status:'expired'};
      if(raw.revision!==entry.revision)return {status:'changed'};
      const decoded=decodeInspectionCompletion(raw,scope[2]);
      if(decoded.status!=='ready')return {status:'unsupported'};
      const candidate=readInspectionSnapshot(raw.archive);
      // A managed snapshot cannot be interpreted without its validated audit,
      // nor can a managed completion silently fall back to the legacy shape.
      const managedInventory=decoded.completion.managedInventory;
      const managedReference=decoded.completion.managedReference;
      if(managedInventory?.version===2){
        const transition=managedInventory.audit.find(action=>action.kind==='reclassify');
        if(!transition||await inventoryWorkingReferenceDigest(managedReference)!==transition.reference.after)return {status:'unsupported'};
      }
      const scopedReference=decoded.completion.scopedReference;
      if(scopedReference){
        if(!await outboundScopedReferenceProof(scopedReference))return {status:'unsupported'};
        const evidence=raw.evidence,actions=[];
        for(let page=0;page<Math.ceil(evidence.count/actionsPerPage);page++){
          const result=await readActions(entry,evidence,page,raw);
          if(result.status!=='ready')return {status:result.status};
          actions.push(...result.actions);
        }
        if(!validateActionCoverage(actions,evidence,decoded.completion.events)||!scopedOutboundActionMatchesReference(scopedReference,actions))return {status:'unsupported'};
      }
      const snapshot=candidate&&((candidate.version===4)===!!managedInventory)&&((candidate.version===5)===!!scopedReference)?candidate:null;
      const snapshotStatus=snapshot
        ? snapshot.version===1&&snapshot.items.some(row=>row[0].length===200||row[1].length===200||row[2].length===1000)
          ? 'legacy-limits' : 'ready'
        : raw.snapshotStatus || (raw.archive ? 'invalid' : 'legacy');
      return {status:'ready',record:{outcome:decoded.completion.outcome,completedAt:decoded.completion.completedAt,
        snapshot,snapshotStatus,events:decoded.completion.events,evidence:raw.evidence,...(managedInventory?{managedInventory}:{}),...(managedReference?{managedReference}:{}),...(scopedReference?{scopedReference}:{})}};
    } catch { return {status:'unavailable'}; }
  }
  function readActions(entry,evidence,page,scopedRecord) {
    const scope = scopeOf(entry?.key,workspaceId);
    if (!scope || scope[2] !== 'outbound' || !isInspectionEvidence(evidence) ||
        !Number.isSafeInteger(page) || page < 0 || page >= Math.ceil(evidence.count / actionsPerPage)) {
      return Promise.resolve({status:'unsupported'});
    }
    return store.transact('readonly',(records,finish)=>{
      const selected = records.get(entry.key);
      selected.onsuccess = () => {
        const summary = selected.result;
        if (!isCompletionSummary(summary)) { finish({status:'missing'}); return; }
        if (summary.key !== entry.key || summary.revision !== entry.revision) { finish({status:'changed'}); return; }
        if (!current(summary)) { finish({status:'expired'}); return; }
        if(scopedRecord&&!scopedOutboundSummaryMatchesCompletion(summary,scopedRecord)){finish({status:'unsupported'});return;}
        if (!isInspectionEvidence(summary.evidence) ||
            ['version','workId','count','bytes','lastId','partial','capped'].some(field => summary.evidence[field] !== evidence[field])) {
          finish({status:'unsupported'}); return;
        }
        const key = inspectionActionPageKey(bodyKey(scope),entry.revision,page);
        const request = records.get(key);
        request.onsuccess = () => {
          const actions = decodeInspectionActionPage(request.result,key,entry.revision,evidence,page);
          finish(actions ? {status:'ready',actions} : {status:'missing-page'});
        };
      };
    }).catch(()=>({status:'unavailable'}));
  }
  async function readOriginalLineage(scope,initial,signal) {
    // Follow immutable predecessor keys without resolving a current reference
    // or using the action-attempt owner as a logical work ID.
    const keyFor = body => typeof body?.key==='string'&&body.key.startsWith('["inspection-record",') ?
      scopeOf(body.key.replace('"inspection-record"','"inspection-summary"'),workspaceId) : null;
    const sameOwner = owner => owner&&owner.every((item,i)=>i===4||item===scope[i]);
    let body=initial;
    const seen=new Set([initial.key]),parent=initial.predecessor?.revision??null;
    for(let depth=0;depth<64;depth++){
      signal?.throwIfAborted();
      const owner=keyFor(body);
      if(!sameOwner(owner)||!current(body))return null;
      if(!isCorrectionSlot(owner[4])){
        if(body.predecessor!==undefined)return null;
        return {root:owner.slice(1),parent,originalCompletedAt:body.completedAt};
      }
      const predecessor=body.predecessor;
      if(!predecessor||seen.has(predecessor.key)||!sameOwner(keyFor(predecessor))||typeof predecessor.revision!=='string')return null;
      seen.add(predecessor.key);
      body=await store.read(predecessor.key);
      if(!body||body.key!==predecessor.key||body.revision!==predecessor.revision||
          decodeInspectionCompletion(body,scope[2]).status!=='ready')return null;
    }
    return null;
  }

  async function portableSelection(entry,{signal}={}){
    const scope=scopeOf(entry?.key,workspaceId);
    if(!scope||scope[2]==='outbound'&&!scope[6])return {status:'unsupported'};
    signal?.throwIfAborted();
    const isCurrent=()=>store.transact('readonly',(records,finish)=>{
      const request=records.get(entry.key);
      request.onsuccess=()=>finish(isCompletionSummary(request.result)&&request.result.key===entry.key&&
        request.result.revision===entry.revision&&current(request.result));
    }).catch(()=>false);
    if(!await isCurrent())return {status:'changed'};
    const {status,record}=await readResult(entry);
    if(status!=='ready')return {status};
    if(record.snapshotStatus!=='ready')return {status:'unsupported'};
    const raw=await store.read(bodyKey(scope));
    if(!raw||raw.revision!==entry.revision||raw.key!==bodyKey(scope))return {status:'changed'};
    const lineage=await readOriginalLineage(scope,raw,signal);
    if(!lineage)return {status:'missing-lineage'};
    const source={...record,lineage,revision:entry.revision};
    return scope[2]==='inventory'?loadPortableInventory({source,isCurrent},{signal}):
      loadPortableOutbound({source,readActions:(evidence,page)=>readActions(entry,evidence,page),isCurrent},{signal});
  }
  function portableOutboundSelection(entry,options){
    return entry?.kind==='outbound'?portableSelection(entry,options):Promise.resolve({status:'unsupported'});
  }
  return {
    list({effectiveOnly=false}={}){
      const prefix=JSON.stringify(['inspection-summary',workspaceId]).slice(0,-1)+',';
      return store.transact('readonly',(records,finish)=>{
        const request=records.getAll(range(prefix,prefix+'\uffff'));
        request.onsuccess=()=>{
          const entries=[];
          for(const summary of request.result){
            if(!isCompletionSummary(summary)||!current(summary))continue;
            const scope=scopeOf(summary.key,workspaceId);
            if(!scope||scope[5]!==summary.groupId||scope[6]!==summary.box)continue;
            entries.push({key:summary.key,kind:scope[2],group:scope[5],box:scope[6],external:text(summary.external,200),completedAt:summary.completedAt,revision:summary.revision,progress:summary.progress});
          }
          const sorted=entries.sort((a,b)=>Date.parse(b.completedAt)-Date.parse(a.completedAt));
          if(!effectiveOnly){finish(sorted);return;}
          const headPrefix=JSON.stringify([correctionHeadKind,workspaceId]).slice(0,-1)+',';
          const pointers=records.getAll(range(headPrefix,headPrefix+'\uffff'));
          pointers.onsuccess=()=>{
            const replaced=new Set(), active=new Map();
            for(const row of pointers.result){
              const scope=correctionScope(row);
              if(!scope||scope.workspaceId!==workspaceId)continue;
              replaced.add(originalSummaryKey(scope));
              if(validCorrectionHead(row,scope)&&current(row))active.set(row.effectiveSummary,row.revision);
            }
            finish(sorted.filter(entry=>{
              const scope=scopeOf(entry.key,workspaceId);
              return isCorrectionSlot(scope[4])?active.get(entry.key)===entry.revision:!replaced.has(entry.key);
            }));
          };
        };
      });
    },
    async read(entry){ return (await readResult(entry)).record ?? null; },
    readResult, readActions, portableOutboundSelection, portableSelection,
  };
}
