import { bindFolderSwipes } from '../folder-reel/touch.js';

// Match criteria belong to the workflow; filtering never changes source counts.
export function filterComparisonRows(rows,filter,matches){
 return filter==='all'?rows:rows.filter(row=>filter==='ok'?matches(row):!matches(row));
}

// Preserve each live ledger and its vertical scroll; touch changes the whole panel.
export function bindInspectionLedgerDecks(document) {
 const window=document.defaultView;
 for(const deck of document.querySelectorAll('.inspection-ledger-deck')){
  const select=(index,behavior)=>deck.scrollTo({left:index?deck.scrollWidth:0,behavior});
  const motion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  if(deck.querySelector(':scope > .inspection-results-card')){
   const tabs=document.createElement('div');
   tabs.className='inspection-results-tabs';
   tabs.setAttribute('role','group');
   tabs.setAttribute('aria-label','Inspection results views');
   const buttons=['최근 입력','Results'].map((label,index)=>{
    const button=document.createElement('button');
    button.type='button';button.textContent=label;button.dataset.ko=label;button.dataset.en=index?label:'Recent scans';
    button.addEventListener('click',()=>{
     select(index,motion());
     if(!index)return;
     const footer=deck.querySelector('.inspection-results-actions');
     const dock=deck.closest('.inspection-console')?.querySelector('.inspection-scan-dock');
     if(footer?.getClientRects().length){
      const edge=Math.min(window.innerHeight,dock?.getBoundingClientRect().top||window.innerHeight);
      const needed=footer.getBoundingClientRect().bottom-edge+8;
      if(needed>0)window.scrollBy({top:needed,behavior:'instant'});
     }
    });
    tabs.append(button);
    return button;
   });
   const update=()=>{
    if(deck.scrollTop)deck.scrollTop=0;
    const index=deck.scrollWidth>deck.clientWidth&&deck.scrollLeft>(deck.scrollWidth-deck.clientWidth)/2?1:0;
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
   };
   deck.before(tabs);
   deck.addEventListener('scroll',update,{passive:true});
   update();
  }
  bindFolderSwipes(deck,{window,
   canStart:event=>!event.target.closest?.('button,a,input,select,textarea,[contenteditable=true]'),
   step(axis,direction){
    if(axis!=='x')return;
    select(direction>0?1:0,motion());
   },
  });
 }
}
