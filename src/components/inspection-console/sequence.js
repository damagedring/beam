export const scanSequenceSize = 15;
const sessions=new WeakMap();

const verdicts = new Map([
 ['accepted',['✓','정상','Accepted']],
 ['unknown',['?','미확인','Unverified']],
 ['excess',['!','초과','Excess']],
 ['held',['Ⅱ','보류','On hold']],
 ['review',['?','확인 필요','Review']],
]);

// The sequence is a read-only window into the selected inspection scope.
export function renderScanSequence(container, entries, total, english, {records=[],scope='',onPreview}={}){
 const previous=sessions.get(container),last=records.at(-1);
 const stable=previous?.scope===scope&&previous.total===total&&previous.lastId===last?.id;
 const index=stable?Math.max(0,Math.min(previous.index,records.length-1)):records.length-1;
 sessions.set(container,{records,total,scope,lastId:last?.id,index,onPreview});
 const document=container.ownerDocument;
 const first=total-entries.length;
 container.setAttribute('aria-label',english?'Last 15 scans, oldest to newest':'최근 스캔 15건, 오래된 순');
 const tiles=Array.from({length:scanSequenceSize},(_,i)=>{
  const index=i-(scanSequenceSize-entries.length);
  const tile=document.createElement('span');
  if(index<0){
   tile.setAttribute('aria-hidden','true');tile.textContent='·';
   return tile;
  }
  const verdict=verdicts.has(entries[index])?entries[index]:'review';
  const [symbol,ko,en]=verdicts.get(verdict),number=String(first+index+1);
  tile.dataset.verdict=verdict;
  if(i===scanSequenceSize-1)tile.dataset.latest='';
  if(index===sessions.get(container).index&&index<records.length-1){
   tile.dataset.preview='';tile.setAttribute('aria-current','true');
  }
  tile.setAttribute('role','listitem');
  tile.setAttribute('aria-label',number+' · '+(english?en:ko));
  const ordinal=document.createElement('b'),mark=document.createElement('span');
  ordinal.textContent=number;mark.textContent=symbol;
  ordinal.setAttribute('aria-hidden','true');mark.setAttribute('aria-hidden','true');
  tile.append(ordinal,mark);
  return tile;
 });
 container.replaceChildren(...tiles);
 const toggle=container.nextElementSibling;
 if(toggle?.classList.contains('inspection-sequence-toggle'))reflectSequenceToggle(container,toggle.getAttribute('aria-expanded')==='true');
}

function reflectSequenceToggle(container, expanded){
 const button=container.nextElementSibling;
 const english=container.ownerDocument.documentElement.lang==='en';
 const label=expanded
  ? (english?'Collapse recent scans':'최근 입력 접기')
  : (english?'Expand recent scans':'최근 입력 펼치기');
 button.setAttribute('aria-expanded',String(expanded));
 button.setAttribute('aria-label',label);
 button.title=label;
 button.setAttribute('aria-description',english?'Use left and right arrows to review scans':'좌우 방향키로 이전 스캔을 확인할 수 있어요.');
}

// Both the summary and the rail operate the existing disclosure.
export function bindScanSequenceToggle(container, control){
 const button=container.nextElementSibling, native=control.tagName==='DETAILS';
 const sync=()=>reflectSequenceToggle(container,native?control.open:control.getAttribute('aria-expanded')==='true');
 button.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight');
 button.setAttribute('aria-controls',native?control.id:control.getAttribute('aria-controls'));
 button.addEventListener('keydown',event=>{
  const state=sessions.get(container);
  if(!state?.records.length||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing)return;
  const step=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
  if(!step&&(event.key!=='Escape'||state.index===state.records.length-1))return;
  event.preventDefault();event.stopPropagation();
  const next=step?Math.min(state.records.length-1,Math.max(0,state.index+step)):state.records.length-1;
  if(next===state.index)return;
  state.index=next;
  const tiles=container.querySelectorAll('[data-verdict]');
  tiles.forEach((tile,i)=>{
   const selected=i===next&&next<state.records.length-1;
   tile.toggleAttribute('data-preview',selected);
   if(selected)tile.setAttribute('aria-current','true');else tile.removeAttribute('aria-current');
  });
  state.onPreview?.(scanSequencePreview(container));
 });
 button.addEventListener('click',()=>{
  if(native)control.open=!control.open;
  else control.click();
  sync();
 });
 if(native)control.addEventListener('toggle',sync);
 else new container.ownerDocument.defaultView.MutationObserver(sync).observe(control,{attributes:true,attributeFilter:['aria-expanded']});
 sync();
}

export function scanSequencePreview(container){
 const state=sessions.get(container),i=state?.index;
 if(!state||i<0||i>=state.records.length-1)return null;
 return {entry:state.records[i],number:state.total-state.records.length+i+1};
}

export function paintSequenceHeading(card, preview, english){
 const label=card.querySelector('.last-scanned-label');
 label.textContent=preview?(english?'Scan #':'스캔 #')+preview.number:'Last Scanned';
 label.lang=preview&&!english?'ko':'en';
 card.toggleAttribute('data-scan-preview',!!preview);
}
