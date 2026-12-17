import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createIntakeBarcodePolicy,requireIntakeForReceiptBarcode} from '../src/features/returns/intake-barcode-policy.js';

const deps={render:(value,search)=>'real:'+value+':'+search,notScannable:()=> 'pending',escape:value=>value.replaceAll('"','&quot;')};

test('receipt barcodes are rendered immediately by default and intake never replaces them',()=>{
 assert.equal(requireIntakeForReceiptBarcode,false);
 const policy=createIntakeBarcodePolicy(deps);
 assert.deepEqual(policy.ticket('001',{mode:'b2c',search:true}),{plate:'real:001:true',attributes:'',label:'CODE 128'});
 policy.paint({closest(){throw Error('inactive policy should not look for a barcode')}},false);
});

test('dormant gating only affects B2C search receipts when explicitly enabled',()=>{
 const policy=createIntakeBarcodePolicy({...deps,enabled:true});
 const p=policy.ticket('00"1',{mode:'b2c',search:true});
 assert.match(p.plate,/beam-ticket-code-placeholder/);
 assert.match(p.attributes,/00&quot;1/);
 assert.equal(policy.ticket('001',{mode:'b2c',search:false}).plate,'real:001:false');
 assert.equal(policy.ticket('001',{mode:'b2b',search:true}).plate,'real:001:true');
 const plate={},label={},stub={dataset:{scannable:'false',intakeBarcode:'001'},querySelector:s=>s.endsWith('-plate')?plate:label};
 const slot={closest:()=>({querySelector:()=>stub})};
 policy.paint(slot,true);
 assert.equal(plate.innerHTML,'real:001:true');
 assert.equal(stub.dataset.scannable,'true');
 policy.paint(slot,false);
 assert.match(plate.innerHTML,/placeholder/);
 assert.equal(label.textContent,'pending');
});
