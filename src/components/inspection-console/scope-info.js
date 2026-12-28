// Results alone opens the passive preview. Click, tap and keyboard pin the same receipt.
export function bindResultsDisclosure({button,pane,closeButton,scanner,beforeOpen=()=>true,onClose=()=>{}}){
 const document=button.ownerDocument,browser=document.defaultView,viewport=browser.visualViewport;
 let timer=0,pinned=false,key=null,hoverSuppressed=false,returnFocus=button;
 const visible=()=>button.getClientRects().length>0;
 const cancelLeave=()=>{if(timer)browser.clearTimeout(timer);timer=0;};
 function position(){
  if(pane.hidden)return;
  if(!visible()){close();return;}
  const height=viewport?.height||browser.innerHeight,width=viewport?.width||browser.innerWidth;
  pane.style.setProperty('--results-view-height',height+'px');
  pane.style.setProperty('--results-view-width',width+'px');
  pane.style.setProperty('--results-view-x',((viewport?.offsetLeft||0)+width/2)+'px');
  pane.style.setProperty('--results-view-y',((viewport?.offsetTop||0)+height/2)+'px');
 }
 function close(restore=false){
  cancelLeave();
  if(pane.hidden)return;
  const restoreTrigger=restore&&pinned;
  if(restore)hoverSuppressed=true;
  const inside=pane.contains(document.activeElement);
  setScopePaneOpen(pane,false);
  pane.inert=true;pinned=false;delete pane.dataset.preview;
  button.setAttribute('aria-expanded','false');onClose();
  if(restoreTrigger&&returnFocus?.getClientRects().length)returnFocus.focus({preventScroll:true});
  else if(inside&&scanner?.getClientRects().length&&!scanner.disabled)scanner.focus({preventScroll:true});
 }
 function open(pin,focus=closeButton,source=button){
  cancelLeave();
  if((!pin&&hoverSuppressed)||!visible()||button.disabled||(pinned&&!pin)||document.querySelector('dialog[open]')||!beforeOpen())return;
  pinned=pin;returnFocus=source;pane.inert=!pin;pane.dataset.preview=String(!pin);
  setScopePaneOpen(pane,true);position();
  button.setAttribute('aria-expanded','true');
  if(pin)focus?.focus({preventScroll:true});
 }
 function leave(){
  if(!pinned&&!pane.hidden&&!timer)timer=browser.setTimeout(()=>close(),240);
 }
 button.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')open(false);});
 button.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse')leave();});
 button.addEventListener('click',()=>{if(pinned)close(true);else open(true);});
 closeButton.addEventListener('click',()=>close(true));
 document.addEventListener('pointermove',event=>{
  if(event.pointerType!=='mouse'||(pane.hidden&&!hoverSuppressed)||pinned)return;
  const inside=node=>{const r=node.getBoundingClientRect();return event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom;};
  const overButton=inside(button);
  if(!overButton)hoverSuppressed=false;
  if(overButton||!pane.hidden&&inside(pane))cancelLeave();else leave();
 },{passive:true});
 document.addEventListener('pointerdown',event=>{
  if(!pane.hidden&&!document.querySelector('dialog[open]')&&!button.contains(event.target)&&!pane.contains(event.target))close();
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||pane.hidden||event.defaultPrevented||document.querySelector('dialog[open]'))return;
  event.preventDefault();event.stopImmediatePropagation();close(true);
 },true);
 const reflow=()=>{if(pinned)position();else close();};
 browser.addEventListener('resize',reflow);
 browser.addEventListener('scroll',event=>{if(!pane.contains(event.target))reflow();},true);
 for(const type of ['resize','scroll'])viewport?.addEventListener(type,reflow);
 const size=new browser.ResizeObserver(()=>{if(!pane.hidden)position();});
 size.observe(button);
 browser.addEventListener('blur',()=>close());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close();});
 return {close,openPinned:(target,source)=>open(true,target,source),setScope(next){if(key!==next){close();key=next;}}};
}

// Keep the receipt and backdrop above sticky navigation and order readouts.
export function setScopePaneOpen(pane,open){
 const topLayer=typeof pane.showPopover==='function';
 if(!open&&topLayer&&pane.matches(':popover-open'))pane.hidePopover();
 pane.hidden=!open;
 if(open&&topLayer&&!pane.matches(':popover-open')){
  pane.setAttribute('popover','manual');
  pane.showPopover();
 }
}

// Display a recorded external identifier only when it is unambiguous and not
// already the visible identity/tracking value; never substitute an internal ID.
export function paintInspectionExternalId(element,values,l,{excluded=[]}={}){
 const ids=[...new Set(values.filter(value=>typeof value==='string'&&value.trim()))];
 const id=ids.length===1&&!excluded.includes(ids[0])?ids[0]:'';
 element.hidden=!id;
 element.querySelector('span').textContent=l('외부 식별자','External ID');
 element.querySelector('strong').textContent=id;
}
