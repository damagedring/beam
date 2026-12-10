import { bindFolderSwipes } from '../folder-reel/touch.js';

// Match criteria belong to the workflow; filtering never changes source counts.
export function filterComparisonRows(rows,filter,matches){
 return filter==='all'?rows:rows.filter(row=>filter==='ok'?matches(row):!matches(row));
}

// A phone shows one live panel at a time without remounting either ledger.
export function bindInspectionLedgerDecks(document) {
 const window=document.defaultView;
 if(!window)return;
 const compact=window.matchMedia('(max-width: 760px)');
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 for(const deck of document.querySelectorAll('.inspection-ledger-deck')){
  const panels=[...deck.querySelectorAll(':scope > .inspection-glass-ledger')];
  if(panels.length!==2||!panels[1].classList.contains('inspection-results-card'))continue;
  let active=0,lastWidth=0;
  const tabs=document.createElement('div');
  tabs.className='inspection-results-tabs';
  tabs.setAttribute('role','group');
  tabs.dataset.koLabel='검수 기록 보기';tabs.dataset.enLabel='Inspection results views';
  tabs.setAttribute('aria-label',tabs.dataset.koLabel);
  const getPosition=index=>panels[index].getBoundingClientRect().left-panels[0].getBoundingClientRect().left;
  const setActive=index=>{
   active=index;
   buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
  };
  const select=(index,{reveal=true,instant=reduced.matches}={})=>{
   if(deck.hasAttribute('data-results-in-scope')||!compact.matches||!deck.clientWidth)return;
   deck.scrollTo({left:getPosition(index),behavior:instant?'instant':'smooth'});
   if(!reveal||index!==1)return;
   const footer=panels[1].querySelector('.inspection-results-actions');
   const dock=deck.closest('.inspection-console')?.querySelector('.inspection-scan-dock');
   if(!footer?.getClientRects().length)return;
   const viewport=window.visualViewport;
   const visibleBottom=viewport?viewport.offsetTop+viewport.height:window.innerHeight;
   const dockTop=dock?.getClientRects().length?dock.getBoundingClientRect().top:visibleBottom;
   const needed=footer.getBoundingClientRect().bottom-Math.min(visibleBottom,dockTop)+8;
   if(needed>0)window.scrollBy({top:needed,behavior:'instant'});
  };
  const buttons=['최근 입력','Results'].map((label,index)=>{
   const button=document.createElement('button');
   button.type='button';button.textContent=label;button.dataset.ko=label;button.dataset.en=index?label:'Recent scans';
   button.addEventListener('click',()=>select(index));
   tabs.append(button);
   return button;
  });
  deck.before(tabs);
  const comparison=panels[1].querySelector('.comparison-ledger');
  if(comparison){
   const guide=document.createElement('p');
   guide.className='inspection-ledger-guide';
   guide.dataset.ko='실물 / 예정 · 차이';
   guide.dataset.en='Counted / Expected · Delta';
   guide.textContent=document.documentElement.lang==='en'?guide.dataset.en:guide.dataset.ko;
   guide.setAttribute('aria-hidden','true');
   comparison.before(guide);
  }
  setActive(0);
  deck.addEventListener('scroll',()=>{
   if(!deck.hasAttribute('data-results-in-scope')&&compact.matches&&deck.clientWidth)setActive(deck.scrollLeft>getPosition(1)/2?1:0);
  },{passive:true});
  deck.addEventListener('keydown',event=>{
   if(deck.hasAttribute('data-results-in-scope')||event.target!==deck||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!compact.matches)return;
   if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
   event.preventDefault();
   select(Number(event.key==='ArrowRight'));
  });
  const resize=new window.ResizeObserver(()=>{
   const width=deck.clientWidth;
   if(width===lastWidth)return;
   lastWidth=width;
   if(width)select(active,{reveal:false,instant:true});
  });
  resize.observe(deck);
  bindFolderSwipes(deck,{window,
   canStart:event=>{
    if(event.target.closest?.('[data-recent-drawer-open]'))return false;
    const control=event.target.closest?.('button,a,input,select,textarea,[contenteditable=true]');
    // The sidebar disclosure is a tap target; a deliberate drag from it still pages the ledger.
    return !control||control.matches('.recent-drawer-open');
   },
   step(axis,direction){
    if(axis==='x')select(direction>0?1:0);
   },
  });
 }
}
