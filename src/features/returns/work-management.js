import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { innerCartonMixRows, validateInnerCartons } from './inner-carton-mix.js';
import { planReturnWorkMove } from './work-folder-move.js';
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
  const reference=new Map();
  for(const p of found.values())for(const value of p.reference??[])reference.set(JSON.stringify([value.asn,value.sku]),value);
  return { batches:[...found.keys()], observations:structuredClone([...events.values()]), reference:structuredClone([...reference.values()]) };
}

export function reviewReturnWork(selection, decisions = new Map(), {requireStoreCode=false,storeCodes=new Map()}={}) {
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

export function createReturnWorkStore(workspaceId, db=createIndexedRecoveryStore(undefined,'beam-return-work-management')) {
  if(!text(workspaceId,1024))throw Error('Work management requires a workspace');
  const valid=(record,id)=>record?.version===1&&record.key===keyFor(workspaceId,id)&&record.workspaceId===workspaceId&&
    record.id===id&&Number.isSafeInteger(record.revision)&&record.revision>0&&Array.isArray(record.selection?.observations);
  function entryFor({id,name,selection,decisions=new Map(),innerCartons=[]},expected,now) {
    if(!text(id)||!text(name)||!Number.isFinite(Date.parse(now)))throw Error('Invalid return work identity');
    reviewReturnWork(selection,decisions);
    validateInnerCartons(innerCartons,selection.observations);
    return {key:keyFor(workspaceId,id),workspaceId,version:1,id,name:text(name),revision:(expected??0)+1,
      updatedAt:now,selection:structuredClone(selection),decisions:structuredClone(decisions),innerCartons:structuredClone(innerCartons)};
  }
  return {
    async read(id) {
      const record=await db.read(keyFor(workspaceId,id));
      if(record&&!valid(record,id))throw Error('Invalid return work record');
      return record;
    },
    list() {
      return db.transact('readonly',(store,finish)=>{
        const records=[], cursor=store.openCursor();
        cursor.onsuccess=()=>{
          if(!cursor.result){finish(records);return;}
          const r=cursor.result.value;
          if(valid(r,r?.id))records.push({id:r.id,name:r.name,revision:r.revision,updatedAt:r.updatedAt,batches:r.selection.batches??[]});
          cursor.result.continue();
        };
      });
    },
    save(draft,expected=null,now=new Date().toISOString()) {
      return db.write(entryFor(draft,expected,now),expected);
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
          store.put(left);store.put(right);finish(true);
        };
      });
    },
  };
}
