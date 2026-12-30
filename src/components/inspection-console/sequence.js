export const scanSequenceSize = 15;
export const desktopRecentSize = 18;
export const desktopRecentQuery = '(min-width:1061px)';
const defaultRecentSize = 5;
const sessions = new WeakMap();

function setAttribute(node, name, value){
 if(node.getAttribute(name)!==value)node.setAttribute(name,value);
}
function setProperty(node, name, value){
 if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value);
}

const verdicts = new Map([
 ['accepted',['정상','Accepted']],
 ['unknown',['미확인','Unverified']],
 ['excess',['초과','Excess']],
 ['held',['보류','On hold']],
 ['review',['확인 필요','Review']],
]);

// Only event identity, scope and display selection belong here, never working quantities.
export function renderScanSequence(container, entries, total, english, {records=[],scope='',drawRows,onPreview,recentSize=defaultRecentSize,scrollViewport=null,deferRows=true,ordinals=null,omit=null,selectionOrdinal,previewLast=false,motion=true,batchMs=0}={}){
 const previous=sessions.get(container),lastId=records.at(-1)?.id;
 const stable=previous?.scope===scope&&previous.total===total&&previous.lastId===lastId;
 const index=ordinals?(stable?previous.index:ordinals.indexOf(selectionOrdinal)):stable?Math.max(0,Math.min(previous.index+records.length-previous.records.length,records.length-1)):records.length-1;
 const ledger=previous?.ledger;
 sessions.set(container,{records,entries,total,scope,lastId,index,english,ledger,layout:previous?.layout,drawRows,onPreview,recentSize,scrollViewport,ordinals,omit,previewLast});
 const action={advance:motion&&previous?.scope===scope&&previous.total<total,reveal:!stable||previous.recentSize!==recentSize};
 const layout=previous?.layout,browser=ledger?.ownerDocument.defaultView;
 if(scrollViewport&&deferRows&&layout&&browser&&(!batchMs||previous?.scope===scope)){
  // Keep Last Scanned and durable input synchronous with the scan. Bound rolling
  // ledger paint during a burst; the first scan starts the window, not the last.
  layout.pendingReveal=layout.pendingReveal||action.reveal;layout.pendingAdvance=layout.pendingAdvance||action.advance;
  const paint=()=>{
   layout.paint=0;action.reveal=layout.pendingReveal;action.advance=layout.pendingAdvance;layout.pendingReveal=false;layout.pendingAdvance=false;
   renderWindow(container,action);
  };
  if(batchMs&&(layout.timer||layout.paint))return;
  if(layout.paint)browser.cancelAnimationFrame(layout.paint);
  const schedulePaint=()=>{layout.timer=0;layout.paint=browser.requestAnimationFrame(paint);};
  if(batchMs&&previous.total<total)layout.timer=browser.setTimeout(schedulePaint,batchMs);
  else schedulePaint();
 }else{
  cancelPendingPaint(layout,browser);
  renderWindow(container,action);
 }
}

function cancelPendingPaint(layout,browser){
 if(!layout||!browser)return;
 if(layout.timer)browser.clearTimeout(layout.timer);
 if(layout.paint)browser.cancelAnimationFrame(layout.paint);
 layout.timer=0;layout.paint=0;layout.pendingReveal=false;layout.pendingAdvance=false;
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
 const browser=ledger.ownerDocument.defaultView;
 const animate=advance&&browser.matchMedia('(prefers-reduced-motion: no-preference)').matches;
 const samples=animate?[...ledger.querySelectorAll('[data-sequence-row]')].slice(-3):[];
 const before=new Map(samples.map(row=>[row.id,row.getBoundingClientRect().top]));
 layout.motion?.cancel();
 ledger.toggleAttribute('data-pinned-only',!visible.length&&!!omit?.size);
 const active=ledger.ownerDocument.activeElement;
 const restoreFocus=focus||container.contains(active);
 drawRows(visible.map(x=>x.record));
 const table=ledger.closest('table')||ledger.querySelector('table.inspection-recent-table');
 const rows=[...table.querySelectorAll('[data-sequence-row]')];
 const railRows=rows.map((row,i)=>{
  const number=ordinals?.[visible[i].i]??offset+visible[i].i,current=number===selected;
  const retained=scrollViewport?layout.lanes?.get(row):null;
  const lane=retained??ledger.ownerDocument.createElement('div');
  const button=retained?.firstElementChild??ledger.ownerDocument.createElement('button');
  const verdict=entries[visible[i].i];
  const [ko,en]=verdicts.get(verdict)??verdicts.get('review');
  setAttribute(button,'type','button');
  setAttribute(button,'class','inspection-scan-ordinal');
  setAttribute(button,'data-scan-ordinal',String(number));
  setAttribute(button,'data-verdict',verdicts.has(verdict)?verdict:'review');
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
  setAttribute(button,'tabindex',current||(!selectedVisible&&i===rows.length-1)?'0':'-1');
  setAttribute(button,'aria-label',english?'Scan '+number+' · '+en:'스캔 '+number+' · '+ko);
  setAttribute(button,'aria-keyshortcuts','ArrowUp ArrowDown Home End');
  if(current)setAttribute(button,'aria-current','true');else button.removeAttribute('aria-current');
  row.toggleAttribute('data-scan-selected',current);
  setAttribute(row,'id',container.id+'-entry-'+number);
  setAttribute(button,'aria-controls',row.id);
  setAttribute(lane,'class','inspection-sequence-entry');
  const stamp=row.querySelector('.sheet-time time');
  if(stamp?.textContent.trim()){
   setAttribute(stamp,'id',row.id+'-time');
   setAttribute(button,'aria-describedby',stamp.id);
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
 setProperty(wrap,'--sequence-digits',String(Math.max(2,String(total).length)));
 if(wrap.firstElementChild!==container)wrap.prepend(container);
 setAttribute(container,'class','inspection-sequence-rail');
 setAttribute(container,'role','group');
 setAttribute(container,'aria-label',english?'Scan sequence':'스캔 순서');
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
 if(container.hidden!==!rows.length)container.hidden=!rows.length;
 if(layout.frame)browser.cancelAnimationFrame(layout.frame);
 function align(){
  if(!rows.length||!wrap.getClientRects().length)return;
  const origin=wrap.getBoundingClientRect().top+wrap.clientTop-wrap.scrollTop;
  const center=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2-origin;};
  const centers=rows.map(center);
  railRows.forEach((lane,i)=>{const y=centers[i]+'px';if(lane.style.top!==y)lane.style.top=y;});
 }
 // Keep a single observer for the ledger's lifetime; retained desktop rows
 // stay observed and only arrivals/departures change the observed set.
 layout.align=align;
 layout.observer??=new browser.ResizeObserver(()=>{if(!layout.frame)layout.align?.();});
 const targets=new Set([table,wrap,...rows]);
 for(const node of layout.targets??[])if(!targets.has(node))layout.observer.unobserve(node);
 for(const node of targets)if(!layout.targets?.has(node))layout.observer.observe(node);
 layout.targets=targets;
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
  if(animate){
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
  cancelPendingPaint(state.layout,container.ownerDocument.defaultView);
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
 let ordinal=label.querySelector('.last-scanned-ordinal');
 if(label.firstChild?.nodeType!==3||label.firstChild.nodeValue!=='Last Scanned'){
  label.textContent='Last Scanned';ordinal=null;
 }
 if(label.lang!=='en')label.lang='en';
 if(number!=null){
  if(!ordinal){ordinal=card.ownerDocument.createElement('span');ordinal.className='last-scanned-ordinal';label.append(ordinal);}
  const text='#'+number;if(ordinal.textContent!==text)ordinal.textContent=text;
  setAttribute(ordinal,'aria-label',english?'Scan '+number:'스캔 '+number);
 }else ordinal?.remove();
 card.toggleAttribute('data-scan-preview',!!preview);
}
