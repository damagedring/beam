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

export function physicalComparisonText(result,l) {
 if(result.kind==='unknown')return l('미확인 바코드','Unverified barcode');
 if(result.kind==='unexpected')return l('예정 외 상품','Not in reference');
 if(result.kind==='review')return l('기준 수량 미확인','Reference quantity unknown');
 if(result.kind==='complete')return l('수량 일치','Quantity matched');
 if(result.kind==='excess')return l('초과 ','Excess ')+(result.actual-result.expected).toLocaleString()+' EA';
 return l('남은 수량 ','Remaining ')+(result.expected-result.actual).toLocaleString()+' EA';
}

export function physicalRecentRow(event,{document,item,l,comparison}) {
 const node=(tag,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;el.className=className;return el;};
 const row=node('tr','','sheet-row');
 row.dataset.sequenceRow='';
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
 if(!event.sku){grade.textContent='?';grade.setAttribute('aria-label',l('미확인 바코드','Unverified barcode'));}
 grade.dataset.cellState=!event.sku?'unknown':event.grade?'counted':'review';
 if(comparison){
  const {kind,actual,expected}=comparison;
  const ratio=expected==null?'':actual.toLocaleString()+' / '+expected.toLocaleString();
  const state=physicalComparisonText(comparison,l), description=[state,ratio?ratio+' EA':'',event.grade].filter(Boolean).join(' · ');
  grade.dataset.cellState=kind==='unexpected'?'unknown':kind;
  grade.dataset.referenceState=kind;
  const short=kind==='unknown'?'?':kind==='unexpected'?l('예정 외','Unplanned'):l('수량 미정','Qty unknown');
  grade.replaceChildren(node('span',ratio||short,'physical-reference-ratio'));
  grade.setAttribute('aria-label',description);
  grade.title=description;
 }
 row.append(product,quantity,stamp,grade);return row;
}

// Read-only recent events are reusable only when every rendered fact matches.
// The correction editor has a separate lifecycle and still renders from its
// current evidence, rather than retaining event-bound edit callbacks.
export function createPhysicalRecentPainter(body){
 let retained=new Map();
 return (events,context)=>{
  if(events.some(event=>!event.id)||new Set(events.map(event=>event.id)).size!==events.length){
   body.replaceChildren(...events.map(event=>physicalRecentRow(event,context(event))));retained.clear();return;
  }
  const next=new Map();let before=body.firstElementChild;
  for(const event of events){
   const {document,item,l,comparison}=context(event);
   const signature=JSON.stringify([event.code,event.sku,event.grade,event.qty,event.at,item.name,item.brand,item.barcode,l('ko','en'),comparison?.kind,comparison?.actual,comparison?.expected]);
   const key=event.id,prior=retained.get(key);
   const row=prior?.signature===signature&&prior.row.parentElement===body?prior.row:physicalRecentRow(event,{document,item,l,comparison});
   if(row!==before)body.insertBefore(row,before);before=row.nextElementSibling;
   next.set(key,{signature,row});
  }
  const keep=new Set([...next.values()].map(entry=>entry.row));
  for(const row of [...body.children])if(!keep.has(row))row.remove();retained=next;
 };
}
