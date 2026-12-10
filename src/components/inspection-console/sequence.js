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
 sessions.set(container,{records,entries,total,scope,lastId,index,english,ledger,drawRows,onPreview});
 renderWindow(container,{advance:previous?.scope===scope&&previous.total+1===total});
}

function renderWindow(container,{advance=false,focus=false}={}){
 const state=sessions.get(container);
 const {records,index,total,entries,english,ledger,drawRows}=state;
 if(!ledger||!drawRows)return;
 const end=Math.min(records.length,Math.max(index+1,recentSize));
 const start=Math.max(0,end-recentSize), window=records.slice(start,end);
 const first=total-records.length+start+1, selected=total-records.length+index+1;
 const active=ledger.ownerDocument.activeElement;
 const restoreFocus=focus||active?.classList.contains('inspection-scan-ordinal')&&ledger.contains(active);
 drawRows(window.map((entry,i)=>({entry,ordinal:first+i})));
 ledger.querySelectorAll('.sheet-scan-number').forEach((cell,i)=>{
  const number=first+i, current=number===selected;
  const button=cell.ownerDocument.createElement('button');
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
  cell.closest('tr').toggleAttribute('data-scan-selected',current);
  cell.replaceChildren(button);
 });
 const current=ledger.querySelector('[aria-current="true"].inspection-scan-ordinal');
 if(restoreFocus)current?.focus({preventScroll:true});
 if(advance&&ledger.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: no-preference)').matches)
  (ledger.matches('tbody')?ledger:ledger.querySelector('tbody'))?.animate([{transform:'translateY(5px)',opacity:.8},{transform:'translateY(0)',opacity:1}],{duration:140,easing:'ease-out'});
}

export function bindScanSequence(container, ledger){
 sessions.set(container,{ledger});
 const select=(next)=>{
  const state=sessions.get(container);
  if(ledger.querySelector('.case-edit-input')||next===state.index||next<0||next>=state.records.length)return;
  state.index=next;
  renderWindow(container,{focus:true});
  state.onPreview?.(scanSequencePreview(container));
 };
 ledger.addEventListener('click',event=>{
  const button=event.target.closest('.inspection-scan-ordinal'), state=sessions.get(container);
  if(button)select(Number(button.dataset.scanOrdinal)-state.total+state.records.length-1);
 });
 ledger.addEventListener('keydown',event=>{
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
