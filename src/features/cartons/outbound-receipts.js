import { bindFolderSwipes, bindReceiptPaging } from '../../components/folder-reel/touch.js';
import { folderShellMarkup, placeFolderOnRibbon } from '../../components/folder-reel/view.js';
import { animateCartonTear, createOutboundCartons } from './outbound-cartons.js';
import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { dasFolders, outboundFolders, wrapOutboundIndex } from '../../domain/carton-verification.js';
import { encodeReceiptCode128 } from '../../domain/code128.js';
import { productBarcodeSvg } from '../../components/print/barcode.js';

// Build slips for the scopes returned by search. Leave carton totals lazy.
function locationFolders(groups, cartons) {
  return [...groups].map(group => {
    const cartonCount = group.boxes.size - Number(group.boxes.has(''));
    const matches = cartons?.get(group);
    const filtered = matches?.length > 1 && matches.every(Boolean);
    const scopes = matches?.length === 1 && matches[0] !== null ? matches : [null];
    let cartonLabels, slips;
    function labels() { return cartonLabels ??= [...group.boxes.keys()].filter(Boolean); }
    return {
      cartonLabels: labels,
      key: JSON.stringify(['location', group.id]), label: group.id, cartonCount, cartonScope: !!scopes[0],
      filtered, tearOff: filtered || (scopes[0] === null && cartonCount > 1),
      stubKeys: () => matches?.[0] ? matches : labels(),
      orders: {
        length: scopes.length,
        at(index) {
          if (index < 0 || index >= this.length) return;
          slips ??= new Map();
          if (slips.has(index)) return slips.get(index);
          const scope = scopes[index];
          const totals = filtered ? new Map() : scope === null ? group.totals : group.boxes.get(scope);
          let qty = scope === null && !filtered ? group.qty : 0;
          if (filtered) {
            // A display-only aggregate: never replace either exact carton or the whole-location ledger.
            for (const label of matches) for (const [key,row] of group.boxes.get(label)) {
              const previous=totals.get(key);
              if(previous)previous.expected+=row.expected;
              else totals.set(key,{...row});
              qty+=row.expected;
            }
          } else if (scope !== null) for (const row of totals.values()) qty += row.expected;
          const slip = { id: group.id, scope, totals, qty, group, matchedCartons:filtered?matches.length:0 };
          slips.set(index, slip);
          return slip;
        },
      },
    };
  });
}

export function createOutboundReceipts(host,{l,onChoose,onDispatch,isComplete,inline=false}){
 const make=(tag,cls='',text='')=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x;};
 const button=(text,action,cls='')=>{const b=make('button',cls,text);b.type='button';b.onclick=action;return b;};
 const stage=make('div','outbound-reel'),controls=make('div','outbound-reel-tools'),dialog=make('dialog','outbound-ticket-dialog');
 const title=make('h2','',l('출고 주문 영수증','Outbound order receipt')),party=make('p','outbound-dialog-party'),heading=make('div');title.id=inline?'beamLauncherCartonReceiptTitle':'outboundReceiptTitle';
 heading.append(party,title);
 const scroll=make('div','outbound-ticket-scroll'),footer=make('div','outbound-reel-tools');scroll.tabIndex=0;
 dialog.setAttribute('aria-labelledby',title.id);
 const cartonShortcuts=make('div','inventory-carton-shortcuts');
 cartonShortcuts.setAttribute('role','group');
 cartonShortcuts.hidden=true;
 const close=button('×',()=>closeReceipt());close.setAttribute('aria-label',l('닫기','Close'));
 const head=make('div','outbound-dialog-heading');head.append(heading,close);dialog.append(head,scroll,footer);
 host.classList.add('outbound-receipt-picker');host.append(stage,controls);
 if(!inline)host.append(dialog);
 let dialogLauncher=null,skipDialogFocus=false,dialogCartons=null,stageCartons=null,inventoryPull=null,shortcutFolder=null;
 function glyph(name){return '<svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#beam-glyph-'+name+'"/></svg>';}

 let inventory=false,folders=[],folderIndex=0,phase='folder',directInventory=false,resultKey=null,gesture=null,suppressClick=0,wheelAt=-Infinity,wheelDistance=0,wheelCard=-1;
 const folderNodes=new Map();
 const positions=new Map(),allFolders=new WeakMap(),receiptItems=new WeakMap();
 const at=(f)=>positions.get(f.key)||0;
 const current=()=>folders[folderIndex];
 const goFocus=()=>stage.querySelector('[data-center=true]')?.focus({preventScroll:true});
 const labelFor=f=>f.label||f.orders.at(0).external||f.orders.at(0).id;
 const inventoryScopeName=o=>o.matchedCartons?l('일치하는 박스 '+o.matchedCartons+'개',o.matchedCartons+' matching cartons'):o.scope??l('Location 전체','Whole location');
 const receiptName=o=>inventory?[o.id,inventoryScopeName(o)].join(' · '):o.external||o.id;
 function locationStubs(f,receipt,onPick){
  const view=createOutboundCartons({l,isComplete,location:true,onChoose:(group,key)=>{
   if(current()===f&&!host.closest('[hidden],[inert]'))onPick(group,key);
  }});
  view.root.classList.add('inventory-tear-receipt');
  view.update(f.orders.at(0).group,receipt,f.stubKeys());
  return view;
 }
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 const motions=new WeakMap();
 function move(el,keyframes){
  if(!el?.animate||reduced())return;
  motions.get(el)?.cancel();motions.set(el,el.animate(keyframes,{duration:450,easing:'cubic-bezier(.28,.08,.22,1)'}));
 }
 function ticket(o,limit,{barcode=false,summary=false,sharedHeading=false}={}){
  const card=make('span','beam-paper-ticket outbound-paper'),top=make('span','beam-paper-top'),ref=make('span','beam-paper-ref');
  const ext=make('b','',inventory?o.id:o.external||o.id);ext.title=ext.textContent;
  if(!inventory)ref.append(make('span','',l('출고 주문','OUTBOUND ORDER')));
  ref.append(ext);
  const total=make('span','beam-paper-party');
  const scope=inventory?inventoryScopeName(o):'';
  total.append(make('b','',inventory?scope:sharedHeading?l('출고 주문','Outbound order'):[...o.stores].join(' / ')||o.id),make('b','',o.qty.toLocaleString()+' EA'));
  const meta=inventory?(o.matchedCartons||o.scope?l('박스 단위','Carton scope'):l('Location 단위','Location scope')):
   [o.das?'DAS · '+o.das:'',o.external&&o.external!==o.id?o.id:'',l(`박스 ${o.boxes.size}개`,`${o.boxes.size} cartons`),[...o.countries].join(' / ')].filter(Boolean).join(' · ');
  if(!sharedHeading)top.append(ref);
  top.append(total,make('span','outbound-paper-meta',meta));
  if(barcode&&!inventory){try{
   const plate=make('span','outbound-code128');plate.innerHTML=productBarcodeSvg(encodeReceiptCode128(o.id));plate.setAttribute('role','img');plate.setAttribute('aria-label','Code 128 · '+o.id);top.append(plate);
  }catch{/* Identifiers outside Code 128 still display as text. */}}
  const body=make('span','beam-paper-body');
  const line=(name,value,cls='')=>{const row=make('span','outbound-paper-line '+cls);row.append(make('span','',name),make('b','',String(value)));return row;};
  body.append(line(l('상품','Items'),l('수량','Qty'),'outbound-paper-columns'));
  let items=receiptItems.get(o);if(!items){items=[...o.totals.values()];receiptItems.set(o,items);}
  let end=Math.min(limit,items.length),i=0;
  function append(to){const frag=document.createDocumentFragment();for(;i<to;i++){const r=items[i],el=line('',r.expected);el.firstElementChild.innerHTML=productIdentityMarkup(r.name,r.conflict?null:r.brand,{fallback:r.sku||r.barcode||'—'});frag.append(el);}body.append(frag);}
  append(end);
  if(end<items.length&&(!barcode||summary))body.append(make('span','outbound-paper-meta',l(`+ ${items.length-end}종`,`+ ${items.length-end} items`)));
  card.append(top,make('span','beam-paper-tear'),body);
  if(inventory){
   card.classList.add('inventory-paper');
   const edge=make('span','inventory-paper-edge');
   edge.setAttribute('aria-hidden','true');
   card.append(edge);
  }
  return {card,more:()=>{end=Math.min(end+100,items.length);append(end);return end<items.length;},remaining:items.length-end};
 }
 function folderSummary(f){return inventory?(f.cartonScope?l('박스 단위','Carton scope'):l(`박스 ${f.cartonCount}개`,`${f.cartonCount} cartons`)):l(`주문 ${f.orders.length}건`,`${f.orders.length} orders`);}
 function fillFolder(card,f,selected){
  const position=at(f),count=f.orders.length;
  if(!card.firstElementChild){
   card.innerHTML=folderShellMarkup(position,count);
   const caption=make('span','beam-file-caption');
   caption.append(make('strong','',labelFor(f)),make('span','',folderSummary(f)));
   card.append(caption);
  }
  const paper=card.querySelector('.beam-file-paper');
  const key=position+':'+selected+':'+l('ko','en');
  if(card.dataset.paperKey===key)return;
  card.dataset.paperKey=key;
  paper.replaceChildren(ticket(f.orders.at(position),selected?7:3).card);
  card.querySelector('.beam-file-position').textContent=(position+1)+' / '+count;
  card.querySelector('.beam-file-caption>span').textContent=folderSummary(f);
 }
 function stepFolder(step,focus){
  if(folders.length<2)return false;
  folderIndex=wrapOutboundIndex(folderIndex,step,folders.length);render(step,'folder');if(focus)goFocus();return true;
 }
 function stepOrder(step,focus){
  const f=current();if(!f||f.orders.length<2)return false;
  positions.set(f.key,wrapOutboundIndex(at(f),step,f.orders.length));
  render(step,phase==='folder'?'peek':'order');if(focus&&!dialog.open)goFocus();
  if(dialog.open)renderDialog(step);
  return true;
 }
 function activate(){
  const f=current();if(!f)return false;
  if(!inventory){openReceipt(stage.querySelector('[data-center=true]'));return true;}
  if(phase==='folder'&&!directInventory){phase='order';render(1,'open');goFocus();return true;}
  const card=stage.querySelector('[data-center=true]');
  if(f.filtered){openReceipt(card,true);return true;}
  const o=f.orders.at(at(f)),paper=card?.querySelector('.inventory-paper');
  if(inventoryPull?.paper===paper)return true;
  const animation=animateCartonTear(paper);
  if(!animation){onChoose(o.group,o.scope);return true;}
  inventoryPull={paper,animation};
  animation.onfinish=()=>{
   if(inventoryPull?.animation!==animation)return;
   inventoryPull=null;animation.cancel();
   if(paper.isConnected&&!host.closest('[hidden],[inert]')&&current()?.orders.at(at(current()))===o)onChoose(o.group,o.scope);
  };
  return true;
 }
 function openCartons(order,{focus=true,expand=false}={}){
  const fi=folders.findIndex(f=>f.orders.includes(order));
  if(fi<0)return false;
  folderIndex=fi;positions.set(current().key,current().orders.indexOf(order));
  render();
  if(expand)openReceipt(stage.querySelector('[data-center=true]'),true);
  else if(focus)goFocus();
  return true;
 }
 function back(){
  if(dialog.open&&(inline||!inventory)){closeReceipt();return true;}
  if(phase!=='order'||directInventory)return false;
  phase='folder';render(-1,'open');goFocus();return true;
 }
 function visibleSlots(count,index){
  if(count<=1)return [0];if(count===2)return index===0?[0,1]:[-1,0];return [-1,0,1];
 }
 function navButton(text,label,action){const b=button(text,action,'outbound-nav-arrow');b.setAttribute('aria-label',label);return b;}
 function status(text){const x=make('span','outbound-reel-position',text);x.setAttribute('role','status');return x;}
 function openReceipt(launcher,focusCarton=false){
  if(dialog.open)return;
  dialogLauncher=launcher;skipDialogFocus=false;
  dialog.classList.toggle('beam-long-receipt-dialog',!inventory);
  for(const [node,role] of [[head,'head'],[title,'title'],[party,'party'],[close,'close'],[scroll,'scroll']])node.classList.toggle('beam-long-receipt-'+role,!inventory);
  close.innerHTML=glyph('close');close.setAttribute('aria-label',l('닫기','Close'));
  renderDialog();
  if(inline){dialog.classList.add('launcher-inline-paper');if(!dialog.isConnected)host.append(dialog);dialog.show();stage.hidden=controls.hidden=true;}
  else dialog.showModal();
  close.focus();
  if(focusCarton)dialogCartons?.focus({first:true,scroll:true});
 }
 function closeReceipt(restoreFocus=true){
  skipDialogFocus=!restoreFocus;
  if(dialog.open)dialog.close();
  if(inline&&dialog.isConnected)settleReceiptClose();
 }
 function showCartonShortcuts() {
  const f=current();
  if(!inventory||phase!=='folder'||!f?.cartonCount)return false;
  if(shortcutFolder===f)return true;
  const labels=f.cartonLabels();
  const group=f.orders.at(0).group;
  let offset=0;
  const more=button(l('더 보기','Show more'),()=>{
   const first=appendPage();
   first?.focus({preventScroll:true});
   first?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  function appendPage(){
   const fragment=document.createDocumentFragment();
   const page=labels.slice(offset,offset+12);
   offset+=page.length;
   for(const label of page){
    const open=button(label,()=>{if(current()===f&&phase==='folder')onChoose(group,label);});
    open.setAttribute('aria-label',label+' · '+l('박스 검수','Verify carton'));
    fragment.append(open);
   }
   const first=fragment.firstElementChild;
   cartonShortcuts.insertBefore(fragment,more);
   more.hidden=offset>=labels.length;
   return first;
  }
  shortcutFolder=f;
  cartonShortcuts.setAttribute('aria-label',l('이 로케이션의 박스','Cartons in this location'));
  cartonShortcuts.replaceChildren(more);
  appendPage();
  return true;
 }
 function render(step=0,axis=''){
  if(inventoryPull){const {animation}=inventoryPull;inventoryPull=null;animation.cancel();}
  stageCartons=null;stage.hidden=controls.hidden=inline&&dialog.open;
  const f=current(),lastFocus=[...controls.querySelectorAll('button')].indexOf(document.activeElement);
  if(!f||phase!=='folder'||stage.dataset.folders!=='true'){stage.replaceChildren();folderNodes.clear();}
  stage.dataset.folders=String(phase==='folder');controls.replaceChildren();host.dataset.phase=phase;host.dataset.workflow=inventory?'inventory':'outbound';host.hidden=!f;
  cartonShortcuts.hidden=!(inventory&&phase==='folder'&&f?.cartonCount);
  delete cartonShortcuts.dataset.tapped;
  delete cartonShortcuts.dataset.hover;
  if(cartonShortcuts.hidden||shortcutFolder!==f||resultKey?.lang!==cartonShortcuts.dataset.lang){
   shortcutFolder=null;
   cartonShortcuts.replaceChildren();
   cartonShortcuts.dataset.lang=resultKey?.lang??'';
  }
  if(!f)return;
  const inFolder=phase==='folder',n=inFolder?folders.length:f.orders.length,index=inFolder?folderIndex:at(f);
  stage.dataset.folderSwipe=String(inFolder?(n>1||f.orders.length>1):(inventory&&n>1));
  const nextFolders=new Set(),arrivals=[];
  for(const slot of visibleSlots(n,index)){
   const i=wrapOutboundIndex(index,slot,n),entry=inFolder?folders[i]:f.orders.at(i);
   const existing=inFolder?folderNodes.get(entry):null;
   const b=existing||button('',null,'outbound-reel-card');
   b.onclick=event=>{
    if(performance.now()<suppressClick)return;
    if(!slot){
     if((event.pointerType==='touch'||event.pointerType==='pen')&&showCartonShortcuts()){
      if(cartonShortcuts.dataset.tapped==='true')delete cartonShortcuts.dataset.tapped;
      else cartonShortcuts.dataset.tapped='true';
      return;
     }
     activate();return;
    }
    if(inFolder)stepFolder(slot,true);else stepOrder(slot,true);
   };
   b.dataset.slot=String(slot);b.dataset.center=String(!slot);
   if(inFolder){
    b.dataset.folder='true';b.dataset.peek=String(!slot);b.dataset.folderIndex=String(i);
    if(!inventory&&!slot)b.setAttribute('aria-haspopup','dialog');else b.removeAttribute('aria-haspopup');
    fillFolder(b,entry,!slot);nextFolders.add(entry);folderNodes.set(entry,b);
    if(!existing&&step&&axis==='folder'&&!reduced()){
     placeFolderOnRibbon(b,slot+step);arrivals.push([b,slot]);
    }else placeFolderOnRibbon(b,slot);
   }
   else b.append(ticket(entry,slot?3:8).card);
   const aria=inFolder?[labelFor(entry),folderSummary(entry),...(!slot?[receiptName(entry.orders.at(at(entry))),(at(entry)+1)+' / '+entry.orders.length]:[])].join(' · '):inventory?receiptName(entry):[entry.external||entry.id,entry.id,l(`박스 ${entry.boxes.size}개`,`${entry.boxes.size} cartons`)].join(' · ');
   b.setAttribute('aria-label',aria);b.setAttribute('aria-current',String(!slot));b.tabIndex=slot?-1:0;
   if(inventory&&!slot&&f.filtered)b.setAttribute('aria-haspopup','dialog');
   if(!existing){
    if(inventory&&!inFolder&&f.tearOff){stageCartons=locationStubs(f,b,onChoose);stage.append(stageCartons.root);}
    else stage.append(b);
   }
  }
  for(const [entry,node] of folderNodes)if(!nextFolders.has(entry)){node.remove();folderNodes.delete(entry);}
  if(!cartonShortcuts.hidden)stage.append(cartonShortcuts);
  if(arrivals.length){void stage.offsetWidth;for(const [node,slot] of arrivals)placeFolderOnRibbon(node,slot);}
  if(inFolder&&folders.length>1||!inFolder&&f.orders.length>1){
   const stepper=inFolder?stepFolder:stepOrder;
   controls.append(navButton('‹',inFolder?l('이전 파일','Previous folder'):l('이전 영수증','Previous receipt'),()=>stepper(-1)),status((index+1)+' / '+n),navButton('›',inFolder?l('다음 파일','Next folder'):l('다음 영수증','Next receipt'),()=>stepper(1)));
  }
  if(inventory)controls.append(button(l('영수증 펼쳐보기','Expand receipt'),e=>openReceipt(e.currentTarget,f.filtered)));
  if(!inFolder&&!directInventory)controls.append(button(l('파일 묶음으로','Back to folders'),back));
  if(inventory){
   const label=inFolder&&!directInventory?l('파일 열기','Open folder'):f.filtered?l('검수할 박스 선택','Choose a carton to verify'):f.orders.at(at(f)).scope?
    l('이 박스 검수','Verify this carton'):l('Location 전체 검수','Verify whole location');
   controls.append(button(label,activate,'outbound-activate'));
  }
  if(lastFocus>=0)controls.querySelectorAll('button')[lastFocus]?.focus({preventScroll:true});
  if(step){const active=stage.querySelector('[data-center=true]');
   if(axis==='peek')move(active?.querySelector('.beam-file-paper'),[{translate:'0 '+(step>0?32:-12)+'px',opacity:.45},{translate:'0 0',opacity:1}]);
   else if(inFolder&&axis==='folder'&&matchMedia('(max-width: 680px)').matches)
    move(active?.querySelector('.beam-file'),[{transform:`rotateY(${step*24}deg)`,opacity:.55},{transform:'none',opacity:1}]);
   else if(!inFolder)move(active,[{transform:`perspective(850px) translate3d(${axis==='open'?0:step*8}px,${axis==='open'?27:0}px,0) rotate${axis==='open'?'X':'Y'}(${step*14}deg)`,opacity:.46},{transform:'none',opacity:1}]);
  }
 }
 function renderDialog(step=0){
  const f=current();if(!f)return;
  const order=f.orders.at(at(f)),paper=ticket(order,inventory?100:3,{barcode:true,sharedHeading:!inventory});
  title.textContent=receiptName(order);party.textContent=labelFor(f);party.hidden=party.textContent===title.textContent;
  dialogCartons=null;
  const hasStubs=!inventory&&Array.from(order.boxes.keys()).some(Boolean);
  if(paper.remaining)paper.card.append(button(l('상품 더 보기','Show more items'),e=>{if(!paper.more()){e.currentTarget.remove();scroll.focus({preventScroll:true});}},'outbound-ticket-more'));
  if(inventory&&f.tearOff){
   dialogCartons=locationStubs(f,paper.card,(group,key)=>{if(dialog.open){closeReceipt(false);onChoose(group,key);}});
   scroll.replaceChildren(dialogCartons.root);
  }else if(hasStubs){
   const view=createOutboundCartons({l,isComplete,onDispatch,onChoose:(chosen,key)=>{
    if(!dialog.open||current()?.orders.at(at(current()))!==chosen)return;
    closeReceipt(false);onChoose(chosen,key);
   }});
   dialogCartons=view;view.update(order,paper.card);scroll.replaceChildren(view.root);
  }else scroll.replaceChildren(paper.card);
  scroll.scrollTop=0;
  // Keep the footer controls mounted so repeated navigation retains focus.
  if(!footer.children.length){
   footer.append(navButton('‹',l('이전 영수증','Previous receipt'),()=>stepOrder(-1)),status(''),navButton('›',l('다음 영수증','Next receipt'),()=>stepOrder(1)));
  }
  const position=(at(f)+1)+' / '+f.orders.length;
  footer.classList.toggle('beam-long-receipt-foot',!inventory);footer.classList.toggle('beam-long-receipt-nav',!inventory);
  footer.hidden=f.orders.length<2;footer.children[1].textContent=position;
  for(const i of [0,2])footer.children[i].classList.toggle('outbound-nav-arrow',inventory);
  if(!inventory){
   footer.children[0].innerHTML=glyph('arrow-left');footer.children[2].innerHTML=glyph('arrow-right');
   footer.children[1].classList.add('beam-long-receipt-position');
  }else{footer.children[0].textContent='‹';footer.children[2].textContent='›';footer.children[1].classList.remove('beam-long-receipt-position');}
  footer.children[1].setAttribute('aria-label',title.textContent+' · '+position);
  if(step)move(scroll.firstElementChild,[{translate:(step*24)+'px 0',opacity:.63},{translate:'0 0',opacity:1}]);
 }
 bindReceiptPaging(dialog,scroll,{window,canPage:()=>dialog.open&&(current()?.orders.length??0)>1,step:stepOrder});
 function settleReceiptClose(){
  if(dialog.open||(inline&&!dialog.isConnected))return;
  if(inline)dialog.remove();
  stage.hidden=controls.hidden=false;
  const skipped=skipDialogFocus;skipDialogFocus=false;
  if(!skipped){
   if(inventory&&dialogLauncher?.isConnected)dialogLauncher.focus({preventScroll:true});
   else goFocus();
  }
  dialogLauncher=null;dialogCartons=null;scroll.replaceChildren();
 }
 dialog.addEventListener('close',settleReceiptClose);
 if(inline)dialog.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!dialog.open)return;
  e.preventDefault();e.stopPropagation();closeReceipt();
 });
 host.addEventListener('keydown',e=>{
  if(e.key==='Tab'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&
     e.target.matches('.outbound-reel-card[data-center=true]')&&showCartonShortcuts()){
   e.preventDefault();cartonShortcuts.dataset.keyboard='true';
   cartonShortcuts.firstElementChild?.focus({preventScroll:true});
   delete cartonShortcuts.dataset.keyboard;
   return;
  }
  if(inventory&&e.key==='Enter'&&(e.repeat||e.isComposing||e.keyCode===229)){e.preventDefault();return;}
  if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||e.keyCode===229||dialog.open||e.target.closest('.outbound-cartons,.inventory-carton-shortcuts'))return;
  const horizontal={ArrowLeft:-1,ArrowRight:1},vertical={ArrowUp:-1,ArrowDown:1,PageUp:-1,PageDown:1};
  if(Object.hasOwn(horizontal,e.key)){e.preventDefault();(phase==='folder'?stepFolder:stepOrder)(horizontal[e.key],true);}
  else if(Object.hasOwn(vertical,e.key)){e.preventDefault();stepOrder(vertical[e.key],true);}
 });
 stage.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse'||!e.target.closest('.outbound-reel-card[data-center=true]'))return;
  if(showCartonShortcuts())cartonShortcuts.dataset.hover='true';
 });
 stage.addEventListener('pointerleave',()=>{delete cartonShortcuts.dataset.hover;});
 stage.addEventListener('focusin',e=>{
  if(e.target.matches('.outbound-reel-card[data-center=true]:focus-visible'))showCartonShortcuts();
 });
 stage.addEventListener('wheel',e=>{
  if(phase!=='folder'||e.ctrlKey||e.metaKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
  const card=e.target.closest?.('[data-folder=true]'),idx=Number(card?.dataset.folderIndex);
  if(!card||folders[idx]?.orders.length<2)return;
  e.preventDefault();
  const now=performance.now();if(wheelCard!==idx||now-wheelAt>280||Math.sign(wheelDistance)!==Math.sign(e.deltaY)){wheelCard=idx;wheelAt=now-160;wheelDistance=0;}
  wheelDistance+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?100:1);
  if(Math.abs(wheelDistance)<29||now-wheelAt<150)return;
  folderIndex=idx;stepOrder(Math.sign(wheelDistance),stage.contains(document.activeElement));wheelAt=now;wheelDistance=0;
 },{passive:false});
 const mobileFolderSwipe=bindFolderSwipes(stage,{window,
  canStart:e=>(phase==='folder'&&!inventory||stage.dataset.folderSwipe==='true')&&!!e.target.closest?.('.outbound-reel-card'),
  onTap:target=>{if(inventory)return false;target.closest('.outbound-reel-card')?.click();return true;},
  step:(axis,step)=>(axis==='x'&&phase==='folder'?stepFolder:stepOrder)(step)
 });
 stage.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'&&mobileFolderSwipe()&&(phase==='folder'||stage.dataset.folderSwipe==='true'))return;
  if(e.target.closest('.inventory-carton-shortcuts,.outbound-cartons-list,.outbound-cartons-more'))return;
  if(e.isPrimary&&e.button===0){gesture={id:e.pointerId,x:e.clientX,y:e.clientY};suppressClick=0;}
 });
 stage.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)gesture=null;});
 stage.addEventListener('pointerup',e=>{
  if(gesture?.id!==e.pointerId)return;
  const {x,y}=gesture,dx=e.clientX-x,dy=e.clientY-y;gesture=null;
  if(Math.abs(dx)<34||Math.abs(dx)<Math.abs(dy)*1.3)return;
  suppressClick=performance.now()+350;(phase==='folder'?stepFolder:stepOrder)(dx<0?1:-1);
 });
 return {refreshCompletionMarks:()=>{dialogCartons?.refreshCompletionMarks();stageCartons?.refreshCompletionMarks();},
  update(index,key,result,{reset=false,mode='outbound',das=false}={}){
   if(!index){if(dialog.open)closeReceipt(false);folders=[];resultKey=null;phase='folder';render();return;}
   if(!reset&&resultKey?.index===index&&resultKey?.key===key&&resultKey?.mode===mode&&resultKey?.das===das){if(resultKey.lang!==l('ko','en')){resultKey.lang=l('ko','en');render();if(dialog.open)renderDialog();}return;}
   if(dialog.open)closeReceipt(false);
   inventory=mode==='inventory';resultKey={index,key,mode,das,lang:l('ko','en')};phase='folder';folderIndex=0;positions.clear();
   const makeFolders=inventory?locationFolders:das?dasFolders:outboundFolders;
   if(key)folders=makeFolders(result.groups,inventory?result.cartons:result.carton);
   else{
    const cached=allFolders.get(index);
    if(cached?.mode===mode)folders=cached.folders;
    else {folders=makeFolders(index.groups.values());allFolders.set(index,{mode,folders});}
   }
   directInventory=inventory&&folders.length===1;
   if(directInventory)phase='order';
   render();
  },
  resume(box){if(box&&stageCartons?.focus({box}))return;goFocus();},
  focus:goFocus,back,openCartons
 };
}
