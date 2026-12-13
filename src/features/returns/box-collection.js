import {createScannerBurst} from '../../domain/scanner-input.js';

export function createReturnBoxCollection({$,document,l,choices,decision,acknowledge,focus,flash}){
 const browser=document.defaultView,card=$('returnBoxCollection'),entry=$('returnBoxScan'),launcher=$('launchReturnBoxCollection');
 const picker=$('returnBoxChoice'),start=$('returnBoxStart'),finish=$('returnBoxFinish'),status=$('returnBoxFeedback');
 let session=null,picking=null,error=false;
 const motions=new Set(),burst=createScannerBurst();
 const viewport=browser?.visualViewport;
 function syncViewport(){
  if(!card.open||!viewport)return;
  const bare=Math.abs(viewport.scale-1)<.02;
  card.style.setProperty('--collection-visible-top',bare?viewport.offsetTop+'px':'');
  card.style.setProperty('--collection-visible-height',bare?viewport.height+'px':'');
 }
 function show(){
  card.showModal();syncViewport();launcher.disabled=true;
  viewport?.addEventListener('resize',syncViewport);
  viewport?.addEventListener('scroll',syncViewport);
 }
 const active=()=>Boolean(session||picking);
 function labels(){
  $('returnBoxCount').textContent=session?session.count+' / '+session.product.actual:'';
  const full=session&&session.count===session.product.actual;
  finish.disabled=!full;
  $('returnBoxTarget').textContent=session?l('실물 '+session.product.actual+'개 모두','All '+session.product.actual+' physically counted units'):'';
  if(!error&&session)status.textContent=full?l('전량 모았어요. 완료를 눌러 주세요.','All units collected. Choose Done.'):
   l('같은 상품을 하나씩 다시 스캔하세요.','Scan each unit of this product again.');
 }
 function updateError(next,text=''){
  error=next;
  if(next){entry.setAttribute('aria-invalid','true');flash(true);}
  else {entry.removeAttribute('aria-invalid');flash(false);}
  if(text)status.textContent=text;
 }
 function stop(restoreFocus=false){
  if(!active())return;
  session=null;picking=null;card.dataset.phase='';
  if(card.open)card.close();
  viewport?.removeEventListener('resize',syncViewport);
  viewport?.removeEventListener('scroll',syncViewport);
  for(const token of motions)token.remove();
  motions.clear();burst.clear();launcher.disabled=false;
  entry.value='';flash(false);entry.removeAttribute('aria-invalid');
  status.textContent='';error=false;
  if(restoreFocus)focus();
 }
 function begin(product,current){
  if(!product||!current())return stop();
  session={product,current,count:0,used:new Set()};
  picking=null;card.dataset.phase='collect';
  $('returnBoxProduct').textContent=product.name; $('returnBoxCode').textContent=product.sku||product.barcode;
  $('returnBoxBrand').textContent=product.brand||'';picker.hidden=true;start.hidden=true;
  $('returnBoxBasin').hidden=false;entry.value='';
  updateError(false);labels();entry.focus({preventScroll:true});
 }
 function open(){
  if(active()||$('barcode').disabled||document.querySelector('dialog[open]'))return;
  const items=choices();if(!items.length)return;
  const current=decision();
  if(items.length===1){
   show();begin(items[0],current);return;
  }
  picking={items,current};card.dataset.phase='choose';$('returnBoxBasin').hidden=true;
  picker.replaceChildren(...items.map(({name,sku,barcode,actual},i)=>{
   const option=document.createElement('option');option.value=String(i);
   option.textContent=[name,sku||barcode,actual+' EA'].filter(Boolean).join(' · ');
   return option;
  }));
  picker.hidden=false;start.hidden=false;show();picker.focus({preventScroll:true});
 }
 function animate(){
  if(browser.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const {product,used}=session;
  const rectVisible=rect=>rect.width>0&&rect.height>0&&rect.top>=0&&rect.top<browser.innerHeight&&rect.bottom>0;
  const rows=[...$('scanActivity').querySelectorAll('[data-return-scan-event]')].filter(row=>product.eventIds.has(row.dataset.returnScanEvent)&&rectVisible(row.getBoundingClientRect()));
  const row=rows.find(row=>!used.has(row.dataset.returnScanEvent))??rows.at(-1);
  if(!row)return;
  const source=row.querySelector('.sheet-name')??row,destination=$('returnBoxCounter');
  const from=source.getBoundingClientRect(),to=destination.getBoundingClientRect();
  if(!rectVisible(to))return;
  used.add(row.dataset.returnScanEvent);
  const token=document.createElement('div');
  token.className='return-box-flying-token';token.setAttribute('aria-hidden','true');token.textContent=(product.sku||product.barcode)+'  +1 EA';
  card.append(token);motions.add(token);
  const w=token.offsetWidth,h=token.offsetHeight;
  const startX=Math.min(Math.max(8,from.left+4),browser.innerWidth-w-8),startY=from.top+(from.height-h)/2;
  const endX=to.left+(to.width-w)/2,endY=to.top+(to.height-h)/2;
  const transform=(step,lift,scale)=>'translate('+ (startX+(endX-startX)*step)+'px,'+(startY+(endY-startY)*step-lift)+'px) scale('+scale+')';
  const motion=token.animate([
   {transform:transform(0,0,1),opacity:0},{offset:.14,transform:transform(.04,4,1),opacity:1},
   {offset:.55,transform:transform(.62,18,.86),opacity:1},{transform:transform(1,0,.62),opacity:0},
  ],{duration:390,easing:'cubic-bezier(.24,.64,.26,1)'});
  motion.finished.catch(()=>{}).finally(()=>{motions.delete(token);token.remove();});
 }
 function consume(value){
  if(!session)return picking?false:null;
  if(!session.current()){stop();return false;}
  const {product}=session;
  if(!product.codes.has(value)){
   updateError(true,l('지금 모으는 상품이 아니에요.','This is not the product you are collecting.'));return false;
  }
  if(session.count>=product.actual){
   updateError(true,l('이미 실물 전량을 모았어요.','All counted units have already been collected.'));return false;
  }
  updateError(false);session.count++;animate();labels();return true;
 }
 function sync(products){
  if(session&&!session.current()||picking&&!picking.current())stop();
  launcher.hidden=!products.length;launcher.disabled=active();
  if(session)labels();
 }
 launcher.onclick=open;
 start.onclick=()=>{if(picking?.current())begin(picking.items[Number(picker.value)],picking.current);else stop();};
 $('returnBoxClose').onclick=()=>stop(true);
 finish.onclick=()=>{
  if(!session?.current()||session.count!==session.product.actual)return;
  const {product}=session;
  stop(true);acknowledge(product);
 };
 card.addEventListener('cancel',event=>{event.preventDefault();stop(true);});
 card.addEventListener('close',()=>{if(!card.open&&active())stop(true);});
 const form=$('returnBoxScanForm');
 form.onsubmit=event=>{
  event.preventDefault();
  const value=entry.value.trim();entry.value='';
  if(value&&session)consume(value);
  if(session)entry.focus({preventScroll:true});
 };
 entry.addEventListener('input',()=>{if(session&&error){updateError(false);labels();}});
 function protectKeys(event){
  if(!active()||!card.open||!card.contains(event.target))return;
  if(event.target===entry){
   if(event.type==='keydown'&&event.key==='Enter'&&(event.repeat||event.isComposing))event.preventDefault();
   return;
  }
  const button=event.target.closest('button'),unmodified=!(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey);
  const scan=session&&unmodified&&event.type==='keydown'&&!event.isComposing&&!event.repeat
    ?burst.consume(event.key,browser.performance.now()):'';
  if(scan){event.preventDefault();event.stopImmediatePropagation();consume(scan);if(session)entry.focus({preventScroll:true});return;}
  if(button&&(event.key==='Enter'||event.key===' ')){
   // Only pointer or the established deliberate Ctrl+Enter shortcut can activate an action.
   event.preventDefault();event.stopImmediatePropagation();
   if(event.type==='keydown'&&event.key==='Enter'&&event.ctrlKey&&!event.repeat&&!event.isComposing&&
    !event.altKey&&!event.metaKey&&!event.shiftKey&&!button.disabled)button.click();
  }
 }
 for(const id of ['returnBoxStart','returnBoxClose','returnBoxFinish'])$(id).setAttribute('aria-keyshortcuts','Control+Enter');
 document.addEventListener('keydown',protectKeys,true);
 document.addEventListener('keyup',protectKeys,true);
 return {active,stop,sync};
}
