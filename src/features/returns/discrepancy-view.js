import { productIdentityMarkup } from '../../components/product-identity/view.js';

export function attachReturnsDiscrepancy({element,window,comparison,unverified,isEnglish,tr,esc,uiData}) {
 const modes=['missing','excess','outside'];
 const panel=element('discrepancyPopover'),print=element('productLabelTrigger');
 let active='',pinned=false,timer=null,restoringFocus=false;

 function close(returnFocus=false){
  const button=active&&element(active+'Details');
  clearTimeout(timer);
  active='';pinned=false;panel.classList.add('hidden');print.hidden=true;
  for(const mode of modes)element(mode+'Details').setAttribute('aria-expanded','false');
  if(returnFocus&&button){
   restoringFocus=true;
   button.focus();
   restoringFocus=false;
  }
 }
 function previewRows(mode){
  if(mode==='outside')return unverified().map(entry=>({
   name:entry.name,brand:entry.brand,sku:entry.sku,barcode:entry.barcode,actual:entry.qty,expected:0,
   outsideStore:entry.outsideStore,status:entry.outsideStore?(isEnglish()?'Not on any store ASN':'매장 전체 ASN에 없음'):entry.held?'보류':isEnglish()?'Unverified barcode':'미확인 바코드',
  }));
  return comparison().filter(row=>mode==='missing'?row.missing>0:!row.unregistered&&row.excess>0);
 }
 function rowMarkup(row,mode){
  const delta=row.actual-row.expected;
  const status=row.status==='예정 외'?(isEnglish()?'Not on this ASN':'현재 ASN에 없음'):tr(row.status);
  const details=[row.sku&&'SKU '+row.sku,row.barcode&&'Barcode '+row.barcode,status].filter(Boolean).join(' · ');
  const label=isEnglish()?'Print label for '+uiData(row.name):uiData(row.name)+' 라벨 출력';
  const printAction=mode==='missing'&&row.key&&row.barcode&&!row.conflict&&!row.unresolved?
   '<button type="button" class="discrepancy-label" data-return-label="'+esc(row.key)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" aria-haspopup="dialog" aria-controls="productLabelDialog"><svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#beam-glyph-barcode"/></svg></button>':'';
  return '<div class="discrepancy-product"'+(row.outsideStore?' data-store-unregistered':'')+'><div class="discrepancy-product-head"><span>'+productIdentityMarkup(uiData(row.name),row.conflict?null:row.brand)+'</span>'+printAction+'</div>'+
   '<b>'+(delta>0?'+':'')+delta+'</b><small>'+esc(details)+'</small></div>';
 }
 function show(mode,pin=false){
  clearTimeout(timer);
  active=mode;pinned=pin;panel.dataset.mode=mode;
  const button=element(mode+'Details'),rows=previewRows(mode);
  element('discrepancyTitle').textContent=mode==='outside'?(isEnglish()?'Unverified barcode':'미확인 바코드'):
   tr(mode==='missing'?'부족 상품':'초과 상품');
  element('discrepancyProducts').innerHTML=rows.length?rows.map(row=>rowMarkup(row,mode)).join(''):
   '<div class="discrepancy-empty">'+esc(tr('해당 상품이 없습니다.'))+'</div>';
  for(const key of modes)element(key+'Details').setAttribute('aria-expanded',String(key===mode));
  print.hidden=mode!=='missing'||(rows.length<2&&!!panel.querySelector('[data-return-label]'))||!rows.length;
  panel.classList.remove('hidden');
  const rect=button.getBoundingClientRect();
  const width=Math.min(400,window.innerWidth-24),height=Math.min(panel.offsetHeight||220,340,window.innerHeight-24);
  const below=rect.bottom+8;
  panel.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+'px';
  panel.style.top=Math.max(12,below+height<=window.innerHeight?below:rect.top-height-8)+'px';
 }
 function scheduleClose(){
  if(!pinned&&!element('productLabelDialog').open){clearTimeout(timer);timer=setTimeout(close,180);}
 }
 for(const mode of modes){
  const button=element(mode+'Details');
  button.onmouseenter=()=>{if(!pinned)show(mode);};
  button.onmouseleave=scheduleClose;
  button.onfocus=()=>{if(!restoringFocus)show(mode);};
  button.onclick=event=>{if(active===mode&&pinned)close();else{show(mode,true);if(event.detail===0)(panel.querySelector('[data-return-label]')||(!print.hidden&&print)||element('discrepancyClose')).focus();}};
  button.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();close();}};
  button.onblur=event=>{if(!event.relatedTarget?.closest?.('#discrepancyPopover'))scheduleClose();};
 }
 panel.onmouseenter=()=>clearTimeout(timer);
 panel.onmouseleave=scheduleClose;
 panel.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();close(true);}};
 element('discrepancyClose').onclick=()=>close(true);
 window.addEventListener('resize',()=>close());
 return close;
}
