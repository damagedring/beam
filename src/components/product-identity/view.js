import { scannedProductLabel } from '../../domain/product-identity.js';

// Product titles and badges in receipts, inspection lists and reports use one rule.
export function productIdentityMarkup(name,brand,{fallback='—',identifiers}={}){
 const item=scannedProductLabel(name,brand);
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const badge=item.brand?'<span class="scan-brand-badge product-brand-inline">'+escape(item.brand)+'</span>':'';
 const title='<span class="product-name-inline">'+escape(item.name||fallback)+'</span>';
 if(!identifiers)return badge+title;
 const {sku,barcode,barcodeLabel='Barcode'}=identifiers;
 const code=(label,value,kind)=>value
  ? '<span role="button" tabindex="0" class="inspection-product-code product-copy-code" data-copy-product-code="'+kind+
    '" data-copy-value="'+escape(value)+'" title="'+escape(label+': '+value)+'"><span class="beam-sr">'+escape(label)+': </span>'+(kind==='barcode'?'<span class="product-copy-value">'+escape(value)+'</span>':escape(value))+'</span>'
  : '';
 const meta=badge+code('SKU',sku,'sku')+code(barcodeLabel,barcode,'barcode');
 return '<span class="inspection-product-identity">'+(meta?'<span class="inspection-product-meta">'+meta+'</span>':'')+title+'</span>';
}

export function paintScanIdentity({name,badge,sku,barcode}, item, {barcodeLabel,fallback=''}) {
 const label=scannedProductLabel(item?.name,item?.brand);
 badge.hidden=!label.brand;
 badge.textContent=label.brand;
 name.textContent=item ? label.name||fallback : '';
 paintScanCodes({sku,barcode},item,barcodeLabel);
}

export function paintScanCodes({sku,barcode},item,barcodeLabel='Barcode'){
 for(const [node,label,value] of [[sku,'SKU',item?.sku],[barcode,barcodeLabel,item?.barcode]]){
  if (node.dataset.copyValue !== (value ? String(value) : undefined)) delete node.dataset.copyConfirmed;
  if (node === barcode && value) {
   const displayed = node.ownerDocument.createElement('span');
   displayed.className = 'product-copy-value';
   displayed.textContent = value;
   node.replaceChildren(displayed);
  } else node.textContent=value||'';
  if(value){
   node.title=label+': '+value;node.setAttribute('aria-label',node.title);
   node.tabIndex=0;node.dataset.copyValue=value;
  }else{
   node.removeAttribute('title');node.removeAttribute('aria-label');node.removeAttribute('tabindex');
   delete node.dataset.copyValue;
  }
 }
}
