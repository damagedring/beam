import assert from 'node:assert/strict';
import {test} from 'node:test';
import {innerCartonMixRows, pinInnerCartonReferences} from '../src/features/returns/inner-carton-mix.js';
import {refreshLinkedReturnWork} from '../src/features/returns/work-folder-live.js';
import {planReturnWorkMove} from '../src/features/returns/work-folder-move.js';
import {selectFolderSubset, validateFolderReferences} from '../src/features/returns/work-folder-reference.js';
import {exportReturnWork, reviewReturnWork, selectReturnWork} from '../src/features/returns/work-management.js';

const event=(id,batch,sku,qty,assignedAsn)=>({
  id,batch,sku,qty,assignedAsn,observedAsn:assignedAsn,store:'Virtual Store',storeCode:'0007',
});
const a=event('unit-a','Kept','A',13,'ASN-STORED');
const c=event('unit-c','Kept','C',1,'ASN-STORED');
const n=event('unit-n','Live','N',1,'ASN-LIVE');
const another=event('unit-n2','Live','N',1,'ASN-LIVE');
const unrelated=event('unit-u','Unrelated','C',1,'ASN-NEW');
const outsideRow={asn:'ASN-OTHER',sku:'C'};
const storedRow={asn:'ASN-STORED',sku:'C'};
const liveRow={asn:'ASN-LIVE',sku:'N'};
const newestRow={asn:'ASN-LIVE-NEW',sku:'N'};
const unrelatedRow={asn:'ASN-NEW',sku:'C'};
const carton={id:'private-carton-id',labeledSku:'A',markedQty:14,waybill:'00001234',outerBox:'0031',confirmed:true,
  entries:[{id:a.id,qty:a.qty},{id:c.id,qty:c.qty}]};
const decisions=new Map([a,c,n,unrelated].map(e=>[e.id,{grades:[{code:'REVIEWED',condition:'SELLABLE',qty:e.qty}]}]));
const layout={header:['Store Code','SKU','Expected Units','Return Reason Code'],columns:{storeCode:0,sku:1,qty:2,returnReasonCode:3}};
const parts=[{batch:'Kept',observations:[a,c],reference:[storedRow,outsideRow]},
  {batch:'Live',observations:[n],reference:[liveRow]}];
const folder={id:'old',selection:{...selectReturnWork(parts,['Kept','Live']),workLinks:[['Live',{mode:'B2B'}]]},
  decisions,innerCartons:[carton]};

test('legacy reference without an assigned scan survives refresh, move, and actual subset XLSX',async()=>{
  const legacy={...folder,selection:{...folder.selection}};
  delete legacy.selection.referenceSnapshots;
  const {draft}=refreshLinkedReturnWork(legacy,[{batch:'Live',link:{mode:'B2B'},observations:[n,another],
    reference:[newestRow]}],new Set(['Live']));
  assert.deepEqual(draft.selection.reference,[storedRow,newestRow,outsideRow]);
  assert.deepEqual(draft.selection.referenceSnapshots.map(({batch})=>batch),['Kept','Live',null]);
  assert.deepEqual(draft.innerCartons[0].referenceSnapshot,legacy.selection.reference);
  assert.equal(draft.decisions.get(c.id),decisions.get(c.id));
  assert.equal(draft.decisions.has(another.id),false);
  const destination={id:'new',selection:selectReturnWork([{batch:'Unrelated',observations:[unrelated],
    reference:[unrelatedRow]}],['Unrelated']),decisions:new Map([[unrelated.id,decisions.get(unrelated.id)]])};
  const [remaining,moved]=planReturnWorkMove(draft,destination,new Set(['Kept']));
  assert.deepEqual(remaining.innerCartons,[]);
  assert.deepEqual(moved.innerCartons[0].referenceSnapshot,[storedRow,outsideRow,liveRow]);
  const subset=selectFolderSubset(moved.selection,new Set(['Kept']));
  assert.deepEqual(subset.reference,[storedRow]);
  const reviewed=reviewReturnWork(subset,moved.decisions);
  assert.deepEqual(reviewed.lines.map(({sku,qty})=>[sku,qty]),[['A',13],['C',1]]);
  assert.deepEqual(innerCartonMixRows(moved.innerCartons,subset.observations,reviewed.accepted,subset.reference),
    [['00001234','0031','','A',14,13,'C',1,'ASN-OTHER / ASN-STORED']]);
  const xlsx=await exportReturnWork(subset,moved.decisions,layout,true,{innerCartons:moved.innerCartons}).text();
  assert.match(xlsx,/ASN-OTHER \/ ASN-STORED/);
  assert.doesNotMatch(xlsx,/ASN-NEW|private-carton-id/);
});

test('explicit comparison owner survives unrelated live revision and empty source context stays empty',()=>{
  const live={batch:'Live',link:{mode:'B2B'},observations:[n,another],reference:[newestRow]};
  const {draft}=refreshLinkedReturnWork(folder,[live],new Set(['Live']));
  const subset=selectFolderSubset(draft.selection,new Set(['Kept']));
  assert.deepEqual(subset.reference,[storedRow,outsideRow]);
  assert.deepEqual(subset.referenceSnapshots,[{batch:'Kept',rows:[storedRow,outsideRow]}]);
  const noReference=pinInnerCartonReferences([carton]);
  const [result]=innerCartonMixRows(noReference,[a,c],new Map([[a.id,'A'],[c.id,'C']]),[unrelatedRow]);
  assert.equal(result.at(-1),'');
});


test('reference validation rejects cross-scope owners and invalid carton metadata',()=>{
  const {selection}=folder;
  assert.equal(validateFolderReferences(selection),true);
  assert.equal(validateFolderReferences({...selection,referenceSnapshots:[{batch:'unfiled',rows:[outsideRow]}]}),false);
  assert.equal(validateFolderReferences({...selection,referenceSnapshots:[
    {batch:'Kept',rows:[storedRow]},{batch:'Kept',rows:[outsideRow]},
  ]}),false);
  assert.throws(()=>innerCartonMixRows([{...carton,referenceSnapshot:[{asn:'',sku:'C'}]}],[a,c],
    new Map([[a.id,'A'],[c.id,'C']])),/Invalid carton comparison reference/);
});
