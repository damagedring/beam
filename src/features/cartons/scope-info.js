import { cartonShipmentInfo } from '../../domain/carton-verification.js';
import { bindScopeInfo,positionScopeInfo,setScopePaneOpen } from '../../components/inspection-console/scope-info.js';

const controllers=new WeakMap();
export function bindOutboundScopeInfo(document){
 const $=id=>document.getElementById(id),window=document.defaultView;
 const capsule=$('cartonScopeCapsule'),button=$('outboundScopeInfo'),pane=$('outboundScopePopover');
 let key='',pinned=false;
 function close(restore=false){
  if(pane.hidden)return;
  const focusInside=pane.contains(document.activeElement);
  setScopePaneOpen(pane,false);pane.inert=true;pinned=false;
  button.setAttribute('aria-expanded','false');
  if(restore&&focusInside)button.focus({preventScroll:true});
 }
 function draw(){
  const copy=(target,source)=>{$(target).textContent=$(source).textContent;};
  copy('outboundScopeTitle','cartonCurrent');
  copy('outboundScopeResultsUnits','cartonResultsUnits');
  copy('outboundScopeQuantity','cartonCount');
  copy('outboundScopeProgressDetails','cartonCoverageDetails');
  const plan=$('cartonVerificationPlan');
  copy('outboundScopePlan','cartonVerificationPlan');$('outboundScopePlan').hidden=plan.hidden;
 }
 function open(pin){
  if(!key||document.querySelector('dialog[open]')||(pinned&&!pin))return;
  draw();pinned=pin;setScopePaneOpen(pane,true);pane.inert=!pin;
  pane.dataset.preview=String(!pin);button.setAttribute('aria-expanded','true');
  positionScopeInfo(pane,capsule,window,680);
  if(pin)$('outboundScopeClose').focus({preventScroll:true});
 }
 bindScopeInfo(capsule,{selector:'#cartonWorkspace[data-mode=outbound] #cartonScopeCapsule',
  ignore:'#cartonProgressMarkers,#cartonProgressNote',open:()=>open(false),leave:()=>{if(!pinned)close();},activate:()=>{if(pinned)close(true);else open(true);}});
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
 window.addEventListener('resize',()=>{if(pinned&&capsule.getClientRects().length)positionScopeInfo(pane,capsule,window,680);else close();});window.addEventListener('blur',()=>close());
 const receipt=$('cartonResultsReceipt'),deck=receipt.parentElement,slot=pane.querySelector('.scope-receipt-slot');
 controllers.set(document,(next,outbound)=>{
  const host=outbound?slot:deck;
  if(receipt.parentElement!==host)host.append(receipt);
  deck.toggleAttribute('data-results-in-scope',outbound);
  if(next!==key){close();key=next;}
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
