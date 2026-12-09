import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('aged work folders resume legacy indexing and page metadata without decoding saved observation arrays',async({beam:page},info)=>{
 const report=await page.evaluate(async()=>{
  const load=path=>import(new URL(path,document.baseURI));
  const {createIndexedRecoveryStore}=await load('platform/indexed-recovery.js');
  const {createReturnWorkStore}=await load('features/returns/work-management.js');
  const raw=createIndexedRecoveryStore(undefined,'folder-metadata-test-'+crypto.randomUUID());
  const at='2026-11-09T05:00:00.000Z';
  const owned='directory-workspace',other='other-workspace';
  const entries=Array.from({length:21},(_,i)=>{
   const workspaceId=i===20?other:owned,id='folder-'+String(i).padStart(2,'0'),batch='batch-'+i;
   return {version:1,id,workspaceId,name:'Fictional folder '+i,updatedAt:at,revision:1,
    key:JSON.stringify(['return-work',workspaceId,id]),decisions:new Map(),innerCartons:[],
    selection:{batches:[batch],observations:Array.from({length:5000},(_,n)=>({id:batch+'-'+n,batch,code:'SYN-001',at,qty:1}))}};
  });
  await raw.transact('readwrite',(records,finish)=>{for(const entry of entries) records.put(entry);finish();});
  const descriptor=Object.getOwnPropertyDescriptor(IDBCursorWithValue.prototype,'value');
  let metric;
  Object.defineProperty(IDBCursorWithValue.prototype,'value',{...descriptor,get(){
   const value=descriptor.get.call(this);
   if(metric&&value?.selection?.observations){
    metric.bodyReads++;metric.observations+=value.selection.observations.length;
    if(value.workspaceId===other)metric.otherBodies++;
   }else if(metric&&value?.directoryVersion===1)metric.summaryReads++;
   return value;
  }});
  const timed=async action=>{
   metric={bodyReads:0,observations:0,summaryReads:0,otherBodies:0};
   const start=performance.now();
   const result=await action();
   return {...metric,elapsed:performance.now()-start,result};
  };
  const total=100_000;
  let transactions=0;
  const interrupted=createReturnWorkStore(owned,{...raw,transact(mode,run){
   transactions++;
   if(transactions===7)return Promise.reject(Error('Interrupted indexing fixture'));
   return raw.transact(mode,run);
  }});
  const first=await timed(()=>interrupted.page({limit:5}).catch(()=>null));
  const repo=createReturnWorkStore(owned,raw), simultaneous=createReturnWorkStore(owned,raw);
  const resumed=await timed(()=>Promise.all([repo.page({limit:5}),simultaneous.page({limit:5})]));
  const normal=await timed(()=>repo.page({limit:5}));
  const later=await timed(()=>repo.page({after:normal.result.next,limit:5}));
  const pinned=await repo.read(normal.result.rows[0].id);
  const expected=normal.result.rows[0];
  const edited={...pinned,revision:2,updatedAt:'2026-11-09T05:01:00.000Z',name:'Edited in an older tab'};
  await raw.write(edited,1);
  const afterOldTab=await repo.read(expected.id,expected.revision);
  const repaired=await timed(()=>repo.page({limit:5}));
  const unfiled=await timed(()=>repo.unlinkedCount(['batch-0','batch-19','never-filed'],'unfiled'));
  const all=await repo.list();
  const wrong=all.some(row=>row.workspace===other||row.id==='folder-20');
  return {total,first,resumed,normal,later,repaired,unfiled,edited:afterOldTab.revision,all:all.length,wrong,
   selected:{units:pinned.selection.observations.length,last:pinned.selection.observations.at(-1).id,revision:pinned.revision}};
 });
 await info.attach('metadata-read-proof.json',{body:JSON.stringify(report),contentType:'application/json'});
 expect(report.first.result).toBeNull();
 expect(report.first.bodyReads).toBeGreaterThan(0);
 expect(report.first.bodyReads+report.resumed.bodyReads).toBe(20);
 expect(report.first.observations+report.resumed.observations).toBe(100_000);
 expect(report.resumed.result[0]).toEqual(report.resumed.result[1]);
 expect(report.normal).toMatchObject({bodyReads:0,observations:0,summaryReads:6,otherBodies:0});
 expect(report.later).toMatchObject({bodyReads:0,observations:0,summaryReads:6,otherBodies:0});
 expect(report.normal.result.rows.map(row=>row.id)).toEqual(['folder-19','folder-18','folder-17','folder-16','folder-15']);
 expect(report.later.result.rows.map(row=>row.id)).toEqual(['folder-14','folder-13','folder-12','folder-11','folder-10']);
 expect(report.repaired).toMatchObject({bodyReads:0,summaryReads:6});
 expect(report.unfiled).toMatchObject({bodyReads:0,summaryReads:0,result:1});
 expect(report.repaired.result.rows[0]).toMatchObject({id:'folder-19',revision:2,name:'Edited in an older tab'});
 expect(report).toMatchObject({all:20,wrong:false,edited:2,selected:{units:5000,last:'batch-19-4999',revision:1}});
});
