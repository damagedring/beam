import { cartonShipmentInfo } from '../../domain/carton-verification.js';
import { bindScopeInfo,positionScopeInfo,setScopePaneOpen } from '../../components/inspection-console/scope-info.js';

const controllers=new WeakMap();
export function bindOutboundScopeInfo(document){
 const $=id=>document.getElementById(id),window=document.defaultView;
 const capsule=$('cartonScopeCapsule'),button=$('outboundScopeInfo'),pane=$('outboundScopePopover');
 const heading=capsule.parentElement,headingNext=capsule.nextElementSibling;
 const inventoryRecent=$('inventoryRecentScope');
 let key='',pinned=false,inventory=false;
 const position=()=>positionScopeInfo(pane,capsule,window,680,{clearAnchor:inventory});
 function close(restore=false){
  if(pane.hidden)return;
  const restoreTrigger=restore&&pinned;
  setScopePaneOpen(pane,false);pane.inert=true;pinned=false;
  button.setAttribute('aria-expanded','false');
  if(restoreTrigger)button.focus({preventScroll:true});
 }
 function draw(){
  const copy=(target,source)=>{$(target).textContent=$(source).textContent;};
  copy('outboundScopeTitle','cartonCurrent');
  const plan=$('cartonVerificationPlan');
  copy('outboundScopePlan','cartonVerificationPlan');$('outboundScopePlan').hidden=plan.hidden;
 }
 function open(pin){
  if(!key||document.querySelector('dialog[open]')||(pinned&&!pin))return;
  draw();pinned=pin;setScopePaneOpen(pane,true);pane.inert=!pin;
  pane.dataset.preview=String(!pin);button.setAttribute('aria-expanded','true');
  position();
  if(pin)$('outboundScopeClose').focus({preventScroll:true});
 }
 bindScopeInfo(capsule,{selector:'#cartonScopeCapsule',
  ignore:'#cartonProgressMarkers,#cartonProgressNote',open:()=>{if(!inventory)open(false);},leave:()=>{if(!pinned)close();},activate:()=>{if(pinned)close(true);else open(true);}});
 $('outboundScopeClose').onclick=()=>close(true);
 document.addEventListener('pointerdown',event=>{
  if(document.querySelector('dialog[open]'))return;
  if(event.target.closest?.('#cartonProgressMarkers,#cartonProgressNote')||(!capsule.contains(event.target)&&!pane.contains(event.target)))close();
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||pane.hidden||event.defaultPrevented||document.querySelector('dialog[open]'))return;
  event.preventDefault();event.stopImmediatePropagation();close(true);
 },true);
 window.addEventListener('scroll',event=>{if(!pane.contains(event.target))close();},true);
 window.addEventListener('resize',()=>{if(pinned&&capsule.getClientRects().length)position();else close();});window.addEventListener('blur',()=>close());
 const receipt=$('cartonResultsReceipt'),deck=receipt.parentElement,slot=pane.querySelector('.scope-receipt-slot');
 controllers.set(document,(next,outbound)=>{
  if(next!==key){close();key=next;}
  inventory=!outbound;
  const inRecent=!!next&&inventory;
  if(inRecent&&capsule.parentElement!==inventoryRecent)inventoryRecent.append(capsule);
  if(!inRecent&&capsule.parentElement!==heading)heading.insertBefore(capsule,headingNext);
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
