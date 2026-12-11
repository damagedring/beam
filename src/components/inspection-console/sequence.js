export const scanSequenceSize = 15;
const recentSize = 5;
const sessions = new WeakMap();

const verdicts = new Map([
 ['accepted',['정상','Accepted']],
 ['unknown',['미확인','Unverified']],
 ['excess',['초과','Excess']],
 ['held',['보류','On hold']],
 ['review',['확인 필요','Review']],
]);

// Only event identity, scope and display selection belong here, never working quantities.
export function renderScanSequence(container, entries, total, english, {records=[],scope='',drawRows,onPreview}={}){
 const previous=sessions.get(container),lastId=records.at(-1)?.id;
 const stable=previous?.scope===scope&&previous.total===total&&previous.lastId===lastId;
 const index=stable?Math.max(0,Math.min(previous.index,records.length-1)):records.length-1;
 const ledger=previous?.ledger;
 sessions.set(container,{records,entries,total,scope,lastId,index,english,ledger,layout:previous?.layout,drawRows,onPreview});
 renderWindow(container,{advance:previous?.scope===scope&&previous.total+1===total});
}

function renderWindow(container,{advance=false,focus=false}={}){
 const state=sessions.get(container);
 const {records,index,total,entries,english,ledger,drawRows,layout}=state;
 if(!ledger||!drawRows)return;
 const windowSize=layout.wide?.matches?scanSequenceSize:recentSize;
 const end=windowSize===scanSequenceSize?records.length:Math.min(records.length,Math.max(index+1,windowSize));
 const start=Math.max(0,end-windowSize), window=records.slice(start,end);
 const first=total-records.length+start+1, selected=total-records.length+index+1;
 const active=ledger.ownerDocument.activeElement;
 const restoreFocus=focus||(layout.placement==='inline'?ledger.contains(active)&&active.matches('.inspection-scan-ordinal'):container.contains(active));
 if(layout.placement==='inline'){
  const scroller=layout.wide?.matches?layout.scrollViewport:null;
  const oldRows=[...ledger.querySelectorAll('[data-scan-event]')];
  const pinned=!scroller||scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=2;
  const freshScope=layout.lastScope!==state.scope;
  const following=advance&&layout.wasLatest&&layout.lastId!=null&&layout.lastId===records.at(-2)?.id;
  const motion=following&&pinned&&ledger.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: no-preference)').matches;
  const before=motion?new Map(oldRows.map(row=>[row.dataset.scanEvent,row.getBoundingClientRect().top])):new Map();
  const visibleStart=scroller?.getBoundingClientRect().top??-Infinity;
  const firstVisible=oldRows[0]?.getBoundingClientRect().bottom>visibleStart;
  const outgoing=motion&&oldRows.length===windowSize&&firstVisible?captureOutgoing(ledger,oldRows[0],window):null;
  const anchor=scroller&&!freshScope&&!pinned&&!focus?rememberInlineScroll(scroller,oldRows,window):null;
  layout.lastId=state.lastId;
  layout.lastScope=state.scope;
  layout.wasLatest=index===records.length-1;
  drawRows(window);
  drawInlineSequence(container,state,{first,selected,restoreFocus,before,outgoing,windowSize,scroller,anchor,focus});
  return;
 }
 drawRows(window);
 const table=ledger.closest('table')||ledger.querySelector('table.inspection-recent-table');
 const rows=[...table.querySelectorAll('[data-sequence-row]')];
 const browser=ledger.ownerDocument.defaultView;
 // Recent renderers supply the same timestamp element used by full history.
 // Only this compact composition moves it into the navigation rail.
 table.querySelector('thead .compact-col-3,thead [data-sequence-time-heading]')?.remove();
 if(table.querySelector('colgroup')?.children.length===4)table.querySelector('colgroup').children[2].remove();
 for(const cell of table.querySelectorAll('tbody .sheet-empty, .case-pending td:last-child')){
  if(cell.colSpan>1)cell.colSpan--;
 }
 const railRows=rows.map((row,i)=>{
  const number=first+i,current=number===selected;
  const button=makeOrdinal(container,state,row,number,current);
  const lane=ledger.ownerDocument.createElement('div');
  lane.className='inspection-sequence-entry';
  const stamp=ledger.ownerDocument.createElement('span');
  stamp.className='inspection-sequence-time';
  stamp.id=row.id+'-time';
  const timeCell=row.querySelector('.sheet-time');
  if(timeCell){
   stamp.append(...timeCell.childNodes);
   timeCell.remove();
  }
  if(stamp.textContent.trim())button.setAttribute('aria-describedby',stamp.id);
  lane.append(stamp,button);
  return lane;
 });
 const wrap=table.parentElement;
 wrap.classList.add('inspection-sequence-layout');
 wrap.prepend(container);
 container.className='inspection-sequence-rail';
 container.setAttribute('role','group');
 container.setAttribute('aria-label',english?'Scan sequence':'스캔 순서');
 container.replaceChildren(...railRows);
 container.hidden=!rows.length;
 layout.observer?.disconnect();
 if(layout.frame)browser.cancelAnimationFrame(layout.frame);
 function align(){
  if(!rows.length||!wrap.getClientRects().length)return;
  const origin=wrap.getBoundingClientRect().top+wrap.clientTop-wrap.scrollTop;
  const center=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2-origin;};
  railRows.forEach((lane,i)=>{lane.style.top=center(rows[i])+'px';});
 }
 layout.observer=new browser.ResizeObserver(align);
 layout.observer.observe(table);layout.observer.observe(wrap);
 rows.forEach(row=>layout.observer.observe(row));
 layout.frame=browser.requestAnimationFrame(()=>{
  layout.frame=0;align();
  if(restoreFocus)container.querySelector('[aria-current=true]')?.focus({preventScroll:true});
  if(advance&&browser.matchMedia('(prefers-reduced-motion: no-preference)').matches){
   const motion=[{transform:'translateY(5px)',opacity:.84},{transform:'translateY(0)',opacity:1}];
   wrap.animate(motion,{duration:140,easing:'ease-out'});
  }
 });
}

function makeOrdinal(container,{ledger,entries,records,total,english},row,number,current){
 const button=ledger.ownerDocument.createElement('button');
 const verdict=entries[number-(total-records.length+1)];
 const [ko,en]=verdicts.get(verdict)??verdicts.get('review');
 button.type='button';
 button.className='inspection-scan-ordinal';
 button.dataset.scanOrdinal=String(number);
 button.dataset.verdict=verdicts.has(verdict)?verdict:'review';
 button.textContent=String(number);
 button.tabIndex=current?0:-1;
 button.setAttribute('aria-label',english?'Scan '+number+' · '+en:'스캔 '+number+' · '+ko);
 button.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End');
 if(current)button.setAttribute('aria-current','true');
 row.toggleAttribute('data-scan-selected',current);
 row.id=container.id+'-entry-'+number;
 button.setAttribute('aria-controls',row.id);
 return button;
}

function captureOutgoing(ledger,first,entries){
 if(entries.some(entry=>entry.id===first.dataset.scanEvent))return null;
 const bounds=first.getBoundingClientRect(), origin=ledger.getBoundingClientRect();
 const clone=first.cloneNode(true);
 clone.removeAttribute('id');
 delete clone.dataset.scanEvent;
 delete clone.dataset.sequenceRow;
 clone.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
 clone.querySelectorAll('[data-scan-ordinal]').forEach(node=>delete node.dataset.scanOrdinal);
 clone.classList.add('recent-exit-row');
 clone.inert=true;
 clone.setAttribute('aria-hidden','true');
 clone.style.cssText='position:absolute;pointer-events:none;inset-inline:0;top:'+(bounds.top-origin.top)+'px';
 return {clone,distance:Math.max(0,bounds.bottom-origin.top)};
}

function rememberInlineScroll(scroller,rows,records){
 const edge=scroller.getBoundingClientRect().top;
 const valid=new Set(records.map(record=>record.id));
 const row=rows.find(row=>row.getBoundingClientRect().bottom>edge&&valid.has(row.dataset.scanEvent));
 return row?{id:row.dataset.scanEvent,offset:row.getBoundingClientRect().top-edge}:null;
}

function positionInlineScroll(scroller,rows,anchor,selected){
 const edge=scroller.getBoundingClientRect();
 if(selected){
  const box=selected.getBoundingClientRect();
  if(box.top<edge.top)scroller.scrollTop+=box.top-edge.top;
  else if(box.bottom>edge.bottom)scroller.scrollTop+=box.bottom-edge.bottom;
 }else if(anchor){
  const row=rows.find(row=>row.dataset.scanEvent===anchor.id);
  if(row)scroller.scrollTop+=row.getBoundingClientRect().top-edge.top-anchor.offset;
 }else scroller.scrollTop=scroller.scrollHeight;
}

function drawInlineSequence(container,state,{first,selected,restoreFocus,before,outgoing,windowSize,scroller,anchor,focus}){
 const {ledger}=state;
 const rows=[...ledger.querySelectorAll('[data-sequence-row]')];
 rows.forEach((row,i)=>{
  const ordinal=makeOrdinal(container,state,row,first+i,first+i===selected);
  const stamp=row.querySelector('.sheet-time time');
  if(stamp){
   stamp.id=row.id+'-time';
   ordinal.setAttribute('aria-describedby',stamp.id);
  }
  if(first+i===selected){
   const arrow=ledger.ownerDocument.createElement('span');
   arrow.className='return-recent-arrow';
   arrow.setAttribute('aria-hidden','true');
   arrow.textContent='→';
   ordinal.prepend(arrow);
  }
  row.querySelector('.sheet-name').prepend(ordinal);
 });
 const selectedButton=ledger.querySelector('[aria-current=true]');
 if(scroller)positionInlineScroll(scroller,rows,anchor,focus?selectedButton?.closest('tr'):null);
 if(restoreFocus)selectedButton?.focus({preventScroll:true});
 if(!before.size)return;
 // Start gently, keep the motion monotonic, and measure live row positions when
 // a new scan arrives before the previous roll has settled.
 const timing={duration:240,easing:'cubic-bezier(.24,.12,.32,1)'};
 if(outgoing){
  const {clone,distance}=outgoing;
  ledger.querySelector('tbody').append(clone);
  clone.animate([{transform:'translateY(0)'},
   {transform:'translateY(-'+distance+'px)',opacity:0}],{...timing,fill:'forwards'})
   .finished.then(()=>clone.remove(),()=>clone.remove());
 }
 const rolling=before.size===windowSize||scroller?.scrollHeight>scroller?.clientHeight;
 const motions=rows.map((row,i)=>{
  const top=row.getBoundingClientRect().top;
  const previous=before.get(row.dataset.scanEvent);
  const entrance=previous==null;
  const predecessor=rows[i-1];
  const lead=entrance&&predecessor?before.get(predecessor.dataset.scanEvent):null;
  const offset=entrance ? (rolling&&lead!=null?lead+predecessor.getBoundingClientRect().height-top:0) : previous-top;
  return {row,entrance,offset:Math.max(0,offset)};
 });
 for(const {row,entrance,offset} of motions){
  if(!entrance&&Math.abs(offset)<1)continue;
  row.animate([{transform:'translateY('+offset+'px)',opacity:entrance?0:1},
   {transform:'translateY(0)',opacity:1}],timing);
 }
}

export function bindScanSequence(container, ledger, {placement='rail',scrollViewport,multiRowQuery}={}){
 const wide=multiRowQuery?ledger.ownerDocument.defaultView.matchMedia(multiRowQuery):null;
 sessions.set(container,{ledger,layout:{placement,wide,scrollViewport}});
 wide?.addEventListener('change',()=>renderWindow(container));
 const controls=placement==='inline'?ledger:container;
 const select=(next)=>{
  const state=sessions.get(container);
  if(ledger.querySelector('.case-edit-input')||next===state.index||next<0||next>=state.records.length)return;
  state.index=next;
  renderWindow(container,{focus:true});
  state.onPreview?.(scanSequencePreview(container));
 };
 controls.addEventListener('click',event=>{
  const button=event.target.closest('.inspection-scan-ordinal'), state=sessions.get(container);
  if(button)select(Number(button.dataset.scanOrdinal)-state.total+state.records.length-1);
 });
 controls.addEventListener('keydown',event=>{
  if(!event.target.matches('.inspection-scan-ordinal')||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing)return;
  const state=sessions.get(container);
  const step=event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0;
  if(!step&&event.key!=='Home'&&event.key!=='End')return;
  event.preventDefault();event.stopPropagation();
  select(step?state.index+step:event.key==='Home'?0:state.records.length-1);
 });
}

export function scanSequencePreview(container){
 const state=sessions.get(container),i=state?.index;
 if(!state?.records||i<0||i>=state.records.length-1)return null;
 return {entry:state.records[i],number:state.total-state.records.length+i+1};
}

export function scanSequenceOrdinal(container){
 const state=sessions.get(container);
 return state?.records?.length?state.total-state.records.length+state.index+1:null;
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
