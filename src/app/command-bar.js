import {encodeReceiptCode128} from '../domain/code128.js';
import {createOutboundReceipts} from '../features/cartons/outbound-receipts.js';
import {commandReturnReel} from './command-return-reel.js';
const modes=[
 {kind:'inbound',word:'Inbound',ko:'입고'},
 {kind:'outbound',word:'Outbound',ko:'출고'},
 {kind:'inventory',word:'Inventory',ko:'재고관리'},
 {kind:'returns',word:'Returns',ko:'반품'},
];
// The command bar sends identifiers to the existing workflows, never to product scan handlers.
export function attachCommandBar({$,document,window,l,resolve,navigation,showHome,openSearch,openWorkspace,openNewTask,canLeave,blocked,active,cartons,openCarton,paintReturns,defaultMode=()=>'returns'}){
 const dialog=$('beamCommand'),form=$('beamCommandForm'),choose=$('beamCommandChoose');
 const input=$('beamCommandValue'),label=$('beamCommandLabel'),go=$('beamCommandGo');
 const selection=$('beamCommandSelection'),menu=$('beamCommandChoices'),feedback=$('beamCommandFeedback');
 const box=$('beamCommandBox'),boxField=$('beamCommandBoxField'),matches=$('beamCommandMatches');
 const viewport=window.visualViewport;
 const homeAnchor=$('beamHomeLauncher'),hero=homeAnchor.parentElement,panel=form.parentElement;
 const dockAnchor=document.createComment('beam-command-dock'),heroAnchor=document.createComment('beam-home-hero');
 const close=$('beamCommandClose'),resume=$('beamCommandResume'),workFolders=$('beamWorkFolder');
 hero.before(heroAnchor);
 const workMark=$('beamHomeCommand').querySelector('svg').cloneNode(true);
 workMark.querySelector('defs')?.remove();
 workMark.classList.add('beam-work-mark');
 hero.append(workMark);
 dialog.before(dockAnchor);
 $('beamHomeTitle').prepend($('beamHomeCommand'));
 $('beamHomeCommand').removeAttribute('aria-haspopup');
 const browse=$('beamCommandBrowse'),tools=$('beamCommandHomeTools');
 const completion=$('beamCommandCompletion'),receipt=$('beamCommandFinishedReceipt'),result=$('beamCommandFinishedResult'),pdf=$('beamCommandFinishedPdf');
 const inline=()=>dialog.hasAttribute('data-home');
 const homeLayout=()=>inline()||dialog.hasAttribute('data-launcher-home');
 function putHomeInLauncher(){
  if(dialog.hasAttribute('data-launcher-home'))return;
  dialog.dataset.launcherHome='';
  dialog.append(hero,close,workMark);
  homeAnchor.append(panel);
  document.dispatchEvent(new window.CustomEvent('beam-launcher-home',{detail:true}));
 }
 function restoreHome(){
  if(!dialog.hasAttribute('data-launcher-home'))return;
  delete dialog.dataset.launcherHome;
  dialog.append(panel);
  form.querySelector('.beam-command-bar').append(close);
  heroAnchor.after(hero);
  hero.append(workMark);
  document.dispatchEvent(new window.CustomEvent('beam-launcher-home',{detail:false}));
 }
 function leaveForHomeControl(){
  if(!dialog.hasAttribute('data-launcher-home'))return;
  leaving=true;dialog.close();restoreHome();
 }
 document.addEventListener('beam-launcher-recent-open',event=>{
  if(!dialog.hasAttribute('data-launcher-home'))return;
  const source=scanOrigin()??trigger,revision=presentation;
  leaveForHomeControl();
  event.detail.restoreFocus=()=>{
   if(presentation===revision&&!dialog.open&&source?.getClientRects().length)source.focus({preventScroll:true});
  };
 });
 workFolders.addEventListener('click',event=>{
  if(!dialog.hasAttribute('data-launcher-home'))return;
  event.stopImmediatePropagation();
  if(!canLeave()){announce(blocked());return;}
  const source=scanOrigin()??trigger;
  leaveForHomeControl();openWorkspace(source);
 },true);
 const returnsFilters=$('beamCommandReturnFilters'),clue=$('beamCommandClue'),received=$('beamCommandReceived');
 const cartonHost=$('beamCommandCartons');
 let selected=null,trigger=null,returnMode='b2b',epoch=0,leaving=false,cartonResults=false;
 let inventoryLocation='',presentation=0,completionWaybill=null,backgroundPress=null,selectionKey;
 const reel=commandReturnReel(matches,{l,choose:item=>submit(item.id),paint:root=>paintReturns(root,returnMode)});
 const picker=createOutboundReceipts(cartonHost,{l,inline:true,
  onChoose:(group,box)=>{
   const kind=selected?.kind;
   if(!dialog.open||!kind)return;
   if(!canLeave()){announce(blocked());return;}
   openResult({open:()=>openCarton(kind,{group,box})});
  },
  isComplete:(group,box)=>!!cartons(selected.kind,'','',{group,box})});
 function channels(){
  for(const child of returnsFilters.querySelectorAll('[data-launch-channel]'))child.setAttribute('aria-pressed',String(child.dataset.launchChannel===returnMode));
  clue.placeholder=l('SKU / 반송장번호','SKU / return tracking');
 }
 returnsFilters.addEventListener('click',e=>{
  const button=e.target.closest('[data-launch-channel]');if(!button)return;
  returnMode=button.dataset.launchChannel;channels();update();if(input.value.trim())void submit(null,true);
 });
 received.onchange=clue.oninput=()=>{if(input.value.trim())void submit(null,true);};

 function pair(item){
  const word=document.createElement('strong'),ko=document.createElement('small');
  word.lang='en';word.textContent=item.word;ko.lang='ko';ko.textContent=item.ko;
  return [word,ko];
 }
 function announce(value,invalid=null){
  if(feedback.textContent!==value||value)feedback.textContent=value;
  for(const field of [input,box]){
   if(field===invalid)field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');
  }
 }
 function clearMatches(){
  if(!matches.hidden)reel.show([]);
  if(cartonResults||!cartonHost.hidden)picker.update(null);cartonResults=false;
 }
 function dropdown(open){
  menu.hidden=!open;choose.setAttribute('aria-expanded',String(open));
  if(open){epoch++;clearMatches();announce('');}
 }
 function update(){
  const key=selected?.kind??l('작업 선택','Choose work');
  if(selectionKey!==key){
   selectionKey=key;if(selected)selection.replaceChildren(...pair(selected));else selection.textContent=key;
   for(const option of menu.querySelectorAll('[data-command-mode]')){if(option.dataset.commandMode===selected?.kind)option.setAttribute('aria-current','true');else option.removeAttribute('aria-current');}
  }
  const inventory=selected?.kind==='inventory';
  const returns=selected?.kind==='returns';
  resume.hidden=inline()||!navigation.isInspection();
  browse.hidden=!homeLayout()||!selected;
  tools.hidden=!homeLayout()||resume.hidden;
  returnsFilters.hidden=!returns;
  const prompt=selected?.kind==='outbound'?l('박스 라벨','Carton label'):inventory
   ?l('로케이션 / 라벨','Location / carton'):selected?.kind==='returns'
    ?returnMode==='b2c'?l('고객명 · 전화 · 송장 · 원주문','Name · phone · tracking · order'):l('매장명 · 원주문 · ASN','Store · original order · ASN'):l('스캔하거나 입력','Scan or type');
  label.textContent=selected?.kind==='returns'?
   l('매장명, 고객명, 원주문번호, 외부식별자, 반송장 번호','Store, customer, original order, external ID, or return waybill'):prompt;
  input.placeholder=!completion.hidden&&(returns||completionWaybill&&selected?.kind==='inbound')?l('다음 반송장 스캔 또는 검색','Scan or search the next return waybill'):prompt;input.enterKeyHint=inventory?'next':selected?.kind==='returns'?'search':'go';
  box.placeholder=l('박스라벨 (선택)','Carton (optional)');
  boxField.hidden=!inventory||!inventoryLocation;box.disabled=boxField.hidden;
  input.disabled=!selected;go.disabled=!selected||!input.value.trim();

 }
 for(const item of modes){
  const button=document.createElement('button');button.type='button';button.dataset.commandMode=item.kind;
  button.append(...pair(item));button.disabled=item.kind==='inbound';
  if(button.disabled){
   const note=document.createElement('span');
   note.dataset.ko='준비 중';note.dataset.en='Not yet available';note.textContent=l(note.dataset.ko,note.dataset.en);
   button.append(note);
  }
  button.onclick=()=>{
   epoch++;inventoryLocation='';selected=item;input.value='';box.value='';clue.value='';clearMatches();dropdown(false);announce('');update();input.focus({preventScroll:true});
  };
  menu.append(button);
 }
 const workspace=document.createElement('button');workspace.type='button';workspace.id='beamCommandWorkspace';
 workspace.setAttribute('aria-haspopup','dialog');workspace.setAttribute('aria-controls','workFolderDialog');
 workspace.append(...pair({word:'Workspace',ko:'작업폴더'}));
 workspace.onclick=()=>{
  if(!canLeave()){dropdown(false);announce(blocked());return;}
  const source=inline()?choose:scanOrigin()??trigger;
  leavePanel();openWorkspace(source);
 };
 menu.append(workspace);
 const create=$('beamCommandNewTask');

 create.onclick=()=>{
  if(!canLeave()){dropdown(false);announce(blocked());return;}
  const source=inline()?create:scanOrigin()??trigger;
  leavePanel();openNewTask(source);
 };

 const home=document.createElement('button');home.type='button';home.id='beamCommandHome';
 home.dataset.ko='홈으로';home.dataset.en='Go to Home';home.textContent=l(home.dataset.ko,home.dataset.en);
 home.onclick=()=>{if(!canLeave()){dropdown(false);announce(blocked());return;}leavePanel();showHome();};
 browse.onclick=()=>{
  if(!selected)return;
  if(!canLeave()){announce(blocked());return;}
  const kind=selected.kind;leavePanel();openSearch(kind);
 };
 function leavePanel(){
  leaving=true;
  if(inline()){epoch++;dropdown(false);clearMatches();announce('');}
  else {dialog.close();restoreHome();}
 }
 function placeHome(isHome){
  if(isHome===inline()&&(!isHome||dialog.open))return;
  if(dialog.open)dialog.close();
  restoreHome();
  epoch++;leaving=false;trigger=null;inventoryLocation='';
  if(isHome){
   dialog.dataset.home='';delete dialog.dataset.dock;dialog.setAttribute('role','region');
   homeAnchor.append(dialog);
   selected=modes.find(item=>item.kind===defaultMode()&&item.kind!=='inbound')??modes.find(item=>item.kind==='returns');
   const context=active(null);
   returnMode=context.returnMode;received.checked=context.includeReceived;channels();
   input.value='';box.value='';clue.value='';clearMatches();dropdown(false);announce('');update();
   dialog.show();
  }else{
   delete dialog.dataset.home;dialog.removeAttribute('role');dockAnchor.after(dialog);
  }
 }
 navigation.watchView(view=>{presentation++;placeHome(view==='home');});
 menu.append(home);
 function scanOrigin(){
  return trigger?.closest('[data-launch-dock]')?.querySelector('input:not(:disabled)')??
   (navigation.isInspection()&&!$('barcode').disabled?$('barcode'):null);
 }
 function fit(){
  if(inline()||!dialog.open||!viewport||Math.abs(viewport.scale-1)>.02)return;
  const height=viewport.height+'px',top=viewport.offsetTop+'px';
  if(dialog.style.getPropertyValue('--command-height')!==height)dialog.style.setProperty('--command-height',height);
  if(dialog.style.getPropertyValue('--command-top')!==top)dialog.style.setProperty('--command-top',top);
 }
 for(const type of ['resize','scroll'])viewport?.addEventListener(type,fit);
 function openFrom(source,finished=null){
  if(!source||document.querySelector('dialog:modal'))return false;
  if(inline()){choose.focus({preventScroll:true});return true;}
  if(dialog.open)return false;
  // A native close event may still be queued when the dock opens again.
  restoreHome();
  epoch++;presentation++;leaving=false;inventoryLocation='';trigger=source;backgroundPress=null;
  const dock=trigger.closest('[data-launch-dock]'),context=active(dock);
  const mark=dock&&trigger.querySelector('svg')?.getBoundingClientRect();
  selected=modes.find(item=>item.kind===(finished?.kind??context.kind))??null;
  showFinished(finished);
  putHomeInLauncher();
  if(dock)dialog.dataset.dock='';else delete dialog.dataset.dock;
  returnMode=context.returnMode;clue.value='';received.checked=context.includeReceived;channels();
  input.value=selected?.kind==='returns'&&!finished?context.store??'':'';
  box.value='';clearMatches();dropdown(false);announce('');update();
  dialog.showModal();fit();
  if(mark&&window.matchMedia('(hover:hover) and (min-width:761px) and (prefers-reduced-motion:no-preference)').matches){
   const bar=form.querySelector('.beam-command-bar'),target=bar.getBoundingClientRect();
   const x=Math.max(22,Math.min(target.width-22,mark.left+mark.width/2-target.left));
   const dx=mark.left+mark.width/2-(target.left+x),dy=mark.top+mark.height/2-(target.top+target.height/2);
   bar.getAnimations().forEach(animation=>animation.cancel());
   bar.animate([
    {clipPath:'inset(0 '+(target.width-x-22)+'px 0 '+(x-22)+'px round 999px)',transform:'translate('+dx+'px,'+dy+'px) scaleY(.82)'},
    {clipPath:'inset(0 round 999px)',transform:'none'}
   ],{duration:330,easing:'cubic-bezier(.22,.81,.25,1)'});
  }
  if(selected)input.focus({preventScroll:true});else choose.focus({preventScroll:true});
  if(input.value){input.select();void submit(null,true);}
  return true;
 }
 const open=event=>openFrom(event.currentTarget);
 for(const id of ['beamHomeBack','beamHomeCommand'])$(id).onclick=open;
 for(const node of document.querySelectorAll('[data-launch-dock] button[data-launch-anchor]'))node.onclick=open;
 choose.onclick=()=>dropdown(menu.hidden);
 close.onclick=resume.onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{
  if(dialog.open)return; // A newer launch may precede the native close event.
  backgroundPress=null;restoreHome();
  showFinished(null);
  epoch++;clearMatches();
  dialog.style.removeProperty('--command-height');dialog.style.removeProperty('--command-top');
  if(!leaving){
   const source=scanOrigin()??trigger;
   if(source?.getClientRects().length)source.focus({preventScroll:true});
  }
 });
 // The contextual launcher fills the viewport, including the Home layout.
 // Only empty layout hits count as a dismissal, never a receipt/gesture area,
 // a control, or a click that began on one. Closing does not change work.
 const recent=$('beamHomeRecent'),backgrounds=new Set([hero,homeAnchor,panel,form,tools,recent,$('beamHomeRecentList'),recent.querySelector('.beam-home-recent-heading')]);
 const backgroundTarget=target=>target===dialog||
  ((trigger?.closest('[data-launch-dock]')||navigation.isInspection())&&backgrounds.has(target));
 dialog.addEventListener('pointerdown',e=>{
  backgroundPress=!inline()&&e.isPrimary&&e.button===0&&backgroundTarget(e.target)?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
 });
 dialog.addEventListener('pointermove',e=>{
  if(backgroundPress?.id===e.pointerId&&Math.hypot(e.clientX-backgroundPress.x,e.clientY-backgroundPress.y)>12)backgroundPress=null;
 });
 dialog.addEventListener('pointercancel',()=>{backgroundPress=null;});
 dialog.addEventListener('click',e=>{
  const pressed=backgroundPress;backgroundPress=null;
  if(!inline()&&pressed&&e.detail&&backgroundTarget(e.target)&&Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)<=12){
   const source=scanOrigin()??trigger;
   dialog.close();
   if(source?.getClientRects().length)source.focus({preventScroll:true});
  }
 });
 // Selecting a receipt transfers navigation focus, not text input ownership.
 // Enter/arrows still activate or browse; printable keys start a fresh query.
 dialog.addEventListener('keydown',e=>{
  const target=e.target;
  if(e.defaultPrevented||input.disabled||!target.matches?.('.launcher-return-card,.outbound-reel-card,.outbound-carton')||
    (!matches.contains(target)&&!cartonHost.contains(target))||
    ((e.ctrlKey||e.altKey||e.metaKey)&&!e.getModifierState('AltGraph')))return;
  if(e.key==='Process'||e.key==='Dead'||(e.keyCode===229&&!['Enter','Escape'].includes(e.key))){
   // Let the platform start its own IME/dead-key composition in the input.
   input.focus({preventScroll:true});input.select();return;
  }
  if(e.isComposing||e.keyCode===229||Array.from(e.key).length!==1)return;
  e.preventDefault();e.stopPropagation();
  input.focus({preventScroll:true});input.setRangeText(e.key,0,input.value.length,'end');
  input.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'insertText',data:e.key}));
 },true);
 document.addEventListener('pointerdown',e=>{
  if(inline()&&!menu.hidden&&!dialog.contains(e.target))dropdown(false);
 });
 function dismissLayer(){
  if(!menu.hidden){dropdown(false);choose.focus({preventScroll:true});return true;}
  if((cartonResults&&picker.back())||reel.back())return true;
  return false;
 }
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented)return;
  if(e.repeat||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey){
   if(!inline())e.preventDefault();
   return;
  }
  const nestedDismissed=dismissLayer();
  if(nestedDismissed||!inline()){
   e.preventDefault();e.stopPropagation();
   // dismissLayer may have just unfurled the parent folder. Only a later Escape should close the launcher.
   if(!nestedDismissed)dialog.close();
  }
 });
 dialog.addEventListener('cancel',e=>{if(dismissLayer())e.preventDefault();});
 form.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&(e.repeat||e.isComposing||e.keyCode===229)){e.preventDefault();return;}
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const buttons=[...menu.querySelectorAll('button:not(:disabled)')].filter(button=>!inline()||button!==home),at=buttons.indexOf(e.target);
  if(at<0&&e.target!==choose)return;
  e.preventDefault();dropdown(true);
  buttons[(at<0?e.key==='ArrowDown'?0:buttons.length-1:(at+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length)].focus();
 });
 input.addEventListener('input',()=>{epoch++;inventoryLocation='';box.value='';clearMatches();announce('');update();});
 box.addEventListener('input',()=>{epoch++;clearMatches();announce('');});
 function openResult(result){
  // Close synchronously so the destination may focus its own scanner.
  const source=inline()?input:scanOrigin()??trigger;leavePanel();
  const revision=presentation;
  const restore=()=>{
   if(revision===presentation&&!dialog.matches(':modal')&&source?.getClientRects().length)source.focus({preventScroll:true});
  };
  void Promise.resolve().then(result.open).then(opened=>{if(opened===false)restore();}).catch(restore);
 }
 async function submit(chosenId=null,previewOnly=false,advance=false){
  if(!dialog.open||!selected||!input.value.trim()||!menu.hidden)return;
  const kind=selected.kind,mayLeave=canLeave();
  // A partial Returns scan prevents switching work, not browsing its receipts.
  const preview=previewOnly||(!mayLeave&&kind==='returns'&&!chosenId);
  if(!preview&&!mayLeave){announce(blocked());return;}
  const generation=++epoch,value=input.value.trim(),label=kind==='inventory'?box.value.trim():'';
  const options={mode:returnMode,clue:clue.value,includeReceived:received.checked,previewOnly:preview};
  const result=await resolve(kind,value,label,chosenId,options);
  if(!dialog.open||generation!==epoch)return;
  if(!result.choices)clearMatches();
  if(result.open){if(canLeave())openResult(result);else announce(blocked());return;}
  if(result.choices){
   if(cartonResults||!cartonHost.hidden)picker.update(null);cartonResults=false;reel.show(result.choices);announce(l(`검색 결과 ${result.choices.length}건`,`${result.choices.length} matches`));
   if(advance)reel.focus();
   return;
  }
  if(result.receipts){
   const {index,result:found}=result.receipts;
   cartonResults=true;
   picker.update(index,JSON.stringify([value,label]),found,{mode:kind,das:found.exactBatch===true});
   if(kind==='outbound'&&found.openOrder)picker.openCartons(found.exact,{expand:true});
   else if(advance)picker.focus();
   announce(result.message??'');return;
  }
  const field=result.field==='box'?box:input;
  announce(result.message??'',result.message?field:null);
  if((!previewOnly||advance)&&result.message){field.focus({preventScroll:true});field.select();}
 }
 input.addEventListener('keydown',event=>{
  if(['ArrowDown','ArrowUp'].includes(event.key)&&!event.isComposing&&event.keyCode!==229&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.shiftKey&&(!matches.hidden||cartonResults)){
   event.preventDefault();if(cartonResults)picker.focus();else reel.focus();return;
  }
 });
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const value=input.value.trim();
  if(selected?.kind==='inbound'&&completionWaybill&&value&&menu.hidden&&canLeave()){
   const openIntake=completionWaybill;
   leavePanel();openIntake(value);return;
  }
  if(selected?.kind==='inventory'&&value&&menu.hidden&&canLeave()){
   if(inventoryLocation===value&&document.activeElement!==input){
    void submit(null,true,true);return;
   }
   const location=cartons('inventory',value,'')?.location;
   if(location){
    inventoryLocation=location;input.value=location;clearMatches();announce('');update();
    box.focus({preventScroll:true});return;
   }
  }
  void submit(null,false,true);
 });

 function showFinished(finished){
  completion.hidden=!finished;
  completionWaybill=finished?.scanNextWaybill??null;
  completion.toggleAttribute('data-matched',finished?.matched===true);
  receipt.textContent=finished?.scope??'';
  const stamp=$('beamCommandFinishedIdentifier'),lines=$('beamCommandFinishedLines');
  stamp.textContent=finished?.identifier??'';
  lines.replaceChildren();
  for(const [name,count] of (finished?.rows??[]).slice(0,4)){
   const line=document.createElement('li'),item=document.createElement('span'),qty=document.createElement('b');
   item.textContent=name;qty.textContent=count;line.append(item,qty);lines.append(line);
  }
  const code=$('beamCommandFinishedBarcode');
  code.replaceChildren();code.hidden=true;
  if(finished?.barcode&&/^[\x20-\x7e]{1,80}$/.test(finished.barcode)){
   const {runs,modules}=encodeReceiptCode128(finished.barcode);
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.setAttribute('viewBox','0 0 '+modules+' 24');
   let offset=10;
   runs.forEach((width,index)=>{
    if(index%2===0){
     const bar=document.createElementNS(svg.namespaceURI,'rect');
     bar.setAttribute('x',String(offset));bar.setAttribute('width',String(width));bar.setAttribute('height','24');svg.append(bar);
    }
    offset+=width;
   });
   code.append(svg);code.hidden=false;
  }
  result.textContent=finished?[finished.label,finished.quantity].filter(Boolean).join(' · '):'';
  pdf.hidden=!finished?.print;
  pdf.onclick=finished?.print?()=>{if(dialog.open)finished.print();}:null;
  const next=$('beamCommandFinishedNext');
  next.hidden=!finished?.next;
  next.onclick=finished?.next?()=>{leavePanel();finished.next();}:null;
 }
 function selectHomeMode(kind){
  if(!inline()||!dialog.open)return false;
  const mode=modes.find(item=>item.kind===kind&&kind!=='inbound');
  if(!mode)return false;
  epoch++;selected=mode;inventoryLocation='';input.value='';box.value='';clue.value='';clearMatches();dropdown(false);announce('');update();input.focus({preventScroll:true});return true;
 }
 function refreshLanguage(){
  channels();update();
  if(dialog.open&&input.value.trim()&&selected&&completion.hidden)void submit(null,true);
  else if(!input.value.trim())announce('');
 }
 return {refreshLanguage,selectHomeMode,openFrom,openCompleted:(source,finished)=>openFrom(source,finished)};
}
