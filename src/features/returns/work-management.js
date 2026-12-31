import { validWorkDetails } from './work-details.js';
import { createScopedHistoryDirectory } from './scoped-history-directory.js';
import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { innerCartonMixRows, pinInnerCartonReferences, validateInnerCartons } from './inner-carton-mix.js';
import { planReturnWorkMove } from './work-folder-move.js';
import { referenceForParts, validateFolderReferences, workOrderFields } from './work-folder-reference.js';
import {validEntryValues} from '../../domain/legacy-return-limits.js';
import { returnOrderWorkbook } from '../../export/physical-returns-xlsx.js';

const text = (v,limit=160) => {
  if(typeof v!=='string'||!v.trim()||v.length>limit||/[\u0000-\u001f]/u.test(v)) return '';
  return v.trim();
};
const conditions = new Set(['SELLABLE','NON_SELLABLE']);
const sum = (a,b) => {
  const n=a+b;
  if(!Number.isSafeInteger(n)||b<1) throw Error('Invalid physical unit total');
  return n;
};
const keyFor = (workspaceId,id) => JSON.stringify(['return-work',workspaceId,id]);

export const overlappingReturnScan = 'Overlapping original and allocated scans';

// Multiple allocations from one count can share a source, but independently
// selected records cannot claim the same observed input again.
function assertReturnScanCoverage(observations) {
  const owners = new Map();
  for (const event of observations) {
    const scan = event.sourceScanId ?? event.id;
    const owner = event.sourceScanId ? event.batch : null;
    if (owners.has(scan) && owners.get(scan) !== owner) throw Error(overlappingReturnScan);
    owners.set(scan,owner);
  }
}

export function selectReturnWork(parts, batches) {
  const selection = new Set(batches), found = new Map(), events = new Map();
  if (!selection.size) throw Error('Select at least one saved work sheet');
  for (const p of parts) {
    if (!selection.has(p.batch)) continue;
    if (found.has(p.batch) && JSON.stringify(found.get(p.batch).observations)!==JSON.stringify(p.observations)) {
      throw Error('Select a single revision of each work sheet');
    }
    found.set(p.batch,p);
    for (const e of p.observations) {
      if (!events.has(e.id)) events.set(e.id,e);
      else if (JSON.stringify(events.get(e.id))!==JSON.stringify(e)) throw Error('Conflicting saved versions of one scan');
    }
  }
  if (found.size!==selection.size) throw Error('One or more selected work sheets are missing');
  assertReturnScanCoverage(events.values());
  return { batches:[...found.keys()], observations:structuredClone([...events.values()]),
    ...structuredClone(referenceForParts([...found.values()])) };
}

export function reviewReturnWork(selection, decisions = new Map(), {requireStoreCode=false,storeCodes=new Map()}={}) {
  assertReturnScanCoverage(selection.observations);
  const totals=new Map(), accepted=new Map(), trace=[], unresolved=[];
  let included=0, excluded=0, observed=0;
  for (const e of selection.observations) {
    observed=sum(observed,e.qty);
    const d=decisions.get(e.id);
    if (e.packaging || d?.include===false) { excluded=sum(excluded,e.qty); continue; }
    const sku=text(d?.sku ?? e.sku), store=text(d?.store ?? e.store);
    const storeCode=text(d?.storeCode ?? (e.storeCode || storeCodes.get(store)));
    // Old ASN tracking is provenance, not an identifier for the new order.
    const waybill=text(d?.waybill);
    const groups=d?.grades;
    const reason=e.pending&&d?.include!==true?'pending':!sku?'sku':!store&&!storeCode?'store':
      requireStoreCode&&!storeCode?'store-code':!Array.isArray(groups)||!groups.length?'grade':'';
    if(reason){unresolved.push({id:e.id,qty:e.qty,reason});continue;}
    let split=0;const gradeConditions=new Map();
    for (const g of groups) {
      const code=text(g?.code,40);
      if (!code||!conditions.has(g.condition)||!Number.isSafeInteger(g.qty)||g.qty<1||
          gradeConditions.has(code)&&gradeConditions.get(code)!==g.condition) throw Error('Invalid physical grade allocation');
      split=sum(split,g.qty);gradeConditions.set(code,g.condition);
    }
    if(split!==e.qty) throw Error('Physical grade quantities must total the saved scan quantity');
    included=sum(included,e.qty);accepted.set(e.id,sku);
    for (const g of groups) {
      const returnReasonCode=text(g.code,40), expectedInventoryStatus=g.condition;
      const k=JSON.stringify([storeCode,store,waybill,sku,returnReasonCode,expectedInventoryStatus]);
      const barcode=sku===e.sku?e.barcode:'';
      const returnReason=text(g.reason);
      const line=totals.get(k)??{store,storeCode,waybill,sku,barcode,returnReason,returnReasonCode,expectedInventoryStatus,qty:0};
      if(line.returnReason!==returnReason)line.returnReason='';
      line.qty=sum(line.qty,g.qty);
      if(line.barcode!==barcode)line.barcode='';
      totals.set(k,line);
      trace.push([waybill,e.box,e.batch,e.at,sku,returnReasonCode,g.qty,e.observedAsn,e.assignedAsn,e.waybill]);
    }
  }
  return { lines:[...totals.values()], trace, accepted, observed, included, excluded, unresolved };
}

export function exportReturnWork(selection, decisions, layout, english=false, {storeCodes=new Map(),innerCartons=[]}={}) {
  const result=reviewReturnWork(selection,decisions,{requireStoreCode:Number.isInteger(layout?.columns?.storeCode),storeCodes});
  if(result.unresolved.length||!result.lines.length)throw Error('Review all physical observations before export');
  const mix=innerCartonMixRows(innerCartons,selection.observations,result.accepted,selection.reference);
  return returnOrderWorkbook(result.lines,layout,result.trace,english,mix);
}

const maxFolderScans=250_000, maxFolderBatches=10_000;
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const isPositive=value=>Number.isSafeInteger(value)&&value>0;
const isList=(value,limit)=>Array.isArray(value)&&value.length<=limit;
const workIdentity=value=>!!text(value,2048);
const optionalText=(value,limit=1024)=>value===undefined||value===''||!!text(value,limit);
const scanTextFields=['sku','barcode','store','storeCode','waybill','physicalWaybill','box','observedAsn','assignedAsn'];
const decisionTextFields=['sku','store','storeCode','waybill'];

function validGrade(grade) {
  return isObject(grade)&&!!text(grade.code,40)&&isPositive(grade.qty)&&conditions.has(grade.condition)&&optionalText(grade.reason);
}

function validateReturnFolder({selection,decisions,innerCartons}) {
  const valid=condition=>{if(!condition)throw Error('Invalid return work details');};
  valid(isObject(selection)&&isList(selection.batches,maxFolderBatches)&&isList(selection.observations,maxFolderScans));
  const batches=new Set(selection.batches), ids=new Map(), links=new Set();
  valid(batches.size===selection.batches.length&&selection.batches.every(workIdentity));
  valid(validateFolderReferences(selection));
  let total=0;
  for(const event of selection.observations) {
    valid(isObject(event)&&validEntryValues(event.entries)&&workIdentity(event.id)&&!ids.has(event.id)&&batches.has(event.batch)&&isDate(event.at)&&
      isPositive(event.qty)&&!!text(event.code,1024)&&scanTextFields.every(key=>optionalText(event[key]))&&workOrderFields.every(key=>optionalText(event[key]))&&
      ['pending','packaging'].every(key=>event[key]===undefined||typeof event[key]==='boolean')&&
      (event.sourceScanId===undefined||workIdentity(event.sourceScanId)&&event.sourceScanId!==event.id&&!!event.physicalWaybill)&&
      (event.physicalGrade==null||validGrade(event.physicalGrade)&&event.physicalGrade.qty===event.qty));
    total=sum(total,event.qty);
    ids.set(event.id,event.qty);
  }
  valid(selection.workLinks===undefined||isList(selection.workLinks,maxFolderBatches));
  for(const link of selection.workLinks??[]) {
    valid(Array.isArray(link)&&link.length===2&&batches.has(link[0])&&!links.has(link[0])&&
      ['B2B','B2C'].includes(link[1]?.mode)&&optionalText(link[1].label)&&validWorkDetails(link[1]));
    links.add(link[0]);
  }
  valid(decisions instanceof Map&&decisions.size<=ids.size&&isList(innerCartons,maxFolderScans));
  for(const [id,decision] of decisions) {
    valid(ids.has(id)&&isObject(decision)&&decisionTextFields.every(key=>optionalText(decision[key]))&&
      (decision.include===undefined||typeof decision.include==='boolean'));
    if(decision.grades!==undefined) {
      valid(isList(decision.grades,ids.get(id))&&decision.grades.length>0&&decision.grades.every(validGrade)&&
        decision.grades.reduce((quantity,grade)=>sum(quantity,grade.qty),0)===ids.get(id));
      const byCode=new Map(decision.grades.map(grade=>[text(grade.code,40),grade.condition]));
      valid(decision.grades.every(grade=>byCode.get(text(grade.code,40))===grade.condition));
    }
  }
  let cartonEntries=0;
  for(const carton of innerCartons) {
    valid(isList(carton?.entries,maxFolderScans));
    cartonEntries+=carton.entries.length;
    valid(cartonEntries<=maxFolderScans);
  }
  assertReturnScanCoverage(selection.observations);
  validateInnerCartons(innerCartons,selection.observations);
}

export function createReturnWorkStore(workspaceId, db=createIndexedRecoveryStore(undefined,'beam-return-work-management')) {
  if(!text(workspaceId,1024))throw Error('Work management requires a workspace');
  function valid(record,id) {
    if(![1,2].includes(record?.version)||record.key!==keyFor(workspaceId,id)||record.workspaceId!==workspaceId||
      !text(id)||record.id!==id||!text(record.name)||!isPositive(record.revision)||!isDate(record.updatedAt))return false;
    try {
      validateReturnFolder({...record,innerCartons:record.innerCartons??[]});
      return true;
    } catch { return false; }
  }
  function entryFor({id,name,selection,decisions=new Map(),innerCartons=[]},expected,now) {
    if(!text(id)||!text(name)||!isDate(now)||expected!==null&&(!isPositive(expected)||expected===Number.MAX_SAFE_INTEGER))
      throw Error('Invalid return work identity');
    validateReturnFolder({selection,decisions,innerCartons});
    reviewReturnWork(selection,decisions);
    return {key:keyFor(workspaceId,id),workspaceId,version:2,id,name:text(name),revision:(expected??0)+1,
      updatedAt:now,selection:structuredClone(selection),decisions:structuredClone(decisions),innerCartons:structuredClone(pinInnerCartonReferences(innerCartons,selection.reference))};
  }
  const summary = r => ({ id:r.id, name:r.name, revision:r.revision, updatedAt:r.updatedAt, batches:r.selection.batches });
  const directory = createScopedHistoryDirectory({
    db, namespace:'work-folders', workspace:workspaceId, rawPrefix:keyFor(workspaceId,'').slice(0,-3),
    summarize:summary, validate:r=>valid(r,r?.id), relationTags:r=>r.selection.batches,
  });
  return {
    async read(id,expectedRevision) {
      const record=await db.read(keyFor(workspaceId,id));
      if(record&&!valid(record,id))throw Error('Invalid return work record');
      if(record&&expectedRevision!==undefined&&expectedRevision!==record.revision)await directory.repair(record.key);
      return record;
    },
    list: () => directory.list(),
    page: directory.page,
    unlinkedCount:directory.unlinkedCount,
    save(draft,expected=null,now=new Date().toISOString()) {
      const entry=entryFor(draft,expected,now);
      return db.transact('readwrite',(store,finish)=>{
        const request=store.get(entry.key);
        request.onsuccess=()=>{
          const previous=request.result;
          if ((previous?.revision ?? null)!==expected) {finish(false);return;}
          if (previous && !valid(previous,entry.id)) {store.transaction.abort();return;}
          store.put(entry);directory.put(store,entry,previous);finish(true);
        };
      });
    },
    move(source,destination,selection,now=new Date().toISOString()) {
      const [remaining,combined]=planReturnWorkMove(source,destination,selection);
      const left=entryFor(remaining,source.revision,now), right=entryFor(combined,destination.revision,now);
      return db.transact('readwrite',(store,finish)=>{
        const from=store.get(left.key),to=store.get(right.key);
        to.onsuccess=()=>{
          const target=to.result;
          if(!valid(from.result,source.id)||from.result.revision!==source.revision||
             (target?!valid(target,destination.id)||target.revision!==destination.revision:destination.revision!==null)){
            finish(false);return;
          }
          store.put(left);store.put(right);
        directory.put(store,left,from.result);directory.put(store,right,target);finish(true);
        };
      });
    },
  };
}
