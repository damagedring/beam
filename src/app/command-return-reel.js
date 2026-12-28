import { bindFolderSwipes } from '../components/folder-reel/touch.js';
import { folderShellMarkup, placeFolderOnRibbon } from '../components/folder-reel/view.js';

// Launcher selection is separate from the live inspection and from the main search view.
export function commandReturnReel(root,{l,choose,paint}){
 const stage=document.createElement('div'),tools=document.createElement('div');
 stage.className='launcher-return-reel';tools.className='launcher-reel-tools';
 let folders=[],position=0,inFolder=false;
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
 const options=()=>inFolder?folders[position].items.map(item=>({title:item.title,items:[item]})):folders;
 let order=0;
 function shift(step,focus=true){
  const n=options().length;
  if(n<2)return false;
  if(inFolder)order=(order+step+n)%n;else position=(position+step+n)%n;
  draw();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
   stage.animate([{translate:(step*16)+'px 0',opacity:.78},{translate:'0 0',opacity:1}],{duration:190,easing:'cubic-bezier(.2,.75,.28,1)'});
  if(focus)focused();return true;
 }
 function draw(){
  stage.replaceChildren();actions.replaceChildren();
  if(!folders.length){pager.hidden=true;count.textContent='';return;}
  const entries=options(),at=inFolder?order:position;
  pager.hidden=entries.length<2;
  const slots=entries.length===1?[0]:entries.length===2?(at?[ -1,0 ]:[0,1]):[-1,0,1];
  for(const offset of slots){
   const entry=entries[(at+offset+entries.length)%entries.length],item=entry.items[0];
   const invoke=()=>{
    if(offset){shift(offset);return;}
    if(!inFolder&&entry.items.length>1){inFolder=true;order=0;draw();focused();return;}
    choose(item);
   };
   const button=press('',invoke);button.className='launcher-return-card';
   button.dataset.center=String(!offset);button.setAttribute('aria-current',String(!offset));button.tabIndex=offset?-1:0;
   const quick=!offset&&item.mode==='b2c';
   button.dataset.quick=String(quick);
   button.innerHTML=folderShellMarkup(0,entry.items.length,item.paper({quick}));
   const caption=document.createElement('span'),title=document.createElement('strong'),meta=document.createElement('span');
   caption.className='beam-file-caption';title.textContent=title.title=entry.title;
   const orders=entry.items.length.toLocaleString();
   meta.textContent=meta.title=inFolder?item.detail:l('주문 '+orders+'건','Orders: '+orders);
   caption.append(title,meta);button.append(caption);
   button.setAttribute('aria-label',[entry.title,item.detail].filter(Boolean).join(' · '));
   placeFolderOnRibbon(button,offset);stage.append(button);
  }
  const action=inFolder||entries[at].items.length===1?l('검수 열기','Open inspection'):l('매장 선택','Select store');
  const select=press(action+' ↗',()=>stage.querySelector('[data-center=true]')?.click());
  select.className='launcher-reel-open';actions.append(select);
  if(entries.length>1){
   const label=inFolder?l('영수증 넘기기','Browse receipts'):l('매장 폴더 넘기기','Browse store folders');
   pager.setAttribute('aria-label',label);
   prev.setAttribute('aria-label',inFolder?l('이전 영수증','Previous receipt'):l('이전 매장 폴더','Previous store folder'));
   next.setAttribute('aria-label',inFolder?l('다음 영수증','Next receipt'):l('다음 매장 폴더','Next store folder'));
   count.textContent=(at+1)+' / '+entries.length;
   pager.hidden=false;
  }
  if(inFolder)actions.append(press(l('매장 폴더로','Back to stores'),()=>{inFolder=false;draw();focused();}));
  paint(stage);
 }
 stage.onkeydown=e=>{
  if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const directions={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1};
  if(directions[e.key]&&shift(directions[e.key]))e.preventDefault();
 };
 bindFolderSwipes(stage,{window,canStart:()=>!root.hidden&&options().length>1,step:(_axis,direction)=>shift(direction,false)});
 root.append(stage,tools);
 return {focus:focused,back(){if(!inFolder)return false;inFolder=false;draw();focused();return true;},show(items){
  const groups=new Map();for(const item of items){if(!groups.has(item.group))groups.set(item.group,{title:item.title,items:[]});groups.get(item.group).items.push(item);}
  folders=[...groups.values()];position=0;inFolder=false;root.hidden=!folders.length;draw();
 }};
}
