import assert from 'node:assert/strict';
import test from 'node:test';
import {captureInspectionHistory,createInspectionHistory} from '../src/platform/inspection-history.js';
import {completionSummary,encodeInspectionCompletion,completionRetentionMs} from '../src/platform/inspection-completion-record.js';

const workspace='one', time=Date.UTC(2026,0,3);
const scope={workspaceId:workspace,workflow:'outbound',referenceId:'ref',runId:'run',groupId:'order',box:'carton'};
const key=kind=>JSON.stringify([kind,workspace,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]);
const events=[{id:'scan1',value:'barcode',at:time,unit:'case',caseUnitsOverride:4}];
const archive=captureInspectionHistory({group:{external:'customer-order',name:'not included'},rows:[
 {sku:'S',barcode:'code',name:'Item',expected:5,actual:4,customerName:'not included'},
 {sku:'U',barcode:'x',name:'Unexpected',expected:0,actual:1,unregistered:true},
]});
const completion={id:'event1',revision:'rev1',completedAt:new Date(time).toISOString(),outcome:'difference',events,archive};
const summary=completionSummary(key('inspection-summary'),scope,completion,{covered:4,excess:1,unverified:0});
const record=encodeInspectionCompletion(key('inspection-record'),completion);

function makeReader({raw=record, summaries=[summary], now=time+1000}={}){
 return createInspectionHistory(workspace,{now:()=>now,range:()=>null,store:{
  transact(_,op){return new Promise(resolve=>{
   const request={result:summaries};
   op({getAll:()=>request},resolve);request.onsuccess();
  });},
  read:async requested=>requested===record.key?raw:null,
 }});
}
test('history archives the original counts and never copies an arbitrary row or group field',async()=>{
 const reader=makeReader(),[entry]=await reader.list();
 const value=await reader.read(entry);
 assert.equal(entry.external,'customer-order');
 assert.deepEqual(value.snapshot.items,[['S','code','Item',5,4,''],['U','x','Unexpected',0,1,'unknown']]);
 assert(!JSON.stringify(value.snapshot).includes('not included'));
 assert.equal(value.events[0].caseUnitsOverride,4);
});
test('old records expose events only, and mismatching, expired or cleared records do not open',async()=>{
 const entry=(await makeReader().list())[0];
 const legacy={...record,archive:undefined};
 assert.equal((await makeReader({raw:legacy}).read(entry)).snapshot,null);
 assert.equal((await makeReader({raw:{...record,archive:{version:1,external:'',items:[['a','b','c',5,-1,'']]}}}).read(entry)).snapshot,null);
 assert.equal(await makeReader({raw:null}).read(entry),null);
 assert.equal(await makeReader({raw:{...record,revision:'rev2'}}).read(entry),null);
 assert.equal(await makeReader({now:time+completionRetentionMs}).read(entry),null);
 assert.deepEqual(await makeReader({now:time+completionRetentionMs}).list(),[]);
 assert.equal(await makeReader().read({...entry,key:entry.key.replace('"one"','"two"')}),null);
});
