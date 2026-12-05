import test from 'node:test';
import assert from 'node:assert/strict';
import {createCartonIndex,outboundCandidates,outboundSearchScope} from '../src/domain/carton-verification.js';
import {matchingReturnCodes,matchingReturnDescriptions,returnOrderClues} from '../src/domain/return-order-search.js';

test('Returns clues preserve coded distinctions and find all matching references',()=>{
 const core={rawByReceipt:new Map([
  ['ASN-01',[{sku:'0001',name:'Cry Later Jacket',originalTracking:'0030-1234-5678',storeCode:'STORE-3'}]],
  ['ASN-02',[{barcode:'0001',brand:'Cry Later'}]],
 ])};
 const clues=returnOrderClues(core);
 assert.deepEqual([...matchingReturnCodes(clues,'０００１')],['ASN-01','ASN-02']);
 assert.equal(matchingReturnCodes(clues,'1').size,0);
 assert.deepEqual([...matchingReturnCodes(clues,'003012345678')],['ASN-01']);
 assert.deepEqual([...matchingReturnCodes(clues,'store-3')],['ASN-01']);
 assert.deepEqual([...matchingReturnDescriptions(clues,'cry  later')],['ASN-01','ASN-02']);
});

test('Outbound combines identifier types and opens only an unambiguous order or carton',()=>{
 const row={group:'OUT-1',box:'BOX-1',sku:'SKU-A',barcode:'0000001',name:'Field jacket',external:'REF-1',country:'KR',brand:'Demo',qty:1};
 const index=createCartonIndex([row,{...row,group:'OUT-2',box:'BOX-2',external:'BOX-1',das:'RUN-1',verification:{unit:'case',caseBarcode:'CASE-2'}}]);
 const ids=q=>outboundCandidates(index,q).groups.map(group=>group.id);
 assert.deepEqual(ids('００００００１'),['OUT-1','OUT-2']);
 assert.deepEqual(ids('1'),['OUT-1','OUT-2']); // Partial order or carton clues may be shown, never opened.
 assert.equal(outboundCandidates(index,'1').openOrder,false);
 assert.deepEqual(ids('jacket'),['OUT-1','OUT-2']);
 assert.deepEqual(ids('CASE-2'),['OUT-2']);
 assert.deepEqual(ids('KR'),['OUT-1','OUT-2']);
 assert.deepEqual(ids('BOX-1'),['OUT-2','OUT-1']);
 assert.equal(outboundCandidates(index,'BOX-1').exact,null);
 assert.equal(outboundCandidates(index,'ＲＥＦ-１').openOrder,true);
 assert.equal(outboundCandidates(index,'box-2').carton,'BOX-2');
 assert.deepEqual(outboundCandidates(outboundSearchScope(index,'single'),'CASE-2').groups,[]);
 assert.deepEqual(outboundCandidates(outboundSearchScope(index,'das'),'RUN-1').groups.map(x=>x.id),['OUT-2']);
});
