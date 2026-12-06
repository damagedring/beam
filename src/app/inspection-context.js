// One disclosure owns the global header; the active workflow supplies only its context.
const contexts = new WeakMap();
export function attachInspectionContext(doc) {
 const $ = id => doc.getElementById(id);
 const root=$('beamInspectionContext'), trigger=$('beamContextToggle'), panel=$('beamContextPanel');
 let identity='';
 function close(restore=false) {
  trigger.setAttribute('aria-expanded','false');
  panel.hidden=true;
  if(restore)trigger.focus();
 }
 function clear() {
  identity=''; root.hidden=true; close();
 }
 trigger.onclick=()=>{
  const opening=panel.hidden;
  panel.hidden=!opening; trigger.setAttribute('aria-expanded',String(opening));
  if(opening&&!$('beamContextOutbound').hidden)$('outboundOrderCoverage').open=true;
 };
 doc.addEventListener('pointerdown',event=>{
  if(!panel.hidden&&!root.contains(event.target))close();
 });
 doc.addEventListener('keydown',event=>{
  if(panel.hidden||event.key!=='Escape'||event.defaultPrevented||doc.querySelector('dialog[open]'))return;
  event.preventDefault();event.stopImmediatePropagation();close(true);
 },true);
 contexts.set(doc,({view,key,label,title,rows=[],outbound=false})=>{
  if(doc.body.dataset.beamView!==view)return;
  if(!key){clear();return;}
  if(identity!==key){close();identity=key;}
  const write=(id,value)=>{const target=$(id);if(target.textContent!==value)target.textContent=value;};
  write('beamContextLabel',label);write('beamContextTitle',title??'');
  $('beamContextTitle').hidden=!!outbound;
  $('beamContextFacts').hidden=!rows.length;
  $('beamContextOutbound').hidden=!outbound;
  const list=$('beamContextFacts'), signature=JSON.stringify(rows);
  if(list.dataset.facts!==signature){
   list.dataset.facts=signature;
   list.replaceChildren(...rows.filter(([,value])=>value).map(([caption,value])=>{
    const row=doc.createElement('div'), term=doc.createElement('dt'), data=doc.createElement('dd');
    term.textContent=caption; data.textContent=value; row.append(term,data);return row;
   }));
  }
  root.hidden=false;
 });
 return {clear};
}
export function updateInspectionContext(doc,context){contexts.get(doc)?.(context);}
