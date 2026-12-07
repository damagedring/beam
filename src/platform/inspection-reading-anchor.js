// Anchor the item at the top of the readable area, not the browser's scroll number.
const primary = '.scan-folder, .inspection-ledger-deck tr, #returnIntakeLog summary';
const fallback = '.inspection-glass-ledger, .inspection-ledger-deck, .inspection-intake-results, .return-intake-identity';

function headerBottom(header){
 return Math.max(0,header?.getBoundingClientRect().bottom||0);
}

export function captureInspectionReading(space,form,header){
 const headerEdge=headerBottom(header),view=window.visualViewport;
 const edge=Math.max(headerEdge,view?.offsetTop||0);
 const end=Math.min(form.getBoundingClientRect().top,(view?.offsetTop||0)+(view?.height||window.innerHeight));
 const bounds=space.getBoundingClientRect();
 const x=Math.min(window.innerWidth-1,Math.max(0,bounds.left+bounds.width/2));
 const candidates=[];
 const remember=node=>{
  if(node&&space.contains(node)&&!candidates.some(candidate=>candidate.node===node)){
   candidates.push({node,offset:node.getBoundingClientRect().top-headerEdge});
  }
 };
 for(let y=edge+6;y<end;y+=16){
  const item=document.elementFromPoint(x,y)?.closest(primary);
  if(!item||!space.contains(item))continue;
  remember(item);
  remember(item.closest(fallback));
  break;
 }
 if(!candidates.length){
  for(let y=edge+6;y<end;y+=24){
   const panel=document.elementFromPoint(x,y)?.closest(fallback);
   if(!panel||!space.contains(panel))continue;
   remember(panel);
   break;
  }
 }
 return {root:window.scrollY,candidates};
}

export function inspectionReadingTarget(reading,space,header){
 if(!reading)return window.scrollY;
 const anchor=reading.candidates.find(({node})=>space.contains(node)&&node.getClientRects().length&&!node.closest('[hidden],[inert]'));
 if(!anchor)return reading.root;
 // VisualViewport.offsetTop only positions the dock; a toolbar pan alone must not move the document.
 const actual=anchor.node.getBoundingClientRect().top-headerBottom(header);
 return Math.max(0,window.scrollY+actual-anchor.offset);
}
