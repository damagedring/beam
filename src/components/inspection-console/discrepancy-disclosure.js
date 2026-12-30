import { setScopePaneOpen } from './scope-info.js';

// A short pointer preview and an explicit pinned pane share one lifecycle.
// Each workflow provides its own scope, rows, and permitted actions.
export function bindDiscrepancyDisclosure({
 pane,buttons,closeButton,render,scanDock,available=()=>true,firstAction=()=>closeButton,onClose=()=>{},
}){
 const document=pane.ownerDocument,browser=document.defaultView,viewport=browser.visualViewport;
 let active=null,pinned=false,restoring=false,timer=0,positionFrame=0;
 const modal=()=>document.querySelector('dialog[open]');
 const inButton=target=>buttons.some(button=>button.contains(target));
 const cancel=()=>{browser.clearTimeout(timer);timer=0;};
 const visible=button=>!!button?.getClientRects().length&&!button.disabled&&available();
 function close(restore=false){
  cancel();if(positionFrame){browser.cancelAnimationFrame(positionFrame);positionFrame=0;}
  if(!active)return;
  const trigger=active;active=null;pinned=false;
  trigger.setAttribute('aria-expanded','false');
  setScopePaneOpen(pane,false);pane.classList.add('hidden');onClose();
  if(restore&&visible(trigger)){
   restoring=true;trigger.focus({preventScroll:true});restoring=false;
  }
 }
 function position(){
  if(!active||modal())return;
  if(!visible(active)){close();return;}
  const origin=active.getBoundingClientRect(),width=viewport?.width||browser.innerWidth,height=viewport?.height||browser.innerHeight;
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,below=origin.bottom+8;
  const edge=12,paneWidth=pane.offsetWidth,paneHeight=pane.offsetHeight;
  const x=Math.max(left+edge,Math.min(origin.left,left+width-paneWidth-edge))+'px';
  const y=Math.max(top+edge,below+paneHeight<=top+height-edge?below:origin.top-paneHeight-8)+'px';
  if(pane.style.left!==x)pane.style.left=x;if(pane.style.top!==y)pane.style.top=y;
 }
 function queuePosition(){if(active&&!positionFrame)positionFrame=browser.requestAnimationFrame(()=>{positionFrame=0;position();});}
 function show(trigger,pin=false,keyboard=false){
  cancel();
  if(!visible(trigger)||modal()||(pinned&&!pin)||(!pin&&document.querySelector('.scope-receipt-popover:not([hidden])')))return;
  if(active&&active!==trigger)active.setAttribute('aria-expanded','false');
  active=trigger;pinned=pin;
  trigger.setAttribute('aria-expanded','true');
  pane.classList.remove('hidden');
  render(trigger.dataset.kind);
  setScopePaneOpen(pane,true);position();
  if(keyboard)firstAction(trigger.dataset.kind)?.focus({preventScroll:true});
 }
 function leave(){if(!pinned&&!modal()){cancel();timer=browser.setTimeout(()=>close(),180);}}
 for(const button of buttons){
  button.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')show(button);});
  button.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse'&&!pane.contains(event.relatedTarget))leave();});
  button.addEventListener('focus',()=>{if(!restoring)show(button);});
  button.addEventListener('blur',event=>{if(!pane.contains(event.relatedTarget))leave();});
  button.addEventListener('click',event=>{
   if(pinned&&active===button)close(true);
   else show(button,true,event.detail===0);
  });
 }
 pane.addEventListener('pointerenter',cancel);
 pane.addEventListener('pointerleave',event=>{if(!inButton(event.relatedTarget))leave();});
 pane.addEventListener('focusout',event=>{
  const next=event.relatedTarget;
  if(next&&!modal()&&!pane.contains(next)&&!inButton(next)&&!scanDock?.contains(next))close();
 });
 closeButton.addEventListener('click',()=>close(true));
 document.addEventListener('pointerdown',event=>{
  if(!pane.contains(event.target)&&!inButton(event.target)&&!scanDock?.contains(event.target)&&!modal())close();
 });
 document.addEventListener('keydown',event=>{
  if(!active||event.key!=='Escape'||event.defaultPrevented||modal())return;
  event.preventDefault();event.stopImmediatePropagation();close(true);
 },true);
 browser.addEventListener('resize',()=>close());
 browser.addEventListener('scroll',event=>{if(active&&!pane.contains(event.target))queuePosition();},true);
 viewport?.addEventListener('scroll',queuePosition);viewport?.addEventListener('resize',queuePosition);
 browser.addEventListener('blur',()=>close());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close();});
 return {close,active:()=>active,refresh(data){
  if(!active)return;
  if(!visible(active)){close();return;}
  render(active.dataset.kind,data);position();
 }};
}
