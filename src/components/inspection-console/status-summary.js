// This summary is a projection: no warning or quantity is used as an input to inspection.
export function paintInspectionCount(node, count, expected, english, {excess=0,widget=null,results=false}={}) {
 node.hidden=count==null;
 const showExcess=!node.hidden&&expected!=null&&excess>0;
 widget?.toggleAttribute('data-quantity-excess',showExcess);
 if(node.hidden)return;
 const checked=count.toLocaleString();
 const planned=expected?.toLocaleString();
 const overage=showExcess?excess.toLocaleString():'';
 const delta=english?' + Excess '+overage:' + 초과 '+overage;
 const suffix=(planned==null?'':' / '+planned)+' EA';
 const text=checked+(showExcess?delta:'')+suffix;
 if(node.textContent!==text){
  if(results&&showExcess){
   const signal=node.ownerDocument.createElement('span');
   signal.className='inspection-count-excess';signal.textContent=delta;
   node.replaceChildren(checked,signal,suffix);
  }else node.textContent=text;
 }
 const label=planned==null
  ?(english?'Counted units: ':'실물 수량: ')+checked
  :overage?(english?'Checked ':'정상 확인 ')+checked+(english?' EA, excess ':' EA, 초과 ')+overage+(english?' EA, expected ':' EA, 예정 ')+planned+' EA'
   :(english?'Checked / expected: ':'정상 확인 / 예정: ')+text;
 if(node.getAttribute('aria-label')!==label)node.setAttribute('aria-label',label);
}

// Move the existing controls into the header, above the workspace's isolated
// stacking context. Restore them beside their own titles on narrow screens.
export function attachInspectionSignalPlacement(doc, window) {
 const header=doc.getElementById('inspectionSignalSlot');
 const media=window.matchMedia('(min-width:1061px)');
 const placements=['returnExceptionStack','inventoryExceptions'].map(id=>{
  const signal=doc.getElementById(id), slot=doc.createComment('inline inspection signals');
  signal.before(slot);
  return {signal,slot};
 });
 const sync=()=>{
  const focused=doc.activeElement;
  for(const {signal,slot} of placements){
   if(media.matches)header.append(signal);
   else slot.after(signal);
   if(signal.contains(focused) && focused.getClientRects().length)focused.focus({preventScroll:true});
  }
 };
 sync();
 media.addEventListener('change',sync);
}

// A secondary visual reminder; the workflow heading remains the accessible scope.
export function paintInspectionIdentity(node, title, scope) {
 const visible=Boolean(title&&scope);
 node.hidden=!visible;
 if(!visible)return;
 for(const [target,value] of [[node.querySelector('strong'),title],[node.querySelector('small'),scope]]){
  if(target.textContent!==value)target.textContent=value;
 }
}

// Acknowledges a successful undo without opening a notice or moving the scan dock.
const undoSpotlights = new WeakMap();
export function acknowledgeInspectionUndo(surface, message) {
 let effect=undoSpotlights.get(surface);
 if(!effect){
  const status=surface.ownerDocument.createElement('span');
  status.className='inspection-undo-announcement';
  status.setAttribute('role','status');
  status.setAttribute('aria-atomic','true');
  surface.append(status);
  effect={status};
  undoSpotlights.set(surface,effect);
 }
 clearTimeout(effect.timer);
 cancelAnimationFrame(effect.frame);
 effect.status.textContent='';
 surface.dataset.undoSpotlight='';
 effect.frame=requestAnimationFrame(()=>{effect.status.textContent=message;});
 effect.timer=setTimeout(()=>clearInspectionUndo(surface),480);
}
export function clearInspectionUndo(surface) {
 const effect=undoSpotlights.get(surface);
 if(!effect)return;
 clearTimeout(effect.timer);
 cancelAnimationFrame(effect.frame);
 delete surface.dataset.undoSpotlight;
}
