import { captureInspectionReading, inspectionReadingTarget } from './inspection-reading-anchor.js';

export function watchScanDock(form,space,signal){
 const viewport=window.visualViewport,compact=window.matchMedia('(max-width: 760px)');
 const card=space.querySelector('.scan-folder'),ledger=space.querySelector('.inspection-ledger-deck');
 const header=document.querySelector('body > header');
 const actions=space.querySelector('#returnPrimaryActions,#cartonPrimaryActions,#physicalPrimaryActions');
 const returnsFooter=space.querySelector('#returnLedgerFooter');
 const scanInput='input:not([readonly]):not(:disabled)';
 const activeField=()=>form.contains(document.activeElement)&&document.activeElement.matches(scanInput);
 let frame=0,timer=0,lastWidth=0,restHeight=0,armed=false,reading,revealFromLedger=false,gestureAt=-Infinity;
 let touchOrigin,scrollIntent,ledgerReached=false,lastScrollY=window.scrollY;
 function updateDock(){
  const height=form.offsetHeight,actionHeight=actions&&(compact.matches||space.hasAttribute('data-reference-returns')?actions.offsetHeight:returnsFooter?.offsetHeight||0);
  const focused=form.contains(document.activeElement),wasOpen=space.hasAttribute('data-scan-keyboard');
  const unzoomed=viewport&&Math.abs(viewport.scale-1)<.02;
  if(lastWidth!==window.innerWidth){
   lastWidth=window.innerWidth;
   restHeight=window.innerHeight;
  }else if(!focused){
   restHeight=Math.max(restHeight,window.innerHeight,viewport?.height||0);
  }
  // Browser chrome can resize or pan the visual viewport with no focused field.
  // Only the keyboard affordance is focus-dependent; dock geometry never is.
  const inset=unzoomed ? Math.max(0,document.documentElement.clientHeight-viewport.height-viewport.offsetTop) : 0;
  const open=compact.matches&&(activeField()||(focused&&wasOpen))&&unzoomed&&Math.max(restHeight,window.innerHeight)-viewport.height>80;
  const write=(name,value)=>{if(space.style.getPropertyValue(name)!==value)space.style.setProperty(name,value);};
  if(height)write('--scan-dock-height',height+'px');if(actions)write('--scan-action-height',height?actionHeight+'px':'0px');
  write('--scan-viewport-inset',Math.round(inset)+'px');
  space.toggleAttribute('data-scan-keyboard',open);
  return open;
 }
 function queueDock(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;updateDock();});
 }
 function visibleTop(){
  return Math.max(viewport.offsetTop,header?.getBoundingClientRect().bottom||0);
 }
 function ledgerAtTop(){
  if(!card?.getClientRects().length||!ledger?.getClientRects().length)return false;
  // Browser chrome can pan the visual viewport; only actual scrolling past the card counts.
  const top=Math.max(0,header?.getBoundingClientRect().bottom||0),bounds=ledger.getBoundingClientRect();
  return card.getBoundingClientRect().bottom<=top&&bounds.top<=top+16&&bounds.bottom>top;
 }
 function recordReadingScroll(){
  if(ledgerReached||(!armed&&scrollIntent&&performance.now()<scrollIntent.until&&window.scrollY-scrollIntent.top>=24)){
   ledgerReached=ledgerAtTop();
  }
 }
 function trackReadingScroll(){
  recordReadingScroll();
  lastScrollY=window.scrollY;
  viewportChanged();
 }
 function rememberScrollStart(event){
  touchOrigin=null;
  if(!compact.matches||!space.contains(event.target)||form.contains(event.target)||event.touches.length!==1)return;
  const touch=event.touches[0];
  touchOrigin={x:touch.clientX,y:touch.clientY,top:window.scrollY};
 }
 function trackTouchScroll(event){
  cancel();
  if(!touchOrigin||event.touches.length!==1)return;
  const touch=event.touches[0],up=touchOrigin.y-touch.clientY;
  if(up>=12&&up>Math.abs(touchOrigin.x-touch.clientX)){
   scrollIntent={top:touchOrigin.top,until:performance.now()+900};
  }
 }
 function trackWheelScroll(event){
  if(!compact.matches||!space.contains(event.target)||event.deltaY<=Math.abs(event.deltaX))return;
  cancel();
  if(!scrollIntent||performance.now()>=scrollIntent.until)scrollIntent={top:Math.min(window.scrollY,lastScrollY)};
  scrollIntent.until=performance.now()+450;
  recordReadingScroll();
 }
 function settleFocus(){
  if(!armed||!updateDock()||!activeField())return;
  armed=false;
  let target=inspectionReadingTarget(reading,space,header);
  // A deliberate return to Last Scanned is separate from preserving the reading anchor.
  if(revealFromLedger&&card?.getClientRects().length){
   target=Math.max(0,window.scrollY+card.getBoundingClientRect().top-visibleTop()-5);
  }
  if(Math.abs(target-window.scrollY)>1)window.scrollTo({top:target,behavior:'instant'});
 }
 function viewportChanged(){
  queueDock();
  if(!armed)return;
  clearTimeout(timer);
  timer=setTimeout(settleFocus,160);
 }
 function start(){
  if(!compact.matches||!activeField()){queueDock();return;}
  if(!space.hasAttribute('data-scan-keyboard')){
   if(performance.now()-gestureAt>750){
    reading={root:window.scrollY,candidates:[]};
    revealFromLedger=false;
   }
   armed=true;
  }
  viewportChanged();
 }
 function rememberTap(event){
  if(!compact.matches||space.hasAttribute('data-scan-keyboard')||!event.target.matches?.(scanInput))return;
  gestureAt=performance.now();
  reading=captureInspectionReading(space,form,header);
  revealFromLedger=ledgerReached&&ledgerAtTop();
  scrollIntent=null;
  ledgerReached=false;
  // Suppress touch's compatibility mousedown focus; a tap still delivers click.
  // Focusing within that user gesture opens the keyboard without native focus scrolling.
  if(event.pointerType==='touch'&&!activeField())event.preventDefault();
  // iOS can leave the scan field focused when the keyboard is dismissed.
  if(activeField()){armed=true;viewportChanged();}
 }
 function focusTap(event){
  if(!compact.matches||activeField()||!event.target.matches?.(scanInput))return;
  if(event.pointerType==='touch'||performance.now()-gestureAt<=750)event.target.focus({preventScroll:true});
 }
 function cancel(){
  armed=false;
  reading=undefined;
  gestureAt=-Infinity;
  clearTimeout(timer);
  queueDock();
 }
 const observer=new ResizeObserver(queueDock);
 observer.observe(form);
 if(actions)observer.observe(actions);
 if(returnsFooter)observer.observe(returnsFooter);
 viewport?.addEventListener('resize',viewportChanged,{signal});
 viewport?.addEventListener('scroll',viewportChanged,{signal});
 compact.addEventListener('change',()=>{ledgerReached=false;scrollIntent=null;cancel();},{signal});
 form.addEventListener('pointerdown',rememberTap,{signal});
 form.addEventListener('click',focusTap,{signal});
 window.addEventListener('scroll',trackReadingScroll,{signal,passive:true});
 form.addEventListener('focusin',start,{signal});
 form.addEventListener('focusout',cancel,{signal});
 // Never restore scroll after the operator deliberately starts a gesture.
 window.addEventListener('touchstart',rememberScrollStart,{signal,passive:true});
 window.addEventListener('touchmove',trackTouchScroll,{signal,passive:true});
 window.addEventListener('wheel',trackWheelScroll,{signal,passive:true});
 signal.addEventListener('abort',()=>{
  observer.disconnect();
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  space.removeAttribute('data-scan-keyboard');
  space.style.removeProperty('--scan-viewport-inset');
  space.style.removeProperty('--scan-dock-height');
  space.style.removeProperty('--scan-action-height');
 },{once:true});
 queueDock();
}
