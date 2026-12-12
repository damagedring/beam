// The same capsule works as a passive mouse preview and a deliberate tap/key action.
export function bindScopeInfo(host,{selector,open,leave,activate,ignore}){
 const excluded=node=>!!(ignore&&node?.closest?.(ignore));
 const trigger=event=>excluded(event.target)?null:event.target.closest?.(selector);
 host.addEventListener('pointerover',event=>{
  const button=trigger(event);
  if(event.pointerType==='mouse'&&button&&!button.disabled&&(!button.contains(event.relatedTarget)||excluded(event.relatedTarget)))open(button);
 });
 host.addEventListener('pointerout',event=>{
  const button=trigger(event);
  if(event.pointerType==='mouse'&&button&&(!button.contains(event.relatedTarget)||excluded(event.relatedTarget)))leave(button);
 });
 host.addEventListener('click',event=>{
  const button=trigger(event);
  if(button&&!button.disabled)activate(button);
 });
}

export function positionScopeInfo(pane,anchor,window,maxWidth=520,{clearAnchor=false}={}){
 const rect=anchor.getBoundingClientRect();
 const width=`min(${maxWidth}px, calc(100vw - 24px))`;
 const reserve=pane.classList.contains('scope-receipt-popover')?Math.min(420,window.innerHeight*.76):180;
 const below=window.innerHeight-rect.bottom-20;
 const separated=clearAnchor&&below>=260;
 const top=separated?rect.bottom+8:Math.min(rect.bottom+8,Math.max(12,window.innerHeight-reserve));
 const height=Math.max(140,Math.min(window.innerHeight-top-12,window.innerHeight*.7))+'px';
 if(clearAnchor)pane.style.setProperty('--inventory-receipt-height',height);
 Object.assign(pane.style,{
  left:`clamp(12px, ${rect.left}px, calc(100vw - ${width} - 12px))`,top:top+'px',
  width,maxHeight:height
 });
}

// Keep the receipt and backdrop above sticky navigation and order readouts.
export function setScopePaneOpen(pane, open) {
 const topLayer=typeof pane.showPopover==='function';
 if(!open&&topLayer&&pane.matches(':popover-open'))pane.hidePopover();
 pane.hidden=!open;
 if(open&&topLayer&&!pane.matches(':popover-open')){
  pane.setAttribute('popover','manual');
  pane.showPopover();
 }
}
