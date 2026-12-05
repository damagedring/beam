import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refreshLinkedReturnWork } from '../src/features/returns/work-folder-live.js';

const event=(id,batch,qty=1)=>({id,batch,qty,sku:'S',assignedAsn:'ASN-'+batch});
const live=(batch,observations,mode='B2B')=>({batch,observations,link:{mode}});
const older=event('scan-1','live'), imported=event('scan-file','imported');
const next=event('scan-2','live'), other=event('scan-other','other');
const decisions=new Map([[older.id,{include:true}],[imported.id,{include:true}],[other.id,{include:true}]]);
const folder={selection:{batches:['live','imported','other'],observations:[older,imported,other],
  workLinks:[['live',{mode:'B2B'}],['other',{mode:'B2B'}]],
  reference:[{asn:'ASN-imported',sku:'S'},{asn:'ASN-other',sku:'S'}]},decisions};

test('refresh only selected linked B2B work, retaining imported and unavailable evidence',()=>{
  const current=[live('live',[older,next]),live('imported',[]),live('other',[])];
  const {draft}=refreshLinkedReturnWork(folder,current,new Set(['live','imported']));
  assert.deepEqual(draft.selection.observations,[older,next,imported,other]);
  assert.deepEqual(draft.selection.reference,folder.selection.reference);
  assert.deepEqual(draft.decisions,decisions);
  assert.deepEqual(folder.selection.observations,[older,imported,other]);
  assert.equal(refreshLinkedReturnWork(folder,[live('live',[],'B2C')],new Set(['live'])),null);
  assert.equal(refreshLinkedReturnWork(folder,[],new Set(['live'])),null);
});

test('an undo of the last unit and a revised quantity discard only invalid confirmations',()=>{
  const chosen=new Set(['live']);
  const {draft}=refreshLinkedReturnWork(folder,[live('live',[])],chosen);
  assert.deepEqual(draft.selection.observations,[imported,other]);
  assert.deepEqual([...draft.decisions.keys()],[imported.id,other.id]);
  const edited=refreshLinkedReturnWork(folder,[live('live',[{...older,qty:2}])],chosen).draft;
  assert.deepEqual([...edited.decisions.keys()],[imported.id,other.id]);
  assert.equal(edited.selection.observations[0].qty,2);
});

test('an undo cannot silently erase linked physical carton evidence',()=>{
  const tied={...folder,innerCartons:[{id:'c1',labeledSku:'S',outerBox:'31',confirmed:true,entries:[{id:older.id,qty:1}]}]};
  assert.deepEqual(refreshLinkedReturnWork(tied,[live('live',[])],new Set(['live'])),{cartonConflict:true});
  const {draft}=refreshLinkedReturnWork(tied,[live('live',[older,next])],new Set(['live']));
  assert.deepEqual(draft.innerCartons,[{...tied.innerCartons[0],referenceSnapshot:tied.selection.reference}]);
});
