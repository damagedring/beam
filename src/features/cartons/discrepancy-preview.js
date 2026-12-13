import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { bindDiscrepancyDisclosure } from '../../components/inspection-console/discrepancy-disclosure.js';
import { cartonExceptionFilter, cartonExceptionQuantity } from './inspection-view.js';

const titles={short:['부족 상품','Short items'],excess:['초과 상품','Excess items'],unknown:['미확인 바코드','Unverified barcode']};

export function bindCartonDiscrepancy(document,{rows,productReadout,l,openResults}){
 const $=id=>document.getElementById(id);
 const panel=$('cartonDiscrepancyPopover'),title=$('cartonDiscrepancyTitle'),list=$('cartonDiscrepancyRows');
 const closeButton=$('cartonDiscrepancyClose'),full=$('cartonDiscrepancyResults');
 const signals=$('inventoryExceptions');
 const buttons=[...signals.querySelectorAll('button[data-kind]')];
 let scope='',renderedKind,renderedRows,renderedTitle;
 const make=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
 const visible=()=>!!scope&&!signals.hidden&&!!signals.getClientRects().length;
 function render(kind){
  const sourceRows=rows(),heading=l(...titles[kind]);
  if(renderedKind===kind&&renderedRows===sourceRows&&renderedTitle===heading)return;
  renderedKind=kind;renderedRows=sourceRows;renderedTitle=heading;
  const selected=sourceRows.filter(cartonExceptionFilter[kind]);
  title.textContent=heading;
  panel.dataset.mode=kind==='short'?'missing':kind;
  list.replaceChildren();
  for(const source of selected.slice(0,12)){
   const row=productReadout(source),item=make('div'),head=make('div');
   item.className='discrepancy-product';head.className='discrepancy-product-head';
   head.innerHTML=productIdentityMarkup(row.name,row.conflict?null:row.brand,{fallback:l('상품 정보 없음','No product details')});
   const count=cartonExceptionQuantity(source,kind);
   const details=[row.sku&&'SKU '+row.sku,row.barcode&&'Barcode '+row.barcode].filter(Boolean).join(' · ');
   item.append(head,make('b',(kind==='excess'?'+':'')+count.toLocaleString()+' EA'),make('small',details));
   list.append(item);
  }
  if(!selected.length||selected.length>12){
   const caption=make('p',selected.length?l('나머지 '+(selected.length-12)+'개 상품은 대조 결과에서 확인하세요.',
    'See the remaining '+(selected.length-12)+' items in comparison results.'):l('해당 상품이 없습니다.','No matching items.'));
   caption.className='discrepancy-empty';list.append(caption);
  }
 }
 const disclosure=bindDiscrepancyDisclosure({pane:panel,buttons,closeButton,render,scanDock:$('cartonScanForm'),
  available:visible,firstAction:()=>full,
 });
 full.addEventListener('click',()=>{
  const trigger=disclosure.active();
  if(!trigger||!visible())return;
  disclosure.close();openResults(trigger.dataset.kind,trigger);
 });
 return {setScope(next){
  if(next!==scope){disclosure.close();scope=next;}
  else disclosure.refresh();
 }};
}
