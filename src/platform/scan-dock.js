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
  const write=(name,value)=>{if(space.style.getPropertyValue(name)!==value)space.style.setProperty(name,value);};
  const height=form.offsetHeight;if(height)write('--scan-dock-height',height+'px');
  if(actions){const actionHeight=compact.matches||space.hasAttribute('data-reference-returns')?actions.offsetHeight:returnsFooter?.offsetHeight||0;write('--scan-action-height',height?actionHeight+'px':'0px');}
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

// The scan command supplies the accepted event. Focus, suffix handling and
// confirmation are local to this dock and cannot submit the product form.
export function attachEntryDock({field,l,profile,prepare,valid,canEdit,capture}){
 const host=field.closest('.beam-scan-entry'),form=field.form;
 if(!host)return;
 const toggle=document.createElement('button'),strip=document.createElement('div');
 toggle.type='button';toggle.className='entry-toggle';
 toggle.innerHTML='<svg viewBox="0 0 32 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 10h8M6 6v8"/><rect x="13" y="3" width="17" height="14" rx="3"/><path d="M19 7v6m-1-6h2m-2 6h2"/></svg>';
 strip.className='entry-strip';strip.hidden=true;
 host.prepend(toggle);
 host.append(strip);
 let armed=false,draft=null,saving=false;
 const suspended=new Map();
 const draftKey=scope=>scope.draftKey??scope.key;
 function reconcileScope(){
  const next=capture();
  if(draft&&(!next||draft.scope.key!==next.key||draft.scope.source!==next.source)){
   suspended.set(draftKey(draft.scope),{...draft,controls:[...strip.childNodes],code:field.value});
   draft=null;strip.replaceChildren();strip.hidden=true;
   form.removeAttribute('data-entry');field.readOnly=false;field.value='';
  }
  const previous=next&&suspended.get(draftKey(next));
  if(!draft&&previous&&previous.scope.source===next.source){
   draft=previous;suspended.delete(draftKey(next));armed=true;
   strip.replaceChildren(...previous.controls);strip.hidden=false;form.dataset.entry='editing';
   field.value=previous.code;field.readOnly=true;
  }
 }
 function sync(){
  if(draft||suspended.size)reconcileScope();
  toggle.title=l('데이터 입력','Data Entry');
  toggle.setAttribute('aria-label',toggle.title);
  toggle.setAttribute('aria-pressed',String(armed));
 }
 function collapse(){
  draft=null;strip.replaceChildren();strip.hidden=true;form.removeAttribute('data-entry');
  field.readOnly=false;field.value='';sync();field.focus({preventScroll:true});
 }
 function expand(config,event){
  strip.replaceChildren();strip.hidden=false;form.dataset.entry=event?'editing':'armed';
  const controls=[];
  if(event){
   field.value=event.value??event.code??event.barcode??event.sku;
   field.readOnly=true;
  }
  function fail(input,message){
   input.setCustomValidity(message);input.focus();input.reportValidity();
  }
  async function commit(){
   if(saving||!draft)return;
   const current=draft;
   for(const [i,input] of controls.entries()){
    if(!valid(config.fields[i],input.value)){
     fail(input,l('입력값을 확인하세요.','Check this value.'));return;
    }
   }
   saving=true;
   for(const control of controls)control.readOnly=true;
   try{
    const values=config.fields.map(({id},i)=>[id,controls[i].value]);
    if(await current.save([{id:event.id,values}])&&current===draft){collapse();return;}
   }catch{}
   finally{saving=false;for(const control of controls)control.readOnly=false;}
   if(current!==draft)return;
   fail(controls[0],l('저장하지 못했어요. 작업과 프로필을 확인하세요.','Could not save. Check work and profile.'));
  }
  function confirm(){
   const answer=document.createElement('input');
   answer.className='entry-answer';answer.placeholder=l('저장 Y / 수정 N','Save Y / Edit N');
   answer.setAttribute('aria-label',answer.placeholder);
   strip.append(answer);answer.focus();
   answer.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229||e.repeat)return;
    e.preventDefault();
    if(saving)return;
    if(e.key.toUpperCase()==='Y'){answer.remove();void commit();}
    else if(e.key.toUpperCase()==='N'||e.key==='Escape'){answer.remove();controls[0].focus();controls[0].select();}
   };
  }
  for(const [index,definition] of config.fields.entries()){
   const label=document.createElement('label'),title=document.createElement('span'),input=document.createElement('input');
   title.textContent=definition.name+(definition.required?' *':'');
   title.title=title.textContent;
   input.autocomplete='off';input.spellcheck=false;input.maxLength=2048;
   input.setAttribute('aria-label',definition.name);
   input.placeholder=definition.type==='enum'?definition.options.slice(0,3).join(' / '):
    definition.type==='date'?'YYYY-MM-DD':l('스캔 또는 입력','Scan or type');
   input.disabled=!event;
   input.value=definition.id==='grade'?event?.grade??'':event?.entries?.[definition.id]?.value??'';
   label.append(title,input);strip.append(label);controls.push(input);
   input.oninput=()=>{input.setCustomValidity('');label.removeAttribute('data-valid');};
   input.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229)return;
    if(e.key!=='Enter'&&(e.key!=='Tab'||e.shiftKey))return;
    e.preventDefault();
    if(e.repeat||saving||strip.querySelector('.entry-answer'))return;
    input.setCustomValidity('');
    if(!valid(definition,input.value)){
     fail(input,l('입력값을 확인하세요.','Check this value.'));return;
    }
    label.dataset.valid='';
    if(controls[index+1])controls[index+1].focus();
    else if(config.confirm)confirm();
    else void commit();
   };
  }
  if(event)controls[0].focus();else field.focus({preventScroll:true});
 }
 toggle.onclick=async()=>{
  if(saving)return;
  if(armed){
   if(draft){
    const existing=strip.querySelector('.entry-discard');
    const resume=()=>{
     strip.querySelector('.entry-discard')?.remove();
     strip.querySelector('label input')?.focus();
    };
    if(existing){resume();return;}
    strip.querySelector('.entry-answer')?.remove();
    const discard=document.createElement('button');
    discard.className='entry-discard';discard.type='button';
    discard.textContent=l('입력값 버리기 · 표에서 나중에 입력','Discard draft · edit later in table');
    discard.onkeydown=e=>{
     e.stopPropagation();
     if(e.key==='Enter')e.preventDefault();
     if(e.key==='Escape')resume();
    };
    discard.onclick=()=>{armed=false;collapse();};
    strip.append(discard);discard.focus();return;
   }
   armed=false;strip.hidden=true;strip.replaceChildren();form.removeAttribute('data-entry');sync();field.focus();
   return;
  }
  if(!profile().fields.length)await profile().edit?.();
  const config=profile();if(!config.fields.length)return;
  armed=true;sync();expand(config);
 };
 form.addEventListener('submit',e=>{if(draft){e.stopImmediatePropagation();e.preventDefault();}},true);
 window.addEventListener('beforeunload',e=>{if(draft||suspended.size){e.preventDefault();e.returnValue='';}});
 sync();
 return {sync,pending:()=>!!draft,accepted(event){
  if(!armed||draft)return;
  if(!canEdit(event)){
   field.setCustomValidity(l('낱개 스캔만 데이터를 입력할 수 있어요.','Data Entry is available for single units only.'));
   field.reportValidity();field.setCustomValidity('');return;
  }
  const config=profile();
  queueMicrotask(()=>{
   const save=prepare(config);
   if(!save||draft||!config.fields.length)return;
   draft={save,scope:capture()};expand(config,event);
  });
 }};
}
