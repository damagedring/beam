import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { activityDateLabel } from './activity-view.js';
import { physicalGrade } from './physical-count-model.js';

export function physicalReviewRow(row, {finished,node,l,sheets,conditionLabel,onCorrect,item}) {
  const container = node('div'), rowTitle = node('strong', [row.grade || l('등급 미확인', 'Grade not confirmed'), '× '+row.qty].join(' · '));
  container.className = 'physical-row';
  const product=node('span');product.className='physical-product-identity';
  product.innerHTML=productIdentityMarkup(item?.name,item?.brand,{fallback:row.sku||row.code,identifiers:{sku:row.sku,barcode:item?.barcode||row.code,barcodeLabel:l('상품 바코드','Barcode')}});
  container.append(product,rowTitle);
  if (finished) return container;
  const edit = node('details'), form = node('form');
  edit.append(node('summary', l('수정', 'Edit')), form);
  const field = (label, value, limit) => {
    const wrapper = node('label'), control = node('input');
    control.value = value; control.required = true; control.maxLength = limit; control.autocomplete = 'off';
    wrapper.append(node('span',label),control); form.append(wrapper); return control;
  };
  const sku = field('SKU', row.sku, 160), rowGrade = node('select'), gradeLabel = node('label');
  rowGrade.required = true;
  rowGrade.append(new Option(l('등급 선택','Select grade'), ''), ...sheets.map(sheet =>
    new Option([conditionLabel(sheet.condition),sheet.code].filter(Boolean).join(' · '),sheet.code)));
  rowGrade.value = row.grade;
  gradeLabel.append(node('span', l('제품 등급', 'Product grade')),rowGrade); form.append(gradeLabel);
  const qty = row.qty > 1 ? field(l('수정할 수량','Units to correct'), String(row.qty), 9) : null;
  if (qty) { qty.type = 'number'; qty.min = '1'; qty.max = String(row.qty); qty.step = '1'; }
  const apply = node('button', l('수정 저장', 'Save correction')); form.append(apply);
  form.onsubmit = e => {
    e.preventDefault();
    const nextSku = sku.value.trim(), nextGrade = physicalGrade(rowGrade.value);
    const amount = qty ? Number(qty.value) : 1;
    if (!nextSku || !nextGrade || !Number.isSafeInteger(amount) || amount < 1 || amount > row.qty) return;
    onCorrect(row.ids, {sku:nextSku,grade:nextGrade,qty:amount});
  };
  container.append(edit);
  return container;
}

export function physicalRecentRow(event,{document,item,l}) {
 const node=(tag,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;el.className=className;return el;};
 const row=node('tr','','sheet-row'),code=node('td','','sheet-code activity-code-pair');
 code.append(node('span',item.barcode||event.code,'primary-code'));
 if(event.sku&&event.sku!==(item.barcode||event.code))code.append(node('span',event.sku,'secondary-code'));
 const product=node('td','','sheet-name');product.innerHTML=productIdentityMarkup(item.name,item.brand,{fallback:event.sku||event.code,identifiers:{sku:event.sku,barcode:item.barcode||event.code,barcodeLabel:l('상품 바코드','Barcode')}});
 const quantity=node('td','','sheet-qty');quantity.append(node('b',String(event.qty)),node('small','EA'));
 const stamp=node('td','','sheet-time'),utc=Date.parse(event.at);
 if(Number.isFinite(utc)){
  const date=new Date(utc),lang=l('ko','en'),time=node('time');
  time.dateTime=date.toISOString();
  time.append(node('span',date.toLocaleTimeString(lang==='ko'?'ko-KR':'en-GB',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})),node('small',activityDateLabel(date,lang)));
  stamp.append(time);
 }
 const grade=node('td',event.grade||l('미확인','Unreviewed'),'sheet-status');
 grade.dataset.cellState=event.sku&&event.grade?'counted':'review';
 row.append(code,product,quantity,stamp,grade);return row;
}
