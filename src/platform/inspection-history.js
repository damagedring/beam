import { createIndexedRecoveryStore } from './indexed-recovery.js';
import { completionDatabase } from './completion-deliveries.js';
import { completionRetentionMs, decodeInspectionCompletion, isCompletionSummary } from './inspection-completion-record.js';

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

function readSnapshot(value){
  if(value?.version!==1||typeof value.external!=='string'||value.external.length>200||
    !Array.isArray(value.items)||!value.items.length||value.items.length>maxRows)return null;
  let budget=1_500_000;
  for(const row of value.items){
    if(!Array.isArray(row)||row.length!==6||![200,200,1000].every((max,i)=>typeof row[i]==='string'&&row[i].length<=max)||
      !amount(row[3])||!amount(row[4])||!['','conflict','unknown'].includes(row[5]))return null;
    budget-=row[0].length+row[1].length+row[2].length+32;
    if(budget<0)return null;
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
  return {
    list(){
      const prefix=JSON.stringify(['inspection-summary',workspaceId]).slice(0,-1)+',';
      return store.transact('readonly',(records,finish)=>{
        const request=records.getAll(range(prefix,prefix+'\uffff'));
        request.onsuccess=()=>{
          const entries=[];
          for(const summary of request.result){
            if(!isCompletionSummary(summary)||!current(summary))continue;
            const scope=scopeOf(summary.key,workspaceId);
            if(!scope||scope[5]!==summary.groupId||scope[6]!==summary.box)continue;
            entries.push({key:summary.key,kind:scope[2],group:scope[5],box:scope[6],external:text(summary.external,200),completedAt:summary.completedAt,revision:summary.revision});
          }
          finish(entries.sort((a,b)=>Date.parse(b.completedAt)-Date.parse(a.completedAt)));
        };
      });
    },
    read(entry){
      const scope=scopeOf(entry?.key,workspaceId);
      if(!scope)return Promise.resolve(null);
      const key=JSON.stringify(['inspection-record',...scope.slice(1)]);
      return store.read(key).then(raw=>{
        if(!current(raw)||raw.key!==key||raw.revision!==entry.revision)return null;
        const decoded=decodeInspectionCompletion(raw,scope[2]);
        if(decoded.status!=='ready')return null;
        return {outcome:decoded.completion.outcome,completedAt:decoded.completion.completedAt,
          snapshot:readSnapshot(raw.archive),events:decoded.completion.events};
      });
    },
  };
}
