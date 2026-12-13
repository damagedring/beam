import { bindDiscrepancyDisclosure } from '../../components/inspection-console/discrepancy-disclosure.js';
import { productIdentityMarkup } from '../../components/product-identity/view.js';

export function attachReturnsDiscrepancy({element,comparison,unverified,isEnglish,tr,esc,uiData}) {
 const buttons=['missingDetails','excessDetails','outsideDetails'].map(element);
 const pane=element('discrepancyPopover'),print=element('productLabelTrigger'),list=element('discrepancyProducts');
 const closeButton=element('discrepancyClose'),title=element('discrepancyTitle');
 let lastMarkup=null;
 function previewRows(mode,rows){
  if(mode==='outside')return unverified(rows).map(entry=>({
   name:entry.name,brand:entry.brand,sku:entry.sku,barcode:entry.barcode,actual:entry.qty,expected:0,
   outsideStore:entry.outsideStore,status:entry.outsideStore?(isEnglish()?'Not on any store ASN':'매장 전체 ASN에 없음'):entry.held?'보류':isEnglish()?'Unverified barcode':'미확인 바코드',
  }));
  return rows.filter(row=>mode==='missing'?row.missing>0:!row.unregistered&&row.excess>0);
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
 function render(kind,rows=comparison()){
  const mode=kind==='short'?'missing':kind==='unknown'?'outside':kind;
  pane.dataset.mode=mode;
  title.textContent=mode==='outside'?(isEnglish()?'Unverified barcode':'미확인 바코드'):
   tr(mode==='missing'?'부족 상품':'초과 상품');
  const visible=previewRows(mode,rows);
  const markup=visible.length?visible.map(row=>rowMarkup(row,mode)).join(''):
   '<div class="discrepancy-empty">'+esc(tr('해당 상품이 없습니다.'))+'</div>';
  if(lastMarkup!==markup){list.innerHTML=markup;lastMarkup=markup;}
  print.hidden=mode!=='missing'||(visible.length<2&&!!pane.querySelector('[data-return-label]'))||!visible.length;
 }
 return bindDiscrepancyDisclosure({pane,buttons,closeButton,render,scanDock:element('scanform'),
  available:()=>pane.ownerDocument.body.dataset.beamView==='inspection',
  firstAction:()=>pane.querySelector('[data-return-label]')||(!print.hidden&&print)||closeButton,
  onClose:()=>{print.hidden=true;},
 });
}
