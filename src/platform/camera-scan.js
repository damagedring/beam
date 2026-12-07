import { createCameraDecoder } from './camera-decoder.js';
import { createCameraSession } from './camera-session.js';
import { captureInspectionReading, inspectionReadingTarget } from './inspection-reading-anchor.js';

export function createCameraScanGate(){
 let current='',hits=0,last='',missSince=null,misses=0;
 return (code,at)=>{
  if(!code){
   current='';hits=0;missSince??=at;misses++;
   if(misses>=5&&at-missSince>=960)last='';
   return '';
  }
  missSince=null;misses=0;
  if(current!==code){current=code;hits=0;}
  if(++hits<2||code===last)return '';
  last=code;return code;
 };
}
let releaseActiveCamera;

export function attachMobileCamera({field,scope,submit,unlockAudio,focusFrame=()=>false,setupDialog=null,oneShot=false,manageDock=true,l}){
 const form=field.form,small=matchMedia('(max-width: 760px)');
 const section=document.createElement('section');
 section.className='beam-camera';
 section.innerHTML='<button class="beam-camera-toggle" type="button" aria-expanded="false"><svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span class="beam-sr"></span></button><div class="beam-camera-window" hidden><video autoplay muted playsinline disablepictureinpicture></video><span class="beam-camera-guide" aria-hidden="true"></span><span class="beam-camera-recorded" role="status"></span><button class="beam-camera-flip" type="button" hidden><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 9a7 7 0 0 0-12-3L4 9m0-5v5h5m-4 6a7 7 0 0 0 12 3l3-3m0 5v-5h-5"/></svg></button><button class="beam-camera-close" type="button" hidden>×</button></div><p class="beam-camera-state" role="status" hidden></p>';
 const console=form.closest('.inspection-console');
 const preview=console?.querySelector('[data-scan-preview]');
 if(preview)preview.prepend(section);else form.after(section);
 const space=console?.closest('#sheetWorkspace,#cartonWorkspace')??console;
 const toggle=section.querySelector('button'),label=toggle.lastElementChild,viewport=section.querySelector('.beam-camera-window');
 const entry=document.createElement('div');entry.className='beam-scan-entry';
 field.before(entry);entry.append(field,toggle);
 const prompt=form.querySelector('.beam-scan-prompt');if(prompt)entry.append(prompt);
 const video=viewport.firstElementChild,recorded=viewport.querySelector('.beam-camera-recorded'),flip=viewport.querySelector('.beam-camera-flip'),close=viewport.lastElementChild,status=section.lastElementChild;
 viewport.id=field.id+'-camera-window';toggle.setAttribute('aria-controls',viewport.id);
 let session=null,errorLabel=null,errorScope=null,viewLifetime;
 const cameraSurfaceOpen=()=>[...document.querySelectorAll('dialog[open]')].every(dialog=>dialog===setupDialog);
 const active=()=>viewLifetime&&!viewLifetime.signal.aborted&&small.matches&&!document.hidden&&!field.disabled&&!field.closest('[hidden],[inert]')&&cameraSurfaceOpen()&&scope();
 function owns(run){
  if(session!==run)return false;
  if(active()===run.scope)return true;
  stop();
  return false;
 }
 function message(pair){if(status.hidden===!!pair)status.hidden=!pair;status.textContent=pair?l(...pair):'';}
 function refresh(){
  const available=active();
  if(section.hidden===!!available)section.hidden=!available;
  if(toggle.hidden===!!available)toggle.hidden=!available;
  if(session&&available!==session.scope)stop();
  if(errorLabel&&available!==errorScope){
   errorLabel=null;errorScope=null;
   space?.style.removeProperty('--camera-align-space');
  }
  toggle.setAttribute('aria-expanded',String(!!session));
  label.textContent=session?l('카메라 끄기','Turn off camera'):l('카메라 스캔','Scan with camera');
  flip.setAttribute('aria-label',session?.facing==='user'?l('후면 카메라로 전환','Switch to rear camera'):l('전면 카메라로 전환','Switch to front camera'));
  close.setAttribute('aria-label',l('카메라 끄기','Turn off camera'));
  if(!session)message(errorLabel);
 }
 function stop(keepSpace=false){
  const run=session;session=null;
  if(releaseActiveCamera===release)releaseActiveCamera=undefined;
  run?.close();
  if(!keepSpace)space?.style.removeProperty('--camera-align-space');
  if(video.srcObject){video.pause();video.srcObject=null;}
  recorded.textContent='';viewport.classList.remove('is-recorded');
  flip.hidden=true;close.hidden=true;viewport.hidden=true;toggle.setAttribute('aria-expanded','false');
  label.textContent=l('카메라 스캔','Scan with camera');
  message(errorLabel);
 }
 function release(){stop();}
 function fail(run,error){
  if(run&&!owns(run))return;
  errorScope=active();
  errorLabel=error?.name==='NotAllowedError'?
   ['카메라 권한이 필요해요. Safari에서 이 페이지를 직접 열거나 수기로 입력해 주세요.','Allow camera access, open this page directly in Safari, or enter the barcode.']:
   ['카메라를 사용할 수 없어요. 다시 시도하거나 바코드를 직접 입력해 주세요.','Camera unavailable. Try again or enter the barcode.'];
  stop();
  if(errorScope&&focusFrame())alignViewport(status);
 }
 function alignViewport(target){
  const scroll=document.scrollingElement;
  if(!scroll)return;
  const header=document.querySelector('body > header');
  const pinned=header&&getComputedStyle(header).position==='sticky';
  const inset=(pinned?header.offsetHeight:0)+(parseFloat(getComputedStyle(target).scrollMarginBlockStart)||0);
  const delta=target.getBoundingClientRect().top-inset;
  if(space){
   // Let even a short inspection bring the viewfinder below the sticky navigation.
   const lack=delta-(scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop);
   if(lack>0)space.style.setProperty('--camera-align-space',Math.ceil(lack+2)+'px');
  }
  window.scrollBy({top:delta,behavior:'instant'});
 }
 function confirm(run){
  if(!owns(run))return;
  viewport.classList.add('is-recorded');
  recorded.textContent=l('스캔 기록됨','Scan recorded');
  run.schedule('feedback',()=>{viewport.classList.remove('is-recorded');recorded.textContent='';},620);
  try{navigator.vibrate?.(24);}catch{/* Haptics are optional. */}
 }
 async function start(facing='environment',select=createCameraScanGate(),align=true){
  const selected=active();
  if(!selected)return;
  errorLabel=null;errorScope=null;
  if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia){fail(null,{name:'NotAllowedError'});return;}
  releaseActiveCamera?.();
  unlockAudio?.();
  const run=createCameraSession(selected,facing,select);
  session=run;
  releaseActiveCamera=release;
  refresh();viewport.hidden=false;
  message(facing==='user'?['전면 카메라 여는 중…','Opening the front camera…']:['후면 카메라 여는 중…','Opening the rear camera…']);
  if(align&&focusFrame())alignViewport(viewport);
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:720}}});
   owns(run);
   if(!run.useStream(stream))return;
   stream.getVideoTracks().forEach(track=>track.addEventListener('ended',()=>fail(run),{once:true,signal:run.signal}));
   video.muted=true;video.srcObject=stream;
   await video.play();
   if(!owns(run))return;
   const decoder=await createCameraDecoder();
   owns(run);
   if(!run.useDecoder(decoder))return;
   flip.hidden=false;close.hidden=!focusFrame();
   if(oneShot)message(['반송장 바코드를 가이드 안에 맞춰 주세요.','Align the return waybill barcode inside the guide.']);
   else if(focusFrame())message(['같은 바코드는 잠깐 뗐다가 다시 비춰 주세요.','Move the same barcode away briefly before scanning again.']);
   else message(['바코드를 가이드 안에 맞춰 주세요. 같은 상품은 바코드를 잠깐 뗐다가 다시 비춰 주세요.','Align the barcode inside the guide. Move it away briefly before scanning the same code again.']);
   const tick=()=>{
    if(!owns(run))return;
    try{
     if(oneShot||!field.value){
      const code=run.select(run.read(video).trim(),performance.now());
      if(code&&code.length<=256&&!/[\x00-\x1f\x7f]/.test(code)&&submit(code)){
       confirm(run);
       if(oneShot){closeCamera();return;}
      }
     }
    }catch(error){fail(run,error);return;}
    run.schedule('frame',tick,160);
   };
   tick();
  }catch(error){fail(run,error);}
 }
 function toggleCamera(){if(session)stop();else void start();}
 function switchCamera(){
  const run=session;
  if(!run)return;
  stop(true);void start(run.facing==='user'?'environment':'user',run.select,false);toggle.focus({preventScroll:true});
 }
 function closeCamera(){
  stop();
  form.scrollIntoView({block:'start',behavior:'instant'});
  toggle.focus({preventScroll:true});
 }
 function escape(event){
  if(event.key!=='Escape'||!session)return;
  event.preventDefault();event.stopPropagation();stop();toggle.focus();
 }
 const pageLifetime=new AbortController();
 function attachView(){
  if(viewLifetime&&!viewLifetime.signal.aborted)return;
  viewLifetime=new AbortController();
  const {signal}=viewLifetime;
  toggle.addEventListener('click',toggleCamera,{signal});
  flip.addEventListener('click',switchCamera,{signal});
  close.addEventListener('click',closeCamera,{signal});
  window.addEventListener('keydown',escape,{capture:true,signal});
  small.addEventListener('change',refresh,{signal});
  document.addEventListener('visibilitychange',refresh,{signal});
  const observer=new MutationObserver(refresh);
  observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','inert','disabled','open','data-beam-view']});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  if(space&&manageDock)watchScanDock(form,space,signal);
  refresh();
 }
 function detachView(){
  viewLifetime?.abort();
  stop();
  refresh();
 }
 window.addEventListener('pagehide',event=>{
  detachView();
  if(!event.persisted)pageLifetime.abort();
 },{signal:pageLifetime.signal});
 window.addEventListener('pageshow',attachView,{signal:pageLifetime.signal});
 attachView();
 return {refresh,dispose(){detachView();pageLifetime.abort();}};
}

export function watchScanDock(form,space,signal){
 const viewport=window.visualViewport,compact=window.matchMedia('(max-width: 760px)');
 const card=space.querySelector('.scan-folder'),ledger=space.querySelector('.inspection-ledger-deck');
 const header=document.querySelector('body > header');
 const scanInput='input:not([readonly]):not(:disabled)';
 const activeField=()=>form.contains(document.activeElement)&&document.activeElement.matches(scanInput);
 let frame=0,timer=0,lastWidth=0,restHeight=0,armed=false,reading,revealFromLedger=false,gestureAt=-Infinity;
 let touchOrigin,scrollIntent,ledgerReached=false,lastScrollY=window.scrollY;
 function updateDock(){
  const height=form.offsetHeight;
  if(height)space.style.setProperty('--scan-dock-height',height+'px');
  const focused=form.contains(document.activeElement),wasOpen=space.hasAttribute('data-scan-keyboard');
  const unzoomed=viewport&&Math.abs(viewport.scale-1)<.02;
  if(lastWidth!==window.innerWidth){
   lastWidth=window.innerWidth;
   restHeight=window.innerHeight;
  }else if(!focused){
   restHeight=Math.max(restHeight,window.innerHeight,viewport?.height||0);
  }
  const inset=focused&&unzoomed ? Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop) : 0;
  const open=compact.matches&&(activeField()||(focused&&wasOpen))&&unzoomed&&Math.max(restHeight,window.innerHeight)-viewport.height>80;
  space.style.setProperty('--scan-keyboard-inset',Math.round(inset)+'px');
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
  space.style.removeProperty('--scan-keyboard-inset');
  space.style.removeProperty('--scan-dock-height');
 },{once:true});
 queueDock();
}
