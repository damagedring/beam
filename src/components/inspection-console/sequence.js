export const scanSequenceSize = 15;
export const desktopRecentSize = 18;
export const desktopRecentQuery = '(min-width:1061px)';
const defaultRecentSize = 5;
const sessions = new WeakMap();

const verdicts = new Map([
 ['accepted',['정상','Accepted']],
 ['unknown',['미확인','Unverified']],
 ['excess',['초과','Excess']],
 ['held',['보류','On hold']],
 ['review',['확인 필요','Review']],
]);

// Only event identity, scope and display selection belong here, never working quantities.
export function renderScanSequence(container, entries, total, english, {records=[],scope='',drawRows,onPreview,recentSize=defaultRecentSize,scrollViewport=null,deferRows=true,ordinals=null,omit=null,selectionOrdinal,previewLast=false,motion=true}={}){
 const previous=sessions.get(container),lastId=records.at(-1)?.id;
 const stable=previous?.scope===scope&&previous.total===total&&previous.lastId===lastId;
 const index=ordinals?(stable?previous.index:ordinals.indexOf(selectionOrdinal)):stable?Math.max(0,Math.min(previous.index+records.length-previous.records.length,records.length-1)):records.length-1;
 const ledger=previous?.ledger;
 sessions.set(container,{records,entries,total,scope,lastId,index,english,ledger,layout:previous?.layout,drawRows,onPreview,recentSize,scrollViewport,ordinals,omit,previewLast});
 const action={advance:motion&&previous?.scope===scope&&previous.total<total,reveal:!stable||previous.recentSize!==recentSize};
 const layout=previous?.layout,browser=ledger?.ownerDocument.defaultView;
 if(scrollViewport&&deferRows&&layout&&browser){
  // A larger window is paint work. Keep the current scan/Last Scanned synchronous,
  // and coalesce serial burst updates into the latest ledger snapshot per frame.
  layout.pendingReveal=layout.pendingReveal||action.reveal;layout.pendingAdvance=layout.pendingAdvance||action.advance;
  if(layout.paint)browser.cancelAnimationFrame(layout.paint);
  layout.paint=browser.requestAnimationFrame(()=>{
   layout.paint=0;action.reveal=layout.pendingReveal;action.advance=layout.pendingAdvance;layout.pendingReveal=false;layout.pendingAdvance=false;
   renderWindow(container,action);
  });
 }else{
  if(layout?.paint){browser.cancelAnimationFrame(layout.paint);layout.paint=0;layout.pendingReveal=false;layout.pendingAdvance=false;}
  renderWindow(container,action);
 }
}

function renderWindow(container,{advance=false,focus=false,reveal=false}={}){
 const state=sessions.get(container);
 const {records,index,total,entries,english,ledger,drawRows,layout,recentSize,scrollViewport,ordinals,omit}=state;
 if(!ledger||!drawRows)return;
 // Pinned exceptions must not consume the rolling list's display slots. Work
 // only in the bounded records the feature supplied, preserving original ordinals.
 const rolling=records.flatMap((record,i)=>omit?.has(record.id)?[]:[{record,i}]);
 const selectedIndex=rolling.findIndex(entry=>entry.i>=index);
 const end=Math.min(rolling.length,Math.max(selectedIndex<0?rolling.length:selectedIndex+1,recentSize));
 const visible=rolling.slice(Math.max(0,end-recentSize),end),offset=total-records.length+1;
 const selected=ordinals?.[index]??(index<0?null:offset+index);
 const selectedVisible=visible.some(x=>(ordinals?.[x.i]??offset+x.i)===selected);
 const samples=advance?[...ledger.querySelectorAll('[data-sequence-row]')].slice(-3):[];
 const before=new Map(samples.map(row=>[row.id,row.getBoundingClientRect().top]));
 layout.motion?.cancel();
 ledger.toggleAttribute('data-pinned-only',!visible.length&&!!omit?.size);
 const active=ledger.ownerDocument.activeElement;
 const restoreFocus=focus||container.contains(active);
 drawRows(visible.map(x=>x.record));
 const table=ledger.closest('table')||ledger.querySelector('table.inspection-recent-table');
 const rows=[...table.querySelectorAll('[data-sequence-row]')];
 const browser=ledger.ownerDocument.defaultView;
 const railRows=rows.map((row,i)=>{
  const number=ordinals?.[visible[i].i]??offset+visible[i].i,current=number===selected;
  const retained=scrollViewport?layout.lanes?.get(row):null;
  const lane=retained??ledger.ownerDocument.createElement('div');
  const button=retained?.firstElementChild??ledger.ownerDocument.createElement('button');
  const verdict=entries[visible[i].i];
  const [ko,en]=verdicts.get(verdict)??verdicts.get('review');
  button.type='button';
  button.className='inspection-scan-ordinal';
  button.dataset.scanOrdinal=String(number);
  button.dataset.verdict=verdicts.has(verdict)?verdict:'review';
  if(!retained){
   const marker=ledger.ownerDocument.createElement('span');
   marker.className='inspection-ordinal-marker';
   marker.setAttribute('aria-hidden','true');
   const value=ledger.ownerDocument.createElement('span');
   value.className='inspection-ordinal-number';
   button.append(marker,value);
  }
  const value=button.lastElementChild;
  if(value.textContent!==String(number))value.textContent=String(number);
  button.tabIndex=current||(!selectedVisible&&i===rows.length-1)?0:-1;
  button.setAttribute('aria-label',english?'Scan '+number+' · '+en:'스캔 '+number+' · '+ko);
  button.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End');
  if(current)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
  row.toggleAttribute('data-scan-selected',current);
  row.id=container.id+'-entry-'+number;
  button.setAttribute('aria-controls',row.id);
  lane.className='inspection-sequence-entry';
  const stamp=row.querySelector('.sheet-time time');
  if(stamp?.textContent.trim()){
   stamp.id=row.id+'-time';
   button.setAttribute('aria-describedby',stamp.id);
   const date=stamp.querySelector('small'), localDate=date?.textContent.match(/\d{4}-\d{2}-\d{2}/)?.[0];
   if(localDate){
    const full=date.textContent;
    date.setAttribute('aria-hidden','true');
    date.textContent=localDate.slice(5).replace('-','.');
    date.classList.add('inspection-scan-date');
    const accessible=ledger.ownerDocument.createElement('span');
    accessible.className='beam-sr';
    accessible.textContent=full;
    stamp.append(accessible);
   }
  }
  if(!retained)lane.append(button);
  return lane;
 });
 const wrap=table.parentElement;
 wrap.classList.add('inspection-sequence-layout');
 wrap.style.setProperty('--sequence-digits',String(Math.max(2,String(total).length)));
 if(wrap.firstElementChild!==container)wrap.prepend(container);
 container.className='inspection-sequence-rail';
 container.setAttribute('role','group');
 container.setAttribute('aria-label',english?'Scan sequence':'스캔 순서');
 if(scrollViewport){
  const keep=new Set(railRows);
  for(const lane of [...container.children])if(!keep.has(lane))lane.remove();
  let before=container.firstElementChild;
  for(const lane of railRows){
   if(lane!==before)container.insertBefore(lane,before);
   before=lane.nextElementSibling;
  }
  layout.lanes=new WeakMap(rows.map((row,i)=>[row,railRows[i]]));
 }else{
  layout.lanes=null;container.replaceChildren(...railRows);
 }
 container.hidden=!rows.length;
 layout.observer?.disconnect();
 if(layout.frame)browser.cancelAnimationFrame(layout.frame);
 function align(){
  if(!rows.length||!wrap.getClientRects().length)return;
  const origin=wrap.getBoundingClientRect().top+wrap.clientTop-wrap.scrollTop;
  const center=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2-origin;};
  const centers=rows.map(center);
  railRows.forEach((lane,i)=>{const y=centers[i]+'px';if(lane.style.top!==y)lane.style.top=y;});
 }
 layout.observer=new browser.ResizeObserver(align);
 layout.observer.observe(table);layout.observer.observe(wrap);
 rows.forEach(row=>layout.observer.observe(row));
 layout.frame=browser.requestAnimationFrame(()=>{
  layout.frame=0;align();
  const current=container.querySelector('[aria-current=true]')??container.querySelector('button[tabindex="0"]');
  if(restoreFocus)current?.focus({preventScroll:true});
  if(scrollViewport&&current&&(reveal||restoreFocus)&&scrollViewport.clientHeight){
   const target=ledger.ownerDocument.getElementById(current.getAttribute('aria-controls'));
   const {top,bottom}=scrollViewport.getBoundingClientRect(),box=target.getBoundingClientRect();
   // Keep keyboard review and the newest scan visible inside the ledger, not by scrolling the workbench.
   if(box.top<top)scrollViewport.scrollTop+=box.top-top;
   else if(box.bottom>bottom)scrollViewport.scrollTop+=box.bottom-bottom;
  }
  if(advance&&browser.matchMedia('(prefers-reduced-motion: no-preference)').matches){
   const anchor=rows.find(row=>before?.has(row.id));
   const delta=anchor?before.get(anchor.id)-anchor.getBoundingClientRect().top:0;
   // Animate the rolling table/ordinal rail together, never the fixed band.
   const travel=Math.max(0,Math.min(delta,anchor?.getBoundingClientRect().height??0));
   if(travel>=1)layout.motion=wrap.animate(
    [{transform:'translateY('+travel+'px)'},{transform:'translateY(0)'}],
    {duration:170,easing:'cubic-bezier(.2,.65,.25,1)'});
  }
 });
}

export function bindScanSequence(container, ledger){
 sessions.set(container,{ledger,layout:{}});
 const select=(next)=>{
  const state=sessions.get(container);
  if(ledger.querySelector('.case-edit-input')||next===state.index||next<0||next>=state.records.length)return;
  state.index=next;
  if(state.layout.paint){
   container.ownerDocument.defaultView.cancelAnimationFrame(state.layout.paint);
   state.layout.paint=0;state.layout.pendingReveal=false;state.layout.pendingAdvance=false;
  }
  renderWindow(container,{focus:true});
  state.onPreview?.(scanSequencePreview(container));
 };
 container.addEventListener('click',event=>{
  const button=event.target.closest('.inspection-scan-ordinal'), state=sessions.get(container);
  if(button)select(state.ordinals?state.ordinals.indexOf(Number(button.dataset.scanOrdinal)):Number(button.dataset.scanOrdinal)-state.total+state.records.length-1);
 });
 container.addEventListener('keydown',event=>{
  if(!event.target.matches('.inspection-scan-ordinal')||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing)return;
  const state=sessions.get(container);
  const step=event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0;
  if(!step&&event.key!=='Home'&&event.key!=='End')return;
  event.preventDefault();event.stopPropagation();
  const current=state.ordinals?state.ordinals.indexOf(Number(event.target.dataset.scanOrdinal)):
   Number(event.target.dataset.scanOrdinal)-state.total+state.records.length-1;
  let next=step?current+step:event.key==='Home'?0:state.records.length-1;
  while(next>=0&&next<state.records.length&&state.omit?.has(state.records[next].id))next+=step||(event.key==='Home'?1:-1);
  select(next);
 });
}

export function scanSequencePreview(container){
 const state=sessions.get(container),i=state?.index;
 if(!state?.records||i<0||i>=state.records.length||!state.previewLast&&i===state.records.length-1)return null;
 return {entry:state.records[i],number:state.ordinals?.[i]??state.total-state.records.length+i+1};
}

export function scanSequenceOrdinal(container){
 const state=sessions.get(container);
 return state?.records?.length?(state.ordinals?.[state.index]??state.total-state.records.length+state.index+1):null;
}

export function paintSequenceHeading(card, preview, english, number=preview?.number){
 const label=card.querySelector('.last-scanned-label');
 label.textContent='Last Scanned';
 label.lang='en';
 if(number!=null){
  const ordinal=card.ownerDocument.createElement('span');
  ordinal.className='last-scanned-ordinal';
  ordinal.textContent='#'+number;
  ordinal.setAttribute('aria-label',english?'Scan '+number:'스캔 '+number);
  label.append(ordinal);
 }
 card.toggleAttribute('data-scan-preview',!!preview);
}
