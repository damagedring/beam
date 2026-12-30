import { filterComparisonRows } from '../../components/inspection-console/ledger-deck.js';

export function createInspectionView({ $, getState, getLanguage, setReceiptIds, enforceActiveMode, syncSearchMode, referenceFingerprintState,
 closeOrderInfo, syncAvailabilitySetting, endQuestPeek, closeDiscrepancyPreview, modeReceiptIds, isB2C,
 storeReceiptCandidates, workReceiptGate, receiptDisplay, closeReceiptList, syncStoreDisplay, drawWorkTabs,
 setMarkup, tr, setUI, receiptIdentityLabel, receiptBarcodeValue, drawOverviewTracking, rawRows,
 drawWorkUnverified, currentOrderComparison, sortProductRows, esc, productIdentityMarkup, uiData,
 pickingLocationLine, correctionEvents=()=>null }) {
let resultPage=0,resultPageKey='',comparisonRows=[];
function drawWorkspaceContext(){
 enforceActiveMode();syncSearchMode();referenceFingerprintState();
 const hasCustomerNames=!!Object.keys(getState().customerNames||{}).length;
 const button=$('save');
 button.title=hasCustomerNames
  ?(getLanguage()==='en'?'Save work file, including customer names':'작업파일 저장 · 고객명 포함')
  :(getLanguage()==='en'?'Save work file':'작업파일 저장');
 button.title+=(getLanguage()==='en'?' · Up to 50 MB':' · 최대 50MB');
 button.setAttribute('aria-label',button.title);
 closeOrderInfo();syncAvailabilitySetting();endQuestPeek();
 if($('receiptBarcodeDialog')?.open)$('receiptBarcodeDialog').close();
 closeDiscrepancyPreview();$('confirmationText').value='';$('copyConfirmation').disabled=true;
 const receipts=modeReceiptIds();
 const activeId=getState().receipt;
 const candidates=!isB2C()&&getState().store?.trim()?storeReceiptCandidates():receipts;
 const allowsReceipt=workReceiptGate();
 const available=candidates.filter(allowsReceipt);
 // Scoped browser recovery omits store/address details. Keep the already selected,
 // mode-eligible ASN available without opening up any other store's orders.
 if(activeId&&!available.includes(activeId)&&allowsReceipt(activeId))available.unshift(activeId);
 setReceiptIds(available);
 const selected=!!activeId;
 $('receipt').value=receiptDisplay(getState().receipt);$('receipt').setAttribute('aria-invalid','false');
 closeReceiptList();syncStoreDisplay();drawWorkTabs();
 $('print').disabled=$('reset').disabled=!selected;
 $('barcode').disabled=$('scanbutton').disabled=!receipts.length;
 const sources=['반품 예정 자료','위치 자료','상품 자료'];
 setMarkup('sources',['raw','loc','sku'].map((key,i)=>`<div class="source"><span>${tr(sources[i])}</span><span>${getState().data[key].length.toLocaleString()} ${tr('행')}</span></div>`).join(''));
 setUI('subtitle',selected?'바코드를 입력하면 실물 수량이 1개씩 쌓입니다.':'기준 데이터를 넣고 ASN을 선택하면 검수를 시작합니다.',false,false);
 $('externalRef').textContent=receiptIdentityLabel(getState().receipt);
 $('selectedInternalLabel').textContent=getLanguage()==='en'?'External order ID':'외부 주문 번호';
 const external=$('selectedExternalKey');
 external.hidden=!selected;
 external.textContent=selected&&!receiptDisplay(getState().receipt)?(getLanguage()==='en'?'External order number missing or ambiguous':'외부 주문 번호를 확인하세요.'): '';
 $('receiptBarcode').disabled=!receiptBarcodeValue();
 const raw=rawRows(getState().receipt);
 drawOverviewTracking(raw);
}
function drawInspectionTotals(rows){
 const totals={expected:0,actual:0,missing:0,excess:0,matched:0,matchedTypes:0,types:0};
 for(const r of rows){
  totals.expected+=r.expected;totals.actual+=r.actual;totals.missing+=r.missing;
  if(r.unregistered)continue;
  totals.excess+=r.excess;
  if(r.expected<=0)continue;
  totals.types++;
  if(r.status==='일치'&&!r.unresolved){totals.matched+=r.actual;totals.matchedTypes++;}
 }
 for(const key of ['expected','actual','missing','excess'])$(key).textContent=totals[key].toLocaleString();
 $('returnExceptionStack').toggleAttribute('data-scan-started',totals.actual>0);
 $('normal').textContent=totals.matched.toLocaleString();
 $('normalTypes').textContent=tr('정상 확인')+' '+totals.matchedTypes.toLocaleString()+' SKU';
 $('normalTypes').title=totals.matchedTypes+' / '+totals.types+' SKU';
 $('normalUnit').textContent='EA';
 let unknown;
 if(correctionEvents()){
  unknown=rows.filter(row=>row.unregistered).reduce((sum,row)=>sum+row.actual,0);
  $('unregistered').textContent=unknown.toLocaleString();
  $('outsideDetails').removeAttribute('data-store-unregistered');
  const info=(getLanguage()==='en'?'Unverified barcode ':'미확인 바코드 ')+unknown+' EA';
  $('outsideDetails').setAttribute('aria-label',info);
 }else unknown=drawWorkUnverified();
 const outside=$('returnUnverifiedCount');
 outside.hidden=!(unknown>0);
 const text=outside.hidden?'':(getLanguage()==='en'?'Unverified ':'미확인 ')+unknown.toLocaleString()+' EA';
 if(outside.textContent!==text)outside.textContent=text;
 for(const id of ['normal','unregistered','expected','actual','missing','excess'])$(id).classList.toggle('quiet',$(id).textContent==='0');
}
function drawComparison(rows){
 const filter=$('filter').value;
 const comparison=correctionEvents()?rows:currentOrderComparison(rows);
 const filtered=filterComparisonRows(comparison,filter,row=>row.status==='일치');
 const pageKey=getState().receipt+'|'+filter;
 if(resultPageKey!==pageKey){resultPage=0;resultPageKey=pageKey;}
 resultPage=Math.min(resultPage,Math.max(0,Math.ceil(filtered.length/200)-1));
 $('resultPager').hidden=filtered.length<=200;
 $('resultPrev').disabled=resultPage===0;$('resultNext').disabled=(resultPage+1)*200>=filtered.length;
 $('resultPageLabel').textContent=(filtered.length?(resultPage*200+1)+'–'+Math.min(filtered.length,(resultPage+1)*200):'0')+' / '+filtered.length;
 const visible=$('results').open?sortProductRows(filtered).slice(resultPage*200,(resultPage+1)*200):[];
 const body=$('rows'),markup=visible.map(r=>{
  const status=r.outsideStore?(getLanguage()==='en'?'Not on any store ASN':'매장 전체 ASN에 없음'):r.status==='예정 외'?(getLanguage()==='en'?'Not on this ASN':'현재 ASN에 없음'):tr(r.status);
  const tone=r.status==='일치'?'accepted':r.status==='초과'?'excess':'warning';
  const held=r.heldDisplay?'<small class="comparison-held">'+esc(getLanguage()==='en'?'Includes held input':'보류 입력 포함')+'</small>':'';
  const delta=r.actual-r.expected, labels=getLanguage()==='en'?['Expected','Counted','Delta']:['예정','실물','차이'];
  const deltaTone=r.status==='초과'?'over':r.status==='부족'?'short':'';
  return `<tr${r.outsideStore?' data-store-unregistered':''}${deltaTone?' data-results-delta="'+deltaTone+'"':''}${r.actual>0?' data-results-scanned':''}><td class="mono comparison-code">${esc(r.barcode)}<div class="small">${esc(r.sku)}</div></td><td class="name">${productIdentityMarkup(uiData(r.name),r.conflict?null:r.brand,{identifiers:{sku:r.sku,barcode:r.barcode,barcodeLabel:getLanguage()==='en'?'Barcode':'상품 바코드'}})}${pickingLocationLine(r)}</td>${['expected','actual'].map((k,i)=>`<td class="num" data-comparison-label="${labels[i]}">${r[k].toLocaleString()}</td>`).join('')}<td class="num" data-comparison-label="${labels[2]}"><span class="results-delta">${delta>0?'+':''}${delta.toLocaleString()}</span></td><td class="status-cell comparison-status" data-comparison-status="${tone}"${r.outsideStore?' title="'+esc(status)+'" aria-label="'+esc(status)+'"':''}>${r.outsideStore?'<span class="store-unregistered-mark" aria-hidden="true">?</span>':'<span>'+esc(status)+'</span>'}${held}</td></tr>`;
 });
 // Parse only changed result rows instead of replacing every visible product.
 const next=[];for(const [i,html] of markup.entries()){
  const current=comparisonRows[i];
  if(current?.html===html&&current.row.parentElement===body){next.push(current);continue;}
  const template=body.ownerDocument.createElement('template');template.innerHTML='<table><tbody>'+html+'</tbody></table>';
  next.push({html,row:template.content.querySelector('tr')});
 }
 next.forEach(({row},i)=>{const current=body.children[i];if(current!==row){if(current)current.replaceWith(row);else body.append(row);}});
 while(body.children.length>next.length)body.lastElementChild.remove();comparisonRows=next;
 $('empty').style.display=filtered.length?'none':'block';
 setUI('empty',getState().receipt?'<strong>이 조건에 해당하는 항목이 없습니다.</strong>전체 필터에서 다시 확인하세요.':'<strong>검수할 ASN을 기다리고 있어요.</strong>설정에서 기준 데이터를 불러와 주세요.',true,false);
 return comparison;
}

return {drawWorkspaceContext, drawInspectionTotals, drawComparison,
 resetPage(){resultPage=0;}, previousPage(){resultPage=Math.max(0,resultPage-1);}, nextPage(){resultPage++;}};
}
