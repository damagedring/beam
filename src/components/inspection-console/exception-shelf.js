import {bindScanSequence,renderScanSequence} from './sequence.js';

export function activeExceptionKeys(rows) {
 const over=new Set(),unknown=new Set();
 for(const row of rows){
  if(row.unregistered&&row.actual>0)unknown.add(row.key);
  else if(!row.unregistered&&!row.conflict&&!row.unresolved&&row.actual>row.expected)over.add(row.key);
 }
 return {over,unknown};
}

// Index the existing events, not product summaries. Normal appends are O(1)
// per event; reallocation, undo and old out-of-order timestamps can rebuild.
export function createExceptionIndex({chronological=false}={}) {
 const bySource=new WeakMap();
 return function exceptions(events,verdict){
  let saved=bySource.get(events);
  if(!saved||saved.length>events.length||saved.last!==events[saved.length-1]){
   saved={length:0,last:undefined,time:-Infinity,rows:[]};bySource.set(events,saved);
  }
  for(let i=saved.length;i<events.length;i++){
   const event=events[i],time=chronological?Date.parse(event.at):0;
   if(!Number.isFinite(time)||time<saved.time){
    const sorted=events.map((event,index)=>({event,index,time:Date.parse(event.at)}))
     .sort((a,b)=>a.time-b.time||a.index-b.index);
    saved.rows=sorted.flatMap(({event},index)=>{
     const kind=verdict(event);
     return kind?[{event,kind,number:index+1}]:[];
    });
    saved.time=sorted.reduce((t,x)=>Math.max(t,x.time||0),-Infinity);
    break;
   }
   saved.time=time;
   const kind=verdict(event);
   if(kind)saved.rows.push({event,kind,number:i+1});
  }
  saved.length=events.length;saved.last=events.at(-1);
  return saved.rows;
 };
}

export function createInspectionExceptionShelf(before,l,{onPage}={}) {
 const doc=before.ownerDocument;
 const el=(tag,className='')=>{const node=doc.createElement(tag);if(className)node.className=className;return node;};
 const root=el('section','inspection-pinned-exceptions'),ledger=el('div','inspection-recent-ledger inspection-pinned-ledger');
 const rail=el('span'),pager=el('nav','inspection-pinned-pager');
 const previous=el('button'),next=el('button'),position=el('span');
 rail.id=before.id+'-pins';rail.hidden=true;
 previous.type=next.type='button';previous.textContent='‹';next.textContent='›';
 pager.append(previous,position,next);root.append(ledger,pager);root.hidden=true;
 before.before(root);bindScanSequence(rail,ledger);
 const narrow=doc.defaultView.matchMedia('(max-width:760px)');
 let items=[],presentation,scope,index=0,signature='';
 const pageSize=()=>narrow.matches?2:3;
 const visibleIds=()=>new Set(items.slice(index*pageSize(),(index+1)*pageSize()).map(item=>item.event.id));
 function paint(){
  root.hidden=!items.length;
  if(!items.length){if(signature){ledger.replaceChildren();signature='';}return;}
  const title=l('고정된 스캔','Pinned scans'),size=pageSize();
  index=Math.min(index,Math.ceil(items.length/size)-1);
  const start=index*size,end=Math.min(start+size,items.length),shown=items.slice(start,end);
  const {project,draw,onPreview,latest,total}=presentation;
  const records=project(shown.map(item=>item.event)),ordinals=shown.map(item=>item.number);
  const copy=JSON.stringify([scope,title,items.length,start,ordinals,records,ordinals.includes(latest)?latest:0,String(total).length]);
  if(copy===signature)return;
  signature=copy;
  root.setAttribute('aria-label',title);
  pager.hidden=items.length<=size;
  pager.setAttribute('aria-label',l('고정된 스캔 페이지','Pinned scan pages'));
  previous.setAttribute('aria-label',l('이전 고정 스캔','Previous pinned scans'));
  next.setAttribute('aria-label',l('다음 고정 스캔','Next pinned scans'));
  previous.disabled=index===0;next.disabled=end===items.length;
  position.textContent=(start+1)+'–'+end+' / '+items.length;
  renderScanSequence(rail,shown.map(item=>item.kind),total,l('ko','en')==='en',{
   records,ordinals,scope,recentSize:size,drawRows:rows=>draw(ledger,rows,size),onPreview,
   selectionOrdinal:latest,previewLast:true,motion:false,
  });
  // Retain the shared row layout instead of introducing another legend or row design.
  ledger.querySelector('table')?.setAttribute('aria-label',title);
 }
 previous.onclick=()=>{if(index>0&&!ledger.querySelector('.case-edit-input')){index--;paint();onPage?.();if(previous.disabled)next.focus({preventScroll:true});}};
 next.onclick=()=>{if(!next.disabled&&!ledger.querySelector('.case-edit-input')){index++;paint();onPage?.();if(next.disabled)previous.focus({preventScroll:true});}};
 narrow.addEventListener('change',()=>{index=0;paint();onPage?.();});
 return {root,visibleIds,update(key,entries,view){
  if(key!==scope){scope=key;index=0;}
  // Product labels can change after a reference import without changing any scan.
  if(presentation?.displayContext!==view.displayContext)signature='';
  items=entries;presentation=view;paint();
  return entries.length?new Set(entries.map(entry=>entry.event.id)):null;
 }};
}
