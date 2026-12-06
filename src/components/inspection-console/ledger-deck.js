import { bindFolderSwipes } from '../folder-reel/touch.js';

// Preserve each live ledger and its vertical scroll; touch changes the whole panel.
export function bindInspectionLedgerDecks(document) {
 const window=document.defaultView;
 for(const deck of document.querySelectorAll('.inspection-ledger-deck')){
  bindFolderSwipes(deck,{window,
   canStart:event=>!event.target.closest?.('button,a,input,select,textarea,[contenteditable=true]'),
   step(axis,direction){
    if(axis!=='x')return;
    const behavior=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
    deck.scrollTo({left:direction>0?deck.scrollWidth:0,behavior});
   },
  });
 }
}
