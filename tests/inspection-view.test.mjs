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
 const body=$('rows');body.children=[];
 body.append=row=>{row.parentElement=body;body.children.push(row);};
 Object.defineProperty(body,'lastElementChild',{get:()=>body.children.at(-1)});
 body.ownerDocument={createElement(tag){
  assert.equal(tag,'template');const template={innerHTML:''};
  template.content={querySelector(selector){
   assert.equal(selector,'tr');
   return {html:template.innerHTML,replaceWith(next){
    const index=body.children.indexOf(this);assert.notEqual(index,-1);
    body.children[index]=next;next.parentElement=body;this.parentElement=null;
   },remove(){body.children.splice(body.children.indexOf(this),1);this.parentElement=null;}};
  }};return template;
 }};
 const markup=()=>body.children.map(row=>row.html).join('');
 const view=createInspectionView({$,getState:()=>state,getLanguage:()=> 'en',tr:value=>value,
  drawWorkUnverified(){},currentOrderComparison:rows=>rows,sortProductRows:rows=>rows,
  setUI(){},setMarkup(){},esc:value=>String(value??''),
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
 assert.match(markup(),/code-0/);
 const original=body.children[0];view.drawComparison(rows);assert.equal(body.children[0],original);
 assert.doesNotMatch(markup(),/code-200/);
 view.nextPage();
 view.drawComparison(rows);
 assert.equal($('resultPageLabel').textContent,'201–201 / 201');
 assert.match(markup(),/code-200/);
 state.receipt='ASN-2';
 view.drawComparison(rows);
 assert.equal($('resultPageLabel').textContent,'1–200 / 201');
});
