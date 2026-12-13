import {test} from 'node:test';
import assert from 'node:assert/strict';
import {returnHistorySummary,returnHistoryRow} from '../src/components/inspection-console/history-row.js';
const l=(ko,en)=>en;

test('Returns history counts each current work event and never reads an unrelated batch',()=>{
 const summary=returnHistorySummary({currentBatch:'A',scans:[
  {batch:'A',at:'2026-08-03T03:30:00Z',qty:3},
  {batch:'old',at:'2026-08-07T00:00:00Z',qty:999},
 ],pending:[{batch:'A',at:'2026-08-03T04:00:00Z',qty:2}],confirmations:[
  {batch:'old',receipt:'ignore',outcome:'difference',at:'2026-08-08T00:00:00Z'},
  {batch:'A',receipt:'one',outcome:'difference',at:'2026-08-03T05:00:00Z'},
 ]},'Demo Store');
 assert.deepEqual(summary,{at:Date.parse('2026-08-03T05:00:00Z'),party:'Demo Store',quantity:5,differences:1,confirmed:false});
 const row=returnHistoryRow({mode:'B2B',number:8,history:summary},l);
 assert.match(row.title,/2026.*Returns inspection B2B · Demo Store/);
 assert.match(row.detail,/Recorded 5 EA · ASNs with recorded differences: 1 · Work 8/);
});

test('Returns history separates unknown metadata from a known zero or a known match',()=>{
 const summary=returnHistorySummary({currentBatch:'old',confirmations:[{batch:'old',receipt:'r',at:'invalid'}]});
 const row=returnHistoryRow({mode:'B2C',number:2,history:summary},l);
 assert.equal(row.title,'Time unavailable · Returns inspection B2C');
 assert.equal(row.detail,'Quantity unavailable · Confirmed discrepancies unavailable · Work 2');
 const known=returnHistorySummary({currentBatch:'A',confirmations:[{batch:'A',receipt:'r',outcome:'matched'}]});
 assert.equal(known.confirmed,true);
});
