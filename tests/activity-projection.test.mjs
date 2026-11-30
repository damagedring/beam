import assert from 'node:assert/strict';
import test from 'node:test';
import {createActivityProjection} from '../src/features/returns/activity-projection.js';
import {latestScanEvent} from '../src/domain/scan-history.js';

test('sheet activity keeps current-batch and order boundaries',()=>{
 const state={receipt:'ASN-1',currentBatch:'batch-1',scans:[
  {id:'one',batch:'batch-1',receipt:'ASN-1',at:'2026-11-30T10:00:00Z'},
  {id:'two',batch:'batch-1',receipt:'ASN-2',at:'2026-11-30T10:01:00Z'},
  {id:'old',batch:'batch-0',receipt:'ASN-1',at:'2026-11-30T10:02:00Z'},
 ],pending:[{id:'pending',batch:'batch-1',holdForStore:'store',at:'2026-11-30T10:03:00Z'}]};
 const projection=createActivityProjection({getState:()=>state,eventInCurrentMode:()=>true,
  selectedWorkStoreKey:()=> 'store',latestScanEvent,getReadCache:()=>null});
 assert.deepEqual(projection.sheetEvents().map(item=>item.id),['one']);
 assert.deepEqual(projection.sheetEvents(false,'pending').map(item=>item.id),['pending']);
 assert.deepEqual(projection.sheetEvents(false,'all').map(item=>item.id),['one','two','pending']);
 assert.equal(projection.latestSheetEvent().id,'one');
});
