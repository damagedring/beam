const arrows = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

// The same short pull-away is used by carton stubs and Location receipts.
export function animateCartonTear(paper){
 if(!paper?.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return null;
 return paper.animate([
  {transform:'translateY(2px) rotate(.4deg)',opacity:1},
  {transform:'translateY(12px) rotate(2deg)',opacity:.15},
 ],{duration:150,easing:'cubic-bezier(.34,.05,.6,1)',fill:'forwards'});
}

export function createOutboundCartons({l,onChoose,onDispatch,isComplete,location=false}) {
 const make=(tag,cls='',text='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;};
 const root=make('section','outbound-cartons');
 const sheet=make('div','outbound-carton-sheet');
 const tools=make('div','outbound-cartons-tools');
 const dispatch=make('button','outbound-cartons-dispatch');
 const list=make('ul','outbound-cartons-list');
 const more=make('button','outbound-cartons-more');
 root.hidden=true;
 dispatch.type=more.type='button';tools.append(dispatch);tools.hidden=!onDispatch;
 sheet.append(tools,list,more);root.append(sheet);
 more.onclick=()=>{
  appendPage()?.focus({preventScroll:true});
  document.activeElement?.scrollIntoView({block:'nearest',inline:'nearest'});
 };
 let order=null,byKey=new Map(),keys=[],offset=0;
 let pulling=null;
 function open(key,slip){
  if(!key||!order?.boxes.has(key))return;
  const chosen=order;
  const enter=()=>{
   if(order!==chosen||root.closest('[hidden],[inert]'))return;
   onChoose(chosen,key);
  };
  if(pulling)return;
  const animation=animateCartonTear(slip);
  if(!animation){enter();return;}
  pulling=animation;
  animation.onfinish=()=>{if(pulling!==animation)return;pulling=null;animation.cancel();enter();};
  animation.oncancel=()=>{if(pulling===animation)pulling=null;};
 }
 dispatch.onclick=()=>{if(order)onDispatch?.(order);};
 list.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  if(e.key==='Enter'&&e.repeat){e.preventDefault();return;}
  const step=arrows[e.key];if(!step)return;
  const buttons=[...byKey.values()],at=buttons.indexOf(e.target);if(at<0)return;
  e.preventDefault();buttons[(at+step+buttons.length)%buttons.length].focus();
 };
 function update(next,receipt,cartonKeys){
  order=next;root.hidden=!order;
  if(pulling){const active=pulling;pulling=null;active.cancel();}
  if(!next)return;
  root.setAttribute('aria-label',l(location?'로케이션 영수증 ':'출고 주문 ',location?'Location receipt ':'Outbound order ')+(order.external||order.id));
  if(receipt)sheet.prepend(receipt);
  dispatch.textContent=l('출고 명세서','Shipment summary');
  keys=cartonKeys??[...order.boxes.keys()].filter(Boolean);
  list.setAttribute('aria-label',l('검수할 박스 라벨','Carton labels to inspect'));
  list.replaceChildren();byKey.clear();offset=0;
  more.textContent=l('박스 더 보기','Show more cartons');
  appendPage();
 }
 function appendPage(){
  const items=document.createDocumentFragment(),stop=location?Math.min(offset+24,keys.length):keys.length;
  let first;
  for(;offset<stop;offset++){
   const key=keys[offset],li=make('li'),b=make('button','outbound-carton'),top=make('span','outbound-carton-top');
   let qty=0;for(const row of order.boxes.get(key).values())qty+=row.expected;
   top.append(make('span','',String(offset+1).padStart(2,'0')),make('span','','↓'));
   b.type='button';
   const orderPrefix=(order.external||order.id)+' ';
   const label=!location&&key.startsWith(orderPrefix)?key.slice(orderPrefix.length):key;
   b.title=key;
   b.append(top,make('strong','',label),make('span','outbound-carton-quantity',qty.toLocaleString()+' EA'));
   b.onclick=()=>open(key,b);li.append(b);items.append(li);byKey.set(key,b);
   first??=b;
  }
  more.hidden=offset>=keys.length;
  list.append(items);
  refreshCompletionMarks();
  return first;
 }
 function refreshCompletionMarks(){
  for(const [key,b] of byKey){
   const done=isComplete(order,key),label=key+' · '+b.lastElementChild.textContent;
   b.firstElementChild.lastElementChild.textContent=done?'✓':'↓';
   b.setAttribute('aria-label',label+(done?' · '+l('완료','Complete'):''));
  }
 }
 function focus({box,first=false,scroll}={}){
  if(root.hidden)return;
  const previous=byKey.get(box)||(first?byKey.values().next().value:null);
  if(previous){previous.focus({preventScroll:true});if(scroll)previous.scrollIntoView({block:'nearest'});return true;}
  if(scroll)root.scrollIntoView({block:'nearest'});
 }
 return {root,update,focus,refreshCompletionMarks};
}
