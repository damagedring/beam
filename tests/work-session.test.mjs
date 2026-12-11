import assert from 'node:assert/strict';
import test from 'node:test';
import {createWorkSession,returnsSheetScope} from '../src/features/returns/work-session.js';

test('switching work sheets preserves the previous records and restores each active sheet',()=>{
 let state={data:{raw:[]},workNumber:1,currentBatch:'first',searchMode:'b2b',receipt:'ASN-1',store:'A',scans:[{id:'one',batch:'first',receipt:'ASN-1'}],pending:[],audit:[],orderTabs:['ASN-1'],workSheets:[]};
 let id=0,blocked=false,resets=0;
 const nodes=new Map();
 const $=name=>{
  if(!nodes.has(name))nodes.set(name,{value:'',children:[],focus(){}});
  return nodes.get(name);
 };
 const session=createWorkSession({$,document:{},requestAnimationFrame:()=>{},getState:()=>state,setState:next=>{state=next;},
  getLanguage:()=> 'en',isImportBusy:()=>blocked,isB2C:()=>state.searchMode==='b2c',
  selectedWorkStoreKey:()=>state.store,modeAllowsReceipt:()=>true,asnStoreKey:()=>state.store,notice(){},
  receiptDisplay:id=>id,rawRows:()=>[],makeId:()=>`new-${++id}`,closeStoreList(){},closeReceiptList(){},
  resolvedStoreName:()=>'',resetWorkView(){resets++;},changed(){},draw(){}});
 assert.equal(session.saveWorkDetails('first',{workName:'Day shift',workWaybill:'000031'}),true);
 assert.equal(session.switchWorkTab('',true),true);
 assert.equal(state.workWaybill,undefined);
 assert.equal(session.saveWorkDetails('first',{workName:'Recount',workWaybill:'000031'}),true);
 assert.equal(state.workName,undefined);
 assert.equal(state.currentBatch,'new-1');
 assert.deepEqual(state.scans,[]);
 assert.equal(state.workSheets[0].scans[0].id,'one');
 state.scans.push({id:'two',batch:'new-1',receipt:'ASN-2'});
 assert.equal(session.switchWorkTab('first'),true);
 assert.equal(state.scans[0].id,'one');
 assert.equal(state.workName,'Recount');
 assert.equal(state.workWaybill,'000031');
 assert.equal(session.saveWorkDetails('first',{workName:'bad\nvalue',workWaybill:'000031'}),false);
 assert.equal(state.workSheets[0].scans[0].id,'two');
 blocked=true;
 assert.equal(session.switchWorkTab('new-1'),false);
 assert.equal(state.currentBatch,'first');
 assert.equal(resets,2);
});

test('legacy active work retains older batch entries in its archives',()=>{
 const session=createWorkSession({makeId:()=> 'current'});
 const work=session.normalizedActiveWork({scans:[{id:'old',batch:'earlier'},{id:'new'}],pending:[]});
 assert.equal(work.currentBatch,'current');
 assert.deepEqual(work.scans,[{id:'new',batch:'current'}]);
 assert.deepEqual(work.archivedScans,[{id:'old',batch:'earlier'}]);
});

test('store scope hides sheets without deleting them, and supports a wider future view',()=>{
 const work={receipt:'A-1'},same={receipt:'A-2'},other={receipt:'B-1'},unknown={receipt:'?'},
  customer={receipt:'A-3',searchMode:'b2c'};
 const keys=new Map([['A-1','a'],['A-2','a'],['A-3','a'],['B-1','b']]), key=id=>keys.get(id)||'';
 const saved=[work,same,other,unknown,customer], scope=returnsSheetScope(work,key);
 assert.deepEqual(saved.filter(scope.allowsSheet),[work,same]);
 assert.equal(scope.allowsOrder('B-1'),false);
 assert.equal(scope.allowsOrder('A-2'),true);
 assert.deepEqual(saved.filter(returnsSheetScope(work,key,'all').allowsSheet),saved);
 assert.equal(returnsSheetScope(unknown,key).allowsOrder('?'),true);
 assert.equal(returnsSheetScope(unknown,key).allowsOrder('A-1'),false);
});
