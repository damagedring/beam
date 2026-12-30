import { bindFolderSwipes } from '../components/folder-reel/touch.js';
import { folderShellMarkup, latestFramePaint, placeFolderOnRibbon } from '../components/folder-reel/view.js';

// Launcher selection is separate from the live inspection and from the main search view.
export function commandReturnReel(root,{l,choose,paint}){
 const stage=document.createElement('div'),tools=document.createElement('div');
 stage.className='launcher-return-reel';tools.className='launcher-reel-tools';
 let folders=[],position=0,inFolder=false,revision=0,order=0,drag=null,blockedUntil=0,wheelAt=0,wheelDelta=0;
 const nodes=new Map();
 const clock=()=>performance.now();
 const focused=()=>stage.querySelector('[data-center=true]')?.focus({preventScroll:true});
 function press(label,call){
  const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=call;return button;
 }
 const pager=document.createElement('div'),count=document.createElement('span');
 pager.className='launcher-reel-pager';pager.setAttribute('role','group');
 function arrow(direction,step){
  const button=press('',()=>shift(step,false));
  button.className='launcher-reel-arrow';
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#beam-glyph-chevron-'+direction+'"/></svg>';
  return button;
 }
 const prev=arrow('left',-1),next=arrow('right',1);
 count.setAttribute('role','status');pager.append(prev,count,next);
 const actions=document.createElement('div');actions.className='launcher-reel-actions';
 tools.append(pager,actions);
 const options=()=>inFolder?folders[position]?.receipts??[]:folders;
 const select=press('',()=>stage.querySelector('[data-center=true]')?.click());
 select.className='launcher-reel-open';
 const back=press('',()=>{inFolder=false;draw();focused();});
 actions.append(select,back);
 const dragPaint=latestFramePaint(root.ownerDocument.defaultView,value=>{
  for(const button of nodes.values())placeFolderOnRibbon(button,Number(button.dataset.slot),value);
 });
 function slide(value){
  stage.toggleAttribute('data-dragging',value!==0);
  if(value===0)dragPaint.flush(value);else dragPaint.queue(value);
 }
 function makeCard(){
  const button=press('',()=>{
   const offset=Number(button.dataset.slot),entry=button.entry;
   if(offset){shift(offset);return;}
   if(!inFolder&&entry.items.length>1){inFolder=true;order=0;draw();focused();return;}
   choose(entry.items[0]);
  });
  button.className='launcher-return-card';return button;
 }
 function shift(step,focus=true){
  const n=options().length;
  if(n<2)return false;
  if(inFolder)order=(order+step+n)%n;else position=(position+step+n)%n;
  draw();
  if(focus)focused();return true;
 }
 function draw(){
  dragPaint.cancel();
  if(!folders.length){nodes.clear();stage.replaceChildren();pager.hidden=true;actions.hidden=true;count.textContent='';return;}
  actions.hidden=false;
  const entries=options(),at=inFolder?order:position;
  pager.hidden=entries.length<2;
  const slots=entries.length===1?[0]:entries.length===2?(at?[-1,0]:[0,1]):[-1,0,1];
  const desired=new Set(slots.map(offset=>entries[(at+offset+entries.length)%entries.length].key)),rebased=[];
  for(const [key,button] of nodes)if(!desired.has(key)){button.remove();nodes.delete(key);}
  for(const offset of slots){
   const entry=entries[(at+offset+entries.length)%entries.length],item=entry.items[0];
   let button=nodes.get(entry.key);
   const isNew=!button;
   if(isNew){button=makeCard();nodes.set(entry.key,button);}
   const quick=!offset&&item.mode==='b2c';
   if(isNew||button.revision!==revision||button.dataset.quick!==String(quick)){
    button.innerHTML=folderShellMarkup(0,entry.items.length,item.paper({quick}));
    const caption=document.createElement('span'),title=document.createElement('strong'),meta=document.createElement('span');
    caption.className='beam-file-caption';title.textContent=title.title=entry.title;
    const orders=entry.items.length.toLocaleString();
    meta.textContent=meta.title=inFolder?item.detail:l('주문 '+orders+'건','Orders: '+orders);
    caption.append(title,meta);button.append(caption);
    button.setAttribute('aria-label',[entry.title,item.detail].filter(Boolean).join(' · '));
    button.revision=revision;
   }
   button.entry=entry;
   const rebase=isNew||Math.abs(Number(button.dataset.slot)-offset)>1;
   if(rebase)button.dataset.rebasing='';
   button.dataset.slot=String(offset);
   button.dataset.center=String(!offset);button.setAttribute('aria-current',String(!offset));button.tabIndex=offset?-1:0;
   button.dataset.quick=String(quick);
   placeFolderOnRibbon(button,offset);
   if(isNew)stage.append(button);
   if(rebase)rebased.push(button);
  }
  if(rebased.length){void stage.offsetWidth;for(const button of rebased)delete button.dataset.rebasing;}
  const action=inFolder||entries[at].items.length===1?l('검수 열기','Open inspection'):l('매장 선택','Select store');
  select.textContent=action+' ↗';
  back.hidden=!inFolder;back.textContent=l('매장 폴더로','Back to stores');
  if(entries.length>1){
   const label=inFolder?l('영수증 넘기기','Browse receipts'):l('매장 폴더 넘기기','Browse store folders');
   pager.setAttribute('aria-label',label);
   prev.setAttribute('aria-label',inFolder?l('이전 영수증','Previous receipt'):l('이전 매장 폴더','Previous store folder'));
   next.setAttribute('aria-label',inFolder?l('다음 영수증','Next receipt'):l('다음 매장 폴더','Next store folder'));
   count.textContent=(at+1)+' / '+entries.length;
   pager.hidden=false;
  }
  paint(stage);
 }
 stage.onkeydown=e=>{
  if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const directions={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1};
  if(directions[e.key]&&shift(directions[e.key]))e.preventDefault();
 };
 bindFolderSwipes(stage,{window,canStart:()=>!root.hidden&&options().length>1,
  step:(axis,direction)=>axis==='x'&&shift(direction,false),
  onDrag:(axis,distance)=>{if(axis==='x')slide(Math.max(-.8,Math.min(.8,-distance/150)));}});
 stage.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||options().length<2||Math.abs(e.deltaX)<Math.abs(e.deltaY))return;
  e.preventDefault();wheelDelta+=e.deltaX;
  if(Math.abs(wheelDelta)<20)return;
  const direction=Math.sign(wheelDelta);wheelDelta=0;
  if(clock()-wheelAt<140)return;wheelAt=clock();shift(direction,false);
 },{passive:false});
 stage.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'||!e.isPrimary||e.button!==0||options().length<2)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,active:false};
 });
 stage.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.active){
   if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){drag=null;return;}
   if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.25)return;
   drag.active=true;stage.setPointerCapture(e.pointerId);
  }
  slide(Math.max(-.8,Math.min(.8,-dx/150)));
 });
 function finish(e,commit){
  if(drag?.id!==e.pointerId)return;
  const old=drag;drag=null;
  if(!old.active)return;
  blockedUntil=clock()+400;slide(0);
  const dx=e.clientX-old.x;
  if(commit&&Math.abs(dx)>=28)shift(dx<0?1:-1,false);
 }
 stage.addEventListener('pointerup',e=>finish(e,true));
 stage.addEventListener('pointercancel',e=>finish(e,false));
 stage.addEventListener('lostpointercapture',e=>finish(e,false));
 stage.addEventListener('click',e=>{if(e.detail&&clock()<blockedUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
 root.append(stage,tools);
 return {focus:focused,back(){if(!inFolder)return false;inFolder=false;draw();focused();return true;},show(items){
  const oldGroup=folders[position]?.key,oldReceipt=inFolder?options()[order]?.key:null,hadFocus=stage.contains(document.activeElement);
  const groups=new Map();for(const item of items){
   const key=JSON.stringify([item.mode,item.group]);
   if(!groups.has(key))groups.set(key,{key,title:item.title,items:[],receipts:[]});
   const group=groups.get(key);group.items.push(item);
   group.receipts.push({key:JSON.stringify(['receipt',item.mode,item.id]),title:item.title,items:[item]});
  }
  folders=[...groups.values()];position=Math.max(0,folders.findIndex(group=>group.key===oldGroup));
  const found=oldReceipt?folders[position]?.receipts.findIndex(entry=>entry.key===oldReceipt)??-1:-1;
  inFolder=found>=0&&folders[position].items.length>1;order=inFolder?found:0;
  revision++;root.hidden=!folders.length;draw();if(hadFocus)focused();
 }};
}
