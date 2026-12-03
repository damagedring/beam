import assert from 'node:assert/strict';
import test from 'node:test';
import {attachReturnsSelection} from '../src/features/returns/selection.js';

function fixture({ambiguous=false}={}){
 const state={receipt:'',store:'',searchMode:'b2b',data:{raw:[]},scans:[],pending:[]};
 const nodes=new Map(),calls=[];
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,{
   value:'',style:{},dataset:{},classList:{toggle(){},remove(){},contains(){return false;}},
   setAttribute(key,value){this[key]=String(value);},getAttribute(key){return this[key]??null;},removeAttribute(key){delete this[key];},
   getBoundingClientRect(){return {left:10,bottom:30};},insertAdjacentHTML(){},focus(){},
  });
  return nodes.get(id);
 };
 const matches=ambiguous?new Set(['ASN-1','ASN-2']):new Set(['ASN-1']);
 const ix={external:new Map([['ASN-1',['00001234']]]),orderExact:new Map([['00001234',matches]]),
  orderSearch:new Map([['ASN-1',{numberKeys:['00001234'],nameKeys:[],expected:1}],
   ['ASN-2',{numberKeys:['00001234'],nameKeys:[],expected:1}]]),stores:new Map()};
 let cache=null;
 attachReturnsSelection({$,document:{},window:{innerWidth:1200,innerHeight:800},Engine:{},
  assignReceipt:id=>{calls.push(id);state.receipt=id;return true;},audit(){},changed(){},
  customerLookupKey:value=>value.toLowerCase(),draw(){},esc:String,focusBeamInput(){},isB2C:()=>false,
  getLanguage:()=> 'en',setLastBarcode(){},looksLikeTracking:value=>/^\d+$/.test(value),matchesStore:()=>true,
  modeReceiptIds:()=>['ASN-1'],notice(){},getOrderSearchCache:()=>cache,setOrderSearchCache:value=>{cache=value;},
  rawRows:()=>[{seller:'Test store'}],getReceiptIds:()=>ambiguous?['ASN-1','ASN-2']:['ASN-1'],releaseBatch(){},resolvedStoreName:()=>'',
  selectCustomerOrder(){},setSearchMode(){},getState:()=>state,storeReceiptCandidates:()=>['ASN-1'],
  syncStoreDisplay(){},tr:value=>value,trackingNotFound(){},trackingOrders:value=>value==='00001234'?['ASN-1']:[],
  uiIndex:()=>ix,workContextWarning(){},workHasEntries:()=>false,workReceiptGate:()=>()=>true});
 return {$,state,calls};
}

test('receipt keyboard selection keeps leading zeroes and waits for composition to finish',()=>{
 const {$,state,calls}=fixture();
 $('receipt').value='00001234';
 $('receipt').onkeydown({key:'Enter',isComposing:true,preventDefault(){}});
 assert.deepEqual(calls,[]);
 $('receipt').onkeydown({key:'Enter',preventDefault(){}});
 assert.deepEqual(calls,['ASN-1']);
 assert.equal(state.receipt,'ASN-1');
});

test('ambiguous order identifiers require a selection',()=>{
 const {$,calls}=fixture({ambiguous:true});
 $('receipt').value='00001234';
 $('receipt').onkeydown({key:'Enter',preventDefault(){}});
 assert.deepEqual(calls,[]);
});

test('typing a scanner-like store query preserves the active order',()=>{
 const {$,state,calls}=fixture();
 state.receipt='ASN-1';
 state.store='Existing';
 $('store').value='00001234';
 $('store').oninput({isComposing:false});
 assert.equal(state.receipt,'ASN-1');
 assert.equal(state.store,'Existing');
 assert.deepEqual(calls,[]);
});
