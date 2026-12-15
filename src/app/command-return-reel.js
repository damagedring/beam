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
 const options=()=>inFolder?folders[position].items.map(item=>({title:item.detail,items:[item]})):folders;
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
  stage.replaceChildren();tools.replaceChildren();
  if(!folders.length)return;
  const entries=options(),at=inFolder?order:position;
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
   button.innerHTML=folderShellMarkup(0,entry.items.length,item.paper());
   const caption=document.createElement('strong');caption.textContent=entry.title;button.append(caption);
   button.setAttribute('aria-label',[entry.title,item.detail].filter(Boolean).join(' · '));
   placeFolderOnRibbon(button,offset);stage.append(button);
  }
  if(entries.length>1){
   const prev=press('‹',()=>shift(-1)),next=press('›',()=>shift(1)),count=document.createElement('span');
   prev.setAttribute('aria-label',l('이전 영수증','Previous receipt'));next.setAttribute('aria-label',l('다음 영수증','Next receipt'));
   count.setAttribute('role','status');count.textContent=(at+1)+' / '+entries.length;tools.append(prev,count,next);
  }
  if(inFolder)tools.append(press(l('매장 폴더로','Back to stores'),()=>{inFolder=false;draw();focused();}));
  paint(stage);
 }
 stage.onkeydown=e=>{
  if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const directions={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1};
  if(directions[e.key]&&shift(directions[e.key]))e.preventDefault();
 };
 bindFolderSwipes(stage,{window,canStart:()=>!root.hidden&&options().length>1,step:(_axis,direction)=>shift(direction,false)});
 root.append(stage,tools);
 return {focus:focused,show(items){
  const groups=new Map();for(const item of items){if(!groups.has(item.group))groups.set(item.group,{title:item.title,items:[]});groups.get(item.group).items.push(item);}
  folders=[...groups.values()];position=0;inFolder=false;root.hidden=!folders.length;draw();
 }};
}
