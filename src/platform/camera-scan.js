import { createCameraDecoder } from './camera-decoder.js';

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
const stopTracks=stream=>stream?.getTracks().forEach(track=>track.stop());
export function attachMobileCamera({field,scope,submit,unlockAudio,focusFrame=()=>false,l}){
 const form=field.form,small=matchMedia('(max-width: 760px)');
 const section=document.createElement('section');
 section.className='beam-camera';
 section.innerHTML='<button class="beam-camera-toggle" type="button" aria-expanded="false"><svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span class="beam-sr"></span></button><div class="beam-camera-window" hidden><video autoplay muted playsinline disablepictureinpicture></video><span class="beam-camera-guide" aria-hidden="true"></span><span class="beam-camera-recorded" role="status"></span><button class="beam-camera-flip" type="button" hidden><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 9a7 7 0 0 0-12-3L4 9m0-5v5h5m-4 6a7 7 0 0 0 12 3l3-3m0 5v-5h-5"/></svg></button><button class="beam-camera-close" type="button" hidden>×</button></div><p class="beam-camera-state" role="status" hidden></p>';
 const console=form.closest('.inspection-console');
 const preview=console?.querySelector('[data-scan-preview]');
 if(preview)preview.prepend(section);else form.after(section);
 if(console)watchScanDock(form,console.closest('#sheetWorkspace,#cartonWorkspace')??console);
 const toggle=section.querySelector('button'),label=toggle.lastElementChild,viewport=section.querySelector('.beam-camera-window');
 const entry=document.createElement('div');entry.className='beam-scan-entry';
 field.before(entry);entry.append(field,toggle);
 const prompt=form.querySelector('.beam-scan-prompt');if(prompt)entry.append(prompt);
 const video=viewport.firstElementChild,recorded=viewport.querySelector('.beam-camera-recorded'),flip=viewport.querySelector('.beam-camera-flip'),close=viewport.lastElementChild,status=section.lastElementChild;
 viewport.id=field.id+'-camera-window';toggle.setAttribute('aria-controls',viewport.id);
 let session=null,errorLabel=null,spaceOwner=null;
 const active=()=>small.matches&&!document.hidden&&!field.disabled&&!field.closest('[hidden],[inert]')&&!document.querySelector('dialog[open]')&&scope();
 function message(pair){if(status.hidden===!!pair)status.hidden=!pair;status.textContent=pair?l(...pair):'';}
 function refresh(){
  const available=active();
  if(section.hidden===!!available)section.hidden=!available;
  if(toggle.hidden===!!available)toggle.hidden=!available;
  if(session&&available!==session.scope)stop();
  toggle.setAttribute('aria-expanded',String(!!session));
  label.textContent=session?l('카메라 끄기','Turn off camera'):l('카메라 스캔','Scan with camera');
  flip.setAttribute('aria-label',session?.facing==='user'?l('후면 카메라로 전환','Switch to rear camera'):l('전면 카메라로 전환','Switch to front camera'));
  close.setAttribute('aria-label',l('카메라 끄기','Turn off camera'));
  if(!session)message(errorLabel);
 }
 function stop(keepSpace=false){
  const run=session;session=null;
  if(run){clearTimeout(run.timer);clearTimeout(run.feedback);stopTracks(run.stream);}
  if(!keepSpace&&spaceOwner){spaceOwner.style.removeProperty('padding-block-end');spaceOwner=null;}
  if(video.srcObject){video.pause();video.srcObject=null;}
  recorded.textContent='';viewport.classList.remove('is-recorded');
  flip.hidden=true;close.hidden=true;viewport.hidden=true;toggle.setAttribute('aria-expanded','false');
  label.textContent=l('카메라 스캔','Scan with camera');
  message(errorLabel);
 }
 function fail(error){
  errorLabel=error?.name==='NotAllowedError'?
   ['카메라 권한이 필요해요. Safari에서 이 페이지를 직접 열거나 수기로 입력해 주세요.','Allow camera access, open this page directly in Safari, or enter the barcode.']:
   ['카메라를 사용할 수 없어요. 다시 시도하거나 바코드를 직접 입력해 주세요.','Camera unavailable. Try again or enter the barcode.'];
  stop();
 }
 function alignViewport(){
  const scroll=document.scrollingElement;
  spaceOwner=form.closest('.carton-scan-first');
  if(scroll&&spaceOwner){
   // Short inspections need extra scroll room to place the viewfinder near the visible top.
   const inset=parseFloat(getComputedStyle(viewport).scrollMarginBlockStart)||0;
   const lack=viewport.getBoundingClientRect().top-inset-(scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop);
   if(lack>0)spaceOwner.style.paddingBlockEnd=Math.ceil(lack+2)+'px';
  }
  viewport.scrollIntoView({block:'start',behavior:'instant'});
 }
 function confirm(run){
  if(session!==run)return;
  viewport.classList.add('is-recorded');
  recorded.textContent=l('스캔 기록됨','Scan recorded');
  clearTimeout(run.feedback);
  run.feedback=setTimeout(()=>{viewport.classList.remove('is-recorded');recorded.textContent='';},620);
  try{navigator.vibrate?.(24);}catch{/* Haptics are optional. */}
 }
 async function start(facing='environment',select=createCameraScanGate(),align=true){
  const selected=active();
  if(!selected)return;
  errorLabel=null;
  if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia){fail({name:'NotAllowedError'});return;}
  unlockAudio?.();
  const run={scope:selected,facing,select,stream:null,timer:0,feedback:0};session=run;
  refresh();viewport.hidden=false;
  message(facing==='user'?['전면 카메라 여는 중…','Opening the front camera…']:['후면 카메라 여는 중…','Opening the rear camera…']);
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:720}}});
   if(session!==run||active()!==run.scope){stopTracks(stream);if(session===run)stop();return;}
   run.stream=stream;stream.getVideoTracks().forEach(track=>track.addEventListener('ended',()=>{if(session===run)fail();},{once:true}));
   video.muted=true;video.srcObject=stream;
   await video.play();
   const decode=await createCameraDecoder();
   if(session!==run)return;
   flip.hidden=false;close.hidden=!focusFrame();
   if(focusFrame())message(['같은 바코드는 잠깐 뗐다가 다시 비춰 주세요.','Move the same barcode away briefly before scanning again.']);
   else message(['바코드를 가이드 안에 맞춰 주세요. 같은 상품은 바코드를 잠깐 뗐다가 다시 비춰 주세요.','Align the barcode inside the guide. Move it away briefly before scanning the same code again.']);
   if(align&&focusFrame())alignViewport();
   const tick=()=>{
    if(session!==run)return;
    if(active()!==run.scope){stop();return;}
    try{
     if(!field.value){
      const code=select(decode(video).trim(),performance.now());
      if(code&&code.length<=256&&!/[\x00-\x1f\x7f]/.test(code)&&submit(code))confirm(run);
     }
    }catch(error){fail(error);return;}
    if(session===run)run.timer=setTimeout(tick,160);
   };
   tick();
  }catch(error){if(session===run)fail(error);}
 }
 toggle.addEventListener('click',()=>{if(session)stop();else void start();});
 flip.addEventListener('click',()=>{
  const run=session;
  if(!run)return;
  stop(true);void start(run.facing==='user'?'environment':'user',run.select,false);toggle.focus({preventScroll:true});
 });
 close.addEventListener('click',()=>{stop();form.scrollIntoView({block:'start',behavior:'instant'});toggle.focus({preventScroll:true});});
 window.addEventListener('keydown',event=>{if(event.key==='Escape'&&session){event.preventDefault();event.stopPropagation();stop();toggle.focus();}},true);
 small.addEventListener('change',refresh);
 document.addEventListener('visibilitychange',refresh);
 window.addEventListener('pagehide',()=>stop());
 window.addEventListener('pageshow',refresh);
 new MutationObserver(refresh).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','inert','disabled','open','data-beam-view']});
 new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 refresh();
}

function watchScanDock(form,space){
 const viewport=window.visualViewport;
 const resize=()=>{
  const height=form.offsetHeight;
  if(height)space.style.setProperty('--scan-dock-height',height+'px');
  const focused=form.contains(document.activeElement);
  const keyboard=focused&&viewport&&viewport.scale===1?Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop):0;
  form.style.setProperty('--scan-keyboard-inset',Math.round(keyboard)+'px');
 };
 new ResizeObserver(resize).observe(form);
 viewport?.addEventListener('resize',resize);
 viewport?.addEventListener('scroll',resize);
 form.addEventListener('focusin',resize);
 form.addEventListener('focusout',()=>requestAnimationFrame(resize));
}
