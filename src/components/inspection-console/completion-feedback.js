// A brief, non-modal acknowledgement of a fresh completion. Not a second set of controls.
export function showInspectionCompletion(anchor, {scope, quantity, label, matched = false}) {
 const doc=anchor?.ownerDocument;
 if(!doc||!anchor.getClientRects().length)return Promise.resolve();
 const panel=doc.createElement('div');
 if(typeof panel.showPopover!=='function')return Promise.resolve();
 const win=doc.defaultView,box=anchor.getBoundingClientRect(),viewport=win.visualViewport;
 const vw=viewport?.width??win.innerWidth,vh=viewport?.height??win.innerHeight;
 const x=viewport?.offsetLeft??0,y=viewport?.offsetTop??0;
 const width=Math.min(Math.max(box.width,260),368,vw-24);
 const visible=box.bottom>y+32&&box.top<y+vh-32;
 panel.style.setProperty('--completion-width',width+'px');
 panel.style.setProperty('--completion-x',Math.max(x+12,Math.min(visible?box.right-width:x+(vw-width)/2,x+vw-width-12))+'px');
 panel.style.setProperty('--completion-y',Math.max(y+12,Math.min(visible?box.bottom-82:y+(vh-82)/2,y+vh-106))+'px');
 panel.className='inspection-completion-feedback';
 panel.toggleAttribute('data-matched',matched);
 panel.setAttribute('popover','manual');
 panel.setAttribute('role','status');
 panel.setAttribute('aria-atomic','true');
 const heading=doc.createElement('div'),identifier=doc.createElement('span'),count=doc.createElement('strong'),status=doc.createElement('div');
 heading.className='inspection-completion-heading';
 identifier.textContent=scope||'';count.textContent=quantity||'';
 heading.append(identifier,count);
 panel.append(heading,status);
 doc.body.append(panel);
 try{panel.showPopover();}catch{panel.remove();return Promise.resolve();}
 status.className='inspection-completion-label';
 status.textContent='✓ '+label;
 return new Promise(resolve=>{
  const life=new AbortController();
  const close=()=>{clearTimeout(timer);life.abort();panel.remove();resolve();};
  const timer=setTimeout(close,950);
  for(const type of ['pointerdown','keydown'])doc.addEventListener(type,close,{capture:true,signal:life.signal});
  viewport?.addEventListener('resize',close,{signal:life.signal});
 });
}
