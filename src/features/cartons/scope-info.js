import { cartonShipmentInfo } from '../../domain/carton-verification.js';
import { bindResultsDisclosure } from '../../components/inspection-console/scope-info.js';

import { bindCartonDiscrepancy } from './discrepancy-preview.js';

const controllers=new WeakMap();
export function bindOutboundScopeInfo(document,options){
 const $=id=>document.getElementById(id);
 const button=$('outboundScopeInfo'),pane=$('outboundScopePopover');
 let key='';
 function draw(){
  $('outboundScopeTitle').textContent=$('outboundScopeTitle').title=$('cartonCurrent').textContent;
  const plan=$('cartonVerificationPlan'),planLine=$('outboundScopePlan');
  planLine.textContent=plan.textContent;planLine.hidden=plan.hidden;
 }
 const results=bindResultsDisclosure({button,pane,closeButton:$('outboundScopeClose'),scanner:$('cartonScan'),
  beforeOpen(){if(!key)return false;draw();return true;}
 });
 const filter=$('cartonFilter');
 const preview=bindCartonDiscrepancy(document,{...options,openResults(kind,trigger){
  if(!key||document.querySelector('dialog[open]'))return;
  filter.value=kind;
  filter.dispatchEvent(new Event('change'));
  results.openPinned(filter,trigger);
 }});
 const receipt=$('cartonResultsReceipt'),deck=receipt.parentElement,slot=pane.querySelector('.scope-receipt-slot');
 controllers.set(document,(next,outbound)=>{
  if(next!==key&&['short','excess','unknown'].includes(filter.value))filter.value='all';
  results.setScope(next);preview.setScope(next);key=next;
  if(receipt.parentElement!==slot)slot.append(receipt);
  deck.setAttribute('data-results-in-scope','');
  const ko=outbound?'현재 박스 검수 정보':'재고 검수 결과',en=outbound?'Current carton inspection info':'Inventory inspection results';
  button.dataset.koLabel=ko;button.dataset.enLabel=en;
  button.setAttribute('aria-label',document.documentElement.lang==='en'?en:ko);
  if(!pane.hidden)draw();
 });
}
export function refreshOutboundScopeInfo(document,key,outbound=false){controllers.get(document)?.(key,outbound);}

const shipmentDrawings=new WeakMap();
export function drawOutboundShipment(document,group,box,l){
 const previous=shipmentDrawings.get(document),parcel=l('택배','Parcel');
 if(previous?.group===group&&previous.box===box&&previous.parcel===parcel)return;
 shipmentDrawings.set(document,{group,box,parcel});
 const row=document.getElementById('outboundShipment'),method=row.firstElementChild,waybill=row.lastElementChild;
 const shipment=cartonShipmentInfo(group,box);
 row.hidden=!shipment;waybill.hidden=!shipment?.tracking.length;
 method.textContent=shipment?.method==='parcel'?parcel:shipment?l('별도 배차','Dedicated dispatch'):'';
 const values=waybill.lastElementChild;
 values.replaceChildren(...(shipment?.tracking??[]).map(value=>{
  const span=document.createElement('span');span.textContent=value;return span;
 }));
}
