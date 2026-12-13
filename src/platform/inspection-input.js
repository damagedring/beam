import { createBadgeScanIntent,createRoutedScannerBurst,createScanEventClock,isInnerBoxCommand } from '../domain/scanner-input.js';

const editable = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]';

export function createInspectionInput(doc,browser){
 const packet=createRoutedScannerBurst({commands:['[',']']});
 const clock=createScanEventClock(()=>browser.performance.now());
 const badgeInput=createBadgeScanIntent();
 const lifecycle=new AbortController(),{signal}=lifecycle;
 let cartonRoute=null,owner=null,scope=null,fieldTail=null;
 const dialogOpen=()=>!!doc.querySelector('dialog[open]');
 const modified=event=>event.ctrlKey||event.altKey||event.metaKey||event.repeat;
 const isEditable=event=>event.composedPath().some(element=>element.matches?.(editable));
 const badKey=event=>event.isComposing||event.keyCode===229||modified(event);
 const scannerModifier=event=>event.key==='Shift'||event.key==='CapsLock';
 const stop=event=>{event.preventDefault();event.stopImmediatePropagation();};
 function invalidate(){packet.cancel();badgeInput.clear();}
 function clear(){packet.clear();badgeInput.clear();owner=null;scope=null;fieldTail=null;}
 function read(event){return clock.read(event,packet.discontinue);}
 function consume(event,route,tick=read(event)){
  const targetScope=route?.scope?.();
  if(owner&&(owner!==route||scope!==targetScope))packet.cancel();
  const decision=packet.consume(event.key,tick.now,{reliable:tick.reliable});
  owner=packet.pending()?route:null;
  scope=owner?targetScope:null;
  return decision;
 }
 function restoreFieldTail(field=fieldTail?.field){
  if(!field||fieldTail?.field!==field)return;
  const {consistent,predicted,value,start,end}=fieldTail;
  fieldTail=null;
  if(consistent&&field.value===predicted){
   field.value=value;field.setSelectionRange(start,end);
  }
 }
 function rememberAppend(field,key){
  const {value,selectionStart:start,selectionEnd:end}=field;
  if(typeof start!=='number'||typeof end!=='number')return;
  if(fieldTail?.field!==field)fieldTail={field,value,start,end,predicted:value,consistent:true};
  fieldTail.consistent&&=fieldTail.predicted===value;
  fieldTail.predicted=value.slice(0,start)+key+value.slice(end);
 }
 function handleEditable(event,route){
  // Dedicated scan fields keep natural input. The only exception is a real
  // frame that began outside and already followed focus into this field.
  if(!route||!packet.pending()){
   invalidate();if(event.key==='Enter')clear();return;
  }
  const tick=read(event);
  if(packet.expired(tick.now)){restoreFieldTail(event.target);clear();return;}
  invalidate();
  const decision=consume(event,route,tick),field=event.target;
  if(event.key==='Enter'){
   if(decision.interrupted){
    stop(event);
    restoreFieldTail(field);
    if(route.rejectedEditableScan)route.rejectedEditableScan(field);else route.rejectedScan?.();
   }
   clear();
  }else if(packet.pending()&&event.key.length===1)rememberAppend(field,event.key);
  else if(!packet.pending())fieldTail=null;
 }
 // Carton remains in the bubbling phase so own controls can handle Enter
 // first. Returns capture takes priority over the Window copy shortcut.
 function bindCartons(route){
  cartonRoute=route;
  doc.addEventListener('keydown',event=>{
   if(scannerModifier(event)||!route.visible()||event.defaultPrevented||dialogOpen()||badKey(event)||isEditable(event))return;
   if(event.key==='Escape'&&route.back()){invalidate();event.preventDefault();return;}
   if(!route.canScan())return;
   const decision=consume(event,route);
   if(decision.interrupted){stop(event);route.rejectedScan?.();return;}
   if(decision.value){stop(event);route.scan(decision.value);}
  },{signal});
 }
 function bindReturns(route){
  doc.addEventListener('keydown',event=>{
   if(scannerModifier(event))return;
   if(event.defaultPrevented||dialogOpen()||badKey(event)){
    invalidate();if(event.key==='Enter')clear();return;
   }
   if(isEditable(event)){
    const ownField=[route,cartonRoute].find(candidate=>candidate?.field?.()===event.target||candidate?.protectsEditable?.(event.target));
    handleEditable(event,ownField);return;
   }
   if(!route.canScan()){
    if(cartonRoute?.visible()&&cartonRoute.canScan())return;
    if(!packet.pending())return;
    const previousOwner=owner;
    invalidate();
    const neutral=consume(event,null);
    if(neutral.interrupted){
     stop(event);
     if(previousOwner?.field?.()?.getClientRects().length)previousOwner.rejectedScan?.();
    }
    if(event.key==='Enter')clear();
    return;
   }
   const target=event.target?.closest?.('[data-copy-product-code][data-copy-value]');
   const badge=target?.isConnected?target:null;
   const intent=badgeInput.consume(badge,event.key,browser.performance.now());
   const {value,interrupted}=consume(event,route);
   // A complete reliable packet already proves the exact barcode. The
   // separate badge heuristic can suppress stray Enter, never veto that proof
   // just because delivery of the same tight strokes was delayed.
   const accepted=value&&!isInnerBoxCommand(value);
   if(!accepted&&!interrupted&&!intent)return;
   stop(event);
   if(accepted)route.scan(value);
   else route.rejectedScan?.();
  },{capture:true,signal});
 }
 doc.addEventListener('blur',event=>{if(fieldTail?.field===event.target)restoreFieldTail(event.target);},{capture:true,signal});
 doc.addEventListener('focusin',event=>{
  if(fieldTail&&fieldTail.field!==event.target)restoreFieldTail();
  invalidate();
 },{signal});
 browser.addEventListener('blur',invalidate,{signal});
 browser.addEventListener('pagehide',event=>{if(!event.persisted)lifecycle.abort();},{signal});
 return {bindCartons,bindReturns,clearCartons:()=>{if(owner===cartonRoute)invalidate();}};
}


const formatFeedback = new WeakMap();
export function flashScanFormat(field, active) {
 if (!field) return;
 const previous=formatFeedback.get(field);
 if (previous) {
  clearTimeout(previous.timer);previous.motion?.cancel();
  formatFeedback.delete(field);field.removeAttribute('data-scan-format-warning');
 }
 if (!active) return;
 field.setAttribute('data-scan-format-warning','');
 const reduce=field.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const offsets=[0,-5,5,-3,3,-1,0];
 const motion=reduce?null:field.animate?.(offsets.map(x=>({transform:'translateX('+x+'px)'})),{duration:280,easing:'linear'});
 const timer=setTimeout(()=>{field.removeAttribute('data-scan-format-warning');formatFeedback.delete(field);},360);
 formatFeedback.set(field,{timer,motion});
}
