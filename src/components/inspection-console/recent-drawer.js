const icon = glyph => '<svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#beam-glyph-'+glyph+'"/></svg>';

// Expand the existing live ledger. Scan rows, selection, and edit handlers never fork.
export function bindRecentDrawers(doc){
 if(!doc.defaultView)return ()=>{};
 const win=doc.defaultView, body=doc.body, header=body.querySelector(':scope > header');
 let active=null;
 const button=(glyph,ko,en)=>{
  const node=doc.createElement('button');
  node.type='button';node.className='recent-drawer-control';
  node.dataset.koLabel=ko;node.dataset.enLabel=en;
  node.setAttribute('aria-label',doc.documentElement.lang==='en'?en:ko);
  node.innerHTML=icon(glyph);
  return node;
 };
 function close(restore=false){
  if(!active)return;
  const {panel,opener,heading,history,historySlot,anchors}=active;
  anchors.forEach(node=>resize.unobserve(node));
  active=null;
  delete body.dataset.recentDrawer;
  panel.hidePopover();
  panel.removeAttribute('popover');
  panel.removeAttribute('data-recent-drawer-open');
  heading.hidden=true;
  if(history)historySlot.insertBefore(history,historySlot.querySelector('#activityMinimize'));
  opener.setAttribute('aria-expanded','false');
  if(restore)opener.focus({preventScroll:true});
 }
 const size=()=>{
  if(!active)return;
  const toolbar=header.querySelector('.toolbar');
  const top=Math.max(0,header.getBoundingClientRect().bottom,toolbar.getBoundingClientRect().bottom)+4;
  const {readout,dock}=active;
  const visibleBottom=win.visualViewport?win.visualViewport.offsetTop+win.visualViewport.height:win.innerHeight;
  const dockTop=dock?.getClientRects().length?dock.getBoundingClientRect().top:visibleBottom;
  const usableBottom=Math.min(visibleBottom,dockTop)-8;
  const readoutEnd=readout?.getClientRects().length?readout.getBoundingClientRect().bottom+10:top;
  // Keep Last Scanned on-screen on taller phones without sacrificing access on shorter ones.
  const drawerTop=readoutEnd>top&&usableBottom-readoutEnd>=290?readoutEnd:top;
  body.style.setProperty('--recent-drawer-header',drawerTop+'px');
  const bottom=Math.max(0,win.innerHeight-usableBottom);
  body.style.setProperty('--recent-drawer-bottom',Math.max(0,Math.min(bottom,win.innerHeight-drawerTop-60))+'px');
 };
 const resize=new win.ResizeObserver(()=>{if(active)size();});
 resize.observe(header);
 win.addEventListener('scroll',size,{passive:true});
 win.visualViewport?.addEventListener('resize',size);
 doc.getElementById('fileMenuButton').addEventListener('click',()=>close(),true);
 for(const [railId,ledgerId] of [['returnScanSequence','scanActivity'],['cartonScanSequence','cartonHistory'],['physicalScanSequence','physicalRecentViewport']]){
  const panel=doc.getElementById(railId).closest('.inspection-glass-ledger');
  const ledger=doc.getElementById(ledgerId);
  panel.id ||= railId+'Panel';
  panel.classList.add('inspection-recent-drawer');
  const opener=button('sidebar','최근 입력 사이드바 열기','Open recent input sidebar');
  opener.classList.add('recent-drawer-open');
  opener.setAttribute('aria-controls',panel.id);
  opener.setAttribute('aria-expanded','false');
  const heading=doc.createElement('div');
  heading.className='recent-drawer-heading';heading.hidden=true;
  const title=doc.createElement('h2');
  title.lang='en';title.textContent='Recent Input';
  const dismiss=button('close','최근 입력 사이드바 닫기','Close recent input sidebar');
  heading.append(title,dismiss);
  const inlineActions=panel.querySelector('.inspection-ledger-actions');
  panel.prepend(heading);
  if(inlineActions)inlineActions.insertBefore(opener, inlineActions.querySelector('#activityExpand'));
  else panel.prepend(opener);
  opener.onclick=()=>{
   close();
   if(ledger.closest('details'))ledger.closest('details').open=true;
   const viewport=ledger.closest('#scanActivityViewport');
   if(viewport?.hidden)doc.getElementById('activityMinimize').click();
   const history=panel.querySelector('#activityExpand'),historySlot=history?.parentElement;
   if(history)heading.insertBefore(history,dismiss);
   const console=panel.closest('.inspection-console');
   const readout=console?.querySelector('#lastScanned,#cartonLastItem,#physicalLast');
   const dock=console?.querySelector('.inspection-scan-dock');
   const anchors=[readout,dock].filter(Boolean);
   active={panel,opener,heading,history,historySlot,anchors,readout,dock};
   anchors.forEach(node=>resize.observe(node));
   heading.hidden=false;
   opener.setAttribute('aria-expanded','true');
   panel.setAttribute('data-recent-drawer-open','');
   body.dataset.recentDrawer='';
   panel.setAttribute('popover','manual');
   panel.showPopover();
   size();dismiss.focus({preventScroll:true});
  };
  dismiss.onclick=()=>close(true);
 }
 doc.addEventListener('keydown',event=>{
  if(!active||event.key!=='Escape'||event.defaultPrevented||doc.querySelector('dialog[open]'))return;
  const inside=active.panel.contains(event.target);
  if(!inside&&doc.querySelector('#fileMenuButton[aria-expanded=true],.scope-receipt-popover:not([hidden])'))return;
  event.preventDefault();event.stopImmediatePropagation();
  close(inside);
 },true);
 // A hidden workspace must never leave the global utility buttons offset.
 const observer=new win.MutationObserver(()=>{
  if(active?.panel.closest('[hidden],[inert]'))close();
 });
 for(const id of ['sheetWorkspace','cartonWorkspace','cartonInspection','physicalActive']){
  const surface=doc.getElementById(id);
  if(surface)observer.observe(surface,{attributes:true,attributeFilter:['hidden','inert']});
 }
 return close;
}
