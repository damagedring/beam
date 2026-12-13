import assert from 'node:assert/strict';
import test from 'node:test';
import {createInspectionView} from '../src/features/returns/inspection-view.js';

test('inspection totals and page changes retain the selected order and quantities',()=>{
 const nodes=new Map();
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,{value:'',style:{},classList:{toggle(){}},toggleAttribute(name,value){this[name]=value;},open:true,textContent:''});
  return nodes.get(id);
 };
 $('filter').value='all';
 const state={receipt:'ASN-1'};
 let markup='';
 const view=createInspectionView({$,getState:()=>state,getLanguage:()=> 'en',tr:value=>value,
  drawWorkUnverified(){},currentOrderComparison:rows=>rows,sortProductRows:rows=>rows,
  setUI(){},setMarkup:(id,value)=>{if(id==='rows')markup=value;},esc:value=>String(value??''),
  productIdentityMarkup:value=>value,uiData:value=>value,pickingLocationLine:()=>''});
 const rows=Array.from({length:201},(_,index)=>({barcode:`code-${index}`,sku:`sku-${index}`,name:'Product',
  expected:1,actual:index?0:1,missing:index?1:0,excess:0,status:index?'부족':'일치'}));
 view.drawInspectionTotals(rows);
 assert.equal($('expected').textContent,'201');
 assert.equal($('actual').textContent,'1');
 assert.equal($('returnExceptionStack')['data-scan-started'],true);
 assert.equal($('missing').textContent,'200');
 view.drawComparison(rows);
 assert.equal($('resultPageLabel').textContent,'1–200 / 201');
 assert.match(markup,/code-0/);
 assert.doesNotMatch(markup,/code-200/);
 view.nextPage();
 view.drawComparison(rows);
 assert.equal($('resultPageLabel').textContent,'201–201 / 201');
 assert.match(markup,/code-200/);
 state.receipt='ASN-2';
 view.drawComparison(rows);
 assert.equal($('resultPageLabel').textContent,'1–200 / 201');
});
