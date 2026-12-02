export function attachReturnsSelection({ $, document, window, Engine, assignReceipt, audit, changed, customerLookupKey, draw, esc,
 focusBeamInput, isB2C, getLanguage, setLastBarcode, looksLikeTracking, matchesStore, modeReceiptIds,
 notice, getOrderSearchCache, setOrderSearchCache, rawRows, getReceiptIds, releaseBatch, resolvedStoreName,
 selectCustomerOrder, setSearchMode, getState, storeReceiptCandidates, syncStoreDisplay, tr,
 trackingNotFound, trackingOrders, uiIndex, workContextWarning, workHasEntries, workReceiptGate }) {
function commitReceipt(id){if(id&&!getReceiptIds().includes(id)){notice(tr('목록에서 ASN을 선택해 주세요.'),'warning');return;}if(id){if(!(isB2C()?selectCustomerOrder(id):assignReceipt(id)))draw();}else{releaseBatch();draw();}closeReceiptList();}
let receiptIndex=-1,receiptPageStart=0;
function receiptDisplay(id){const values=uiIndex().external.get(id)||[];return values.length===1?values[0]:'';}
function resolveReceiptDraft(value){const q=value.trim();if(!q)return '';const ix=uiIndex(),ids=getReceiptIds(),allowed=new Set(ids),matches=[...(ix.orderExact.get(q)||[])].filter(id=>allowed.has(id));return matches.length===1?matches[0]:'';}
function receiptOptions(){
 const customerQuery=isB2C()?$('customerQuery').value.trim():'';
 if(customerQuery){
  const matches=trackingOrders(customerQuery);if(matches.length)return matches;
  const name=customerLookupKey(customerQuery),allow=workReceiptGate(),{orderSearch}=uiIndex();
  return modeReceiptIds().filter(id=>allow(id)&&orderSearch.get(id)?.nameKeys.some(value=>value.includes(name)));
 }
 const entered=$('receipt').value,q=entered===receiptDisplay(getState().receipt)?'':entered.trim().toLowerCase(),nameQ=customerLookupKey(q),ix=uiIndex(),ids=getReceiptIds();
 if(getOrderSearchCache()?.ix===ix&&getOrderSearchCache().ids===ids&&getOrderSearchCache().q===q)return getOrderSearchCache().result;
 const result=!q?ids:ids.filter(id=>{const entry=ix.orderSearch.get(id);return entry&&(entry.numberKeys.some(v=>v.includes(q))||isB2C()&&entry.nameKeys.some(v=>v.includes(nameQ)));});
 setOrderSearchCache({ix,ids,q,result});return result;
}
function orderCustomerLabel(id){if(!isB2C())return '';const names=uiIndex().orderSearch.get(id)?.names||[];if(!names.length)return '';const label=getLanguage()==='en'?'Customer: ':'고객명: ',extra=names.length>3?(getLanguage()==='en'?' · '+(names.length-3)+' more':' · 외 '+(names.length-3)+'개'):'';return label+names.slice(0,3).join(' / ')+extra+(names.length>1?(getLanguage()==='en'?' · Multiple name values':' · 복수 표기 · 확인 필요'):'');}
function receiptIdentityLabel(id){const external=uiIndex().external.get(id)||[];return 'External order ID · '+(external.join(' / ')||'—')+' | Order ID · '+(id||'—');}
function receiptExpectedLabel(id){const expected=uiIndex().orderSearch.get(id)?.expected??0;return Number.isSafeInteger(expected)&&expected>=0?tr('예정')+' '+expected.toLocaleString()+' EA':tr('예정 수량 확인 필요');}
function positionReceiptList(){const r=(isB2C()&&($('customerQuery').value||document.activeElement===$('customerQuery'))?$('customerQuery'):$('receipt')).getBoundingClientRect(),width=Math.min(440,Math.max(220,window.innerWidth-24));Object.assign($('receiptList').style,{position:'fixed',left:Math.max(12,Math.min(r.left,window.innerWidth-width-12))+'px',top:(r.bottom+4)+'px',width:width+'px',maxHeight:Math.max(80,Math.min(220,window.innerHeight-r.bottom-16))+'px'});}
function renderReceiptList(){positionReceiptList();if(getState().receiptLocked){closeReceiptList();return;}const opts=receiptOptions();if(receiptIndex>=0&&(receiptIndex<receiptPageStart||receiptIndex>=receiptPageStart+160))receiptPageStart=Math.floor(receiptIndex/160)*160;receiptPageStart=Math.min(receiptPageStart,Math.max(0,Math.floor((opts.length-1)/160)*160));const windowStart=receiptPageStart;$('receiptList').innerHTML=opts.slice(windowStart,windowStart+160).map((id,offset)=>({id,i:windowStart+offset})).map(({id,i})=>`<div role="option" id="asn-option-${i}" aria-selected="${i===receiptIndex}" data-index="${i}" data-receipt="${esc(id)}"><span class="asn-option-id">${esc(receiptIdentityLabel(id))}${orderCustomerLabel(id)?`<br><bdi dir="auto" class="small">${esc(orderCustomerLabel(id))}</bdi>`:''}</span><span class="asn-option-quantity">${esc(receiptExpectedLabel(id))}</span></div>`).join('')||'<div class="store-empty" role="status">'+esc(tr(storeReceiptCandidates().length?'검색과 일치하는 ASN이 없습니다.':'이 매장의 ASN이 없습니다.'))+'</div>';if(opts.length>160)$('receiptList').insertAdjacentHTML('beforeend','<div class="receipt-pages"><button type="button" tabindex="-1" data-receipt-page="-1" '+(windowStart===0?'disabled':'')+'>'+esc(tr('이전'))+'</button><span role="status">'+(windowStart+1)+'–'+Math.min(opts.length,windowStart+160)+' / '+opts.length+'</span><button type="button" tabindex="-1" data-receipt-page="1" '+(windowStart+160>=opts.length?'disabled':'')+'>'+esc(tr('다음'))+'</button></div>');$('receiptList').classList.toggle('hidden',false);$('receipt').setAttribute?.('aria-expanded','true');if($('receiptToggle').getAttribute('aria-haspopup')!=='dialog')$('receiptToggle').setAttribute('aria-expanded','true');if(receiptIndex>=0)$('receipt').setAttribute?.('aria-activedescendant','asn-option-'+receiptIndex);else $('receipt').removeAttribute?.('aria-activedescendant');if(receiptIndex>=0)$('asn-option-'+receiptIndex)?.scrollIntoView?.({block:'nearest'});}
function closeReceiptList(){$('customerQuery').setAttribute('aria-expanded','false');$('customerQuery').removeAttribute('aria-activedescendant');$('receiptList').classList.toggle('hidden',true);$('receipt').setAttribute?.('aria-expanded','false');if($('receiptToggle').getAttribute('aria-haspopup')!=='dialog')$('receiptToggle').setAttribute('aria-expanded','false');$('receipt').removeAttribute?.('aria-activedescendant');receiptIndex=-1;receiptPageStart=0;$('receipt').hidden=!!getState().receipt;}
let receiptComposing=false;$('receipt').oncompositionstart=()=>{receiptComposing=true;};$('receipt').oncompositionend=()=>{receiptComposing=false;receiptIndex=-1;receiptPageStart=0;renderReceiptList();};$('receipt').onclick=()=>renderReceiptList();$('receipt').oninput=()=>{if(receiptComposing)return;$('customerQuery').value='';receiptIndex=-1;receiptPageStart=0;renderReceiptList();};$('receipt').onfocus=()=>{receiptIndex=-1;renderReceiptList();};
$('receipt').onkeydown=e=>{if(e.isComposing||receiptComposing)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=receiptOptions().length;receiptIndex=n?(receiptIndex<0?(e.key==='ArrowDown'?0:n-1):(receiptIndex+(e.key==='ArrowDown'?1:-1)+n)%n):-1;renderReceiptList();}else if(e.key==='Enter'){e.preventDefault();const opts=receiptOptions();const draft=$('receipt').value.trim();const id=receiptIndex>=0?opts[receiptIndex]:draft===receiptDisplay(getState().receipt)&&getState().receipt?getState().receipt:resolveReceiptDraft(draft)||(!draft&&opts.length===1?opts[0]:'');if(id)commitReceipt(id);else renderReceiptList();}else if(e.key==='Escape'){e.preventDefault();$('receipt').value=receiptDisplay(getState().receipt);$('receipt').setAttribute('aria-invalid','false');if(getState().receipt)$('receiptToggle').focus({preventScroll:true});closeReceiptList();}};
$('receiptList').onmousedown=e=>{if(e.target.closest?.('[data-receipt-page]')){e.preventDefault();return;}const option=e.target.closest?.('[data-index]');if(!option||$('receiptList').classList.contains('hidden'))return;e.preventDefault();const id=option.dataset.receipt||receiptOptions()[Number(option.dataset.index)];if(id)commitReceipt(id);};$('receiptList').onpointerdown=$('receiptList').onmousedown;
$('receipt').onblur=()=>{if(receiptComposing){receiptComposing=false;closeReceiptList();return;}closeReceiptList();const draft=$('receipt').value.trim();if(draft!==receiptDisplay(getState().receipt)){const resolved=resolveReceiptDraft(draft);if(resolved)commitReceipt(resolved);else{ $('receipt').setAttribute('aria-invalid','true');notice('목록에서 ASN을 선택해 주세요.','warning');}}};
$('receiptList').onclick=e=>{const page=e.target.closest?.('[data-receipt-page]');if(page){e.preventDefault();if(!page.disabled){receiptPageStart=Math.max(0,receiptPageStart+Number(page.dataset.receiptPage)*160);receiptIndex=-1;renderReceiptList();$('receiptList').scrollTop=0;}return;}const option=e.target.closest?.('[data-index]');if(!option||$('receiptList').classList.contains('hidden'))return;const id=option.dataset.receipt||receiptOptions()[Number(option.dataset.index)];if(id)commitReceipt(id);};
let storeIndex=-1,storeComposing=false,storeOpen=false;
function storeOptions(){
 if(isB2C())return [];
 const value=$('store').value,ids=trackingOrders(value);
 if(ids.length)return ids.map(id=>{
  const row=rawRows(id)[0]||{};
  return {name:row.seller||row.company||'—',company:row.company||'',address:row.address||'',trackingReceipt:id};
 });
 return [...uiIndex().stores.values()].filter(item=>item.name&&Engine.storeMatches(item.row,value))
  .map(({name,company,address})=>({name,company,address,query:[...new Set([name,company,address].filter(Boolean))].join(' ')}))
  .sort((a,b)=>a.name.localeCompare(b.name)||a.company.localeCompare(b.company)||a.address.localeCompare(b.address)).slice(0,12);
}
function closeStoreList(){storeOpen=false;storeIndex=-1;$('storeList').classList.toggle('hidden',true);$('store').setAttribute?.('aria-expanded','false');$('store').removeAttribute?.('aria-activedescendant');}
function renderStoreList(){
 if(getState().receiptLocked){closeStoreList();return;}
 const items=storeOptions(),track=items.some(item=>item.trackingReceipt),field=$('store'),list=$('storeList');
 storeOpen=true;list.classList.remove('hidden');field.setAttribute('aria-expanded','true');
 list.innerHTML=items.length?items.map((item,i)=>{
  const detail=track?receiptIdentityLabel(item.trackingReceipt):[...new Set([item.company===item.name?'':item.company,item.address].filter(Boolean))].join(' · ');
  return '<div class="store-option" id="store-option-'+i+'" role="option" aria-selected="'+(i===storeIndex)+'" data-store-index="'+i+'">'+esc(item.name)+'<small>'+esc(detail)+'</small></div>';
 }).join(''):'<div class="store-empty">'+esc(tr('일치하는 매장이 없습니다. 직접 입력할 수 있습니다.'))+'</div>';
 if(storeIndex<0){field.removeAttribute('aria-activedescendant');return;}
 const active='store-option-'+storeIndex;
 field.setAttribute('aria-activedescendant',active);
 if(!track)$(active).scrollIntoView?.({block:'nearest'});
}
function applyStoreQuery(preserveSelection=false,keepStoreFocus=false){
 if(workHasEntries()&&!preserveSelection){$('store').value=getState().store||resolvedStoreName();return false;}
 if(getState().receiptLocked){$('store').value=getState().store||resolvedStoreName();notice('검수 대상 고정을 먼저 해제해 주세요.','warning');return false;}
 if(!preserveSelection)delete getState().storeSelection;
 const previousQuery=getState().store||'';getState().store=$('store').value;
 let detached=false;
 if(getState().receipt&&!getState().data.raw.some(r=>r.receipt===getState().receipt&&matchesStore(r))){
  const moving=[];
  audit('매장 검색 대상 변경',moving,getState().receipt,'현재 묶음 보류 · 이전 묶음 유지');
  getState().scans=getState().scans.filter(e=>!moving.includes(e));
  getState().pending=[...(getState().pending||[]),...moving.map(({receipt,...event})=>event)];
  getState().receipt='';getState().assignment='';setLastBarcode('');detached=true;
 }
 // Typing is search, not authority to reassign or silently confirm a target.
 if(previousQuery!==getState().store||detached)getState().autoPaused=true;
 let assigned=false;
 if(preserveSelection&&!getState().receipt){
  // Choosing a store resumes scan-based narrowing; typing alone still pauses it.
  getState().autoPaused=false;
  const ids=storeReceiptCandidates();
  if(ids.length===1){getState().autoPaused=false;assigned=assignReceipt(ids[0],true,keepStoreFocus);}
 }
 changed();if(!assigned)draw();
 if(detached&&!assigned)notice('매장 변경 · 현재 묶음의 스캔을 유지했습니다. 새 ASN 선택 후 다시 대조합니다.','warning','asn-selection');
 else if(!getState().receipt)notice(getReceiptIds().length?'매장 기준 ASN을 선택해 주세요. 입력 기록은 유지됩니다.':'매장 기준 ASN이 없습니다. 입력 기록은 유지됩니다.','warning','asn-selection');
 return assigned;
}
function chooseStore(index){
 if(workHasEntries())return workContextWarning();
 if(getState().receiptLocked)return;
 const item=storeOptions()[index];if(!item)return;
 $('store').value=item.name;if(item.trackingReceipt)getState().store=item.name;
 getState().storeSelection={name:item.name,company:item.company,address:item.address};
 closeStoreList();$('receipt').setAttribute('aria-invalid','false');
 if(item.trackingReceipt)assignReceipt(item.trackingReceipt);
 else{
  applyStoreQuery(true);
  if(!getState().receipt){$('receipt').value='';closeReceiptList();}
 }
 focusBeamInput('barcode');
}
$('searchB2B').onclick=()=>setSearchMode('b2b');$('searchB2C').onclick=()=>setSearchMode('b2c');
$('customerQuery').oninput=e=>{if(e.isComposing)return;$('receipt').value=$('customerQuery').value;receiptIndex=-1;renderReceiptList();$('customerQuery').setAttribute('aria-expanded','true');};
$('customerQuery').oncompositionend=()=>{$('receipt').value=$('customerQuery').value;receiptIndex=-1;renderReceiptList();$('customerQuery').setAttribute('aria-expanded','true');};
$('customerQuery').onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'){e.preventDefault();const opts=receiptOptions(),exact=trackingOrders($('customerQuery').value);const id=receiptIndex>=0?opts[receiptIndex]:exact.length===1?exact[0]:'';if(id)commitReceipt(id);else{renderReceiptList();if(!opts.length&&looksLikeTracking($('customerQuery').value))trackingNotFound();}}else{$('receipt').onkeydown(e);}const active=$('receipt').getAttribute('aria-activedescendant');if(active)$('customerQuery').setAttribute('aria-activedescendant',active);else $('customerQuery').removeAttribute('aria-activedescendant');};
$('customerQuery').onblur=()=>{$('receipt').value=receiptDisplay(getState().receipt);$('receipt').setAttribute('aria-invalid','false');closeReceiptList();};
// Numeric/scanner-like search drafts must not detach the active order.
function updateStoreQuery(composing=false){
 const value=$('store').value;
 storeIndex=-1;
 if(!composing&&!looksLikeTracking(value)&&!trackingOrders(value).length)applyStoreQuery(false,true);
 renderStoreList();
}
$('store').oninput=e=>updateStoreQuery(storeComposing||e?.isComposing);
$('store').onfocus=()=>{if(!storeComposing){storeIndex=-1;renderStoreList();}};
$('store').oncompositionstart=()=>{storeComposing=true;storeIndex=-1;renderStoreList();};
$('store').oncompositionend=()=>{storeComposing=false;updateStoreQuery();};
$('store').onkeydown=e=>{
 if(storeComposing||e.isComposing||e.keyCode===229)return;
 if(e.key==='Enter'){
  const items=storeOptions();
  if(items.some(item=>item.trackingReceipt)){
   e.preventDefault();
   if(storeIndex>=0)chooseStore(storeIndex);else if(items.length===1)chooseStore(0);else renderStoreList();
   return;
  }
  if(looksLikeTracking($('store').value)){e.preventDefault();trackingNotFound();renderStoreList();return;}
  if(storeOpen){e.preventDefault();if(storeIndex>=0)chooseStore(storeIndex);else closeStoreList();}
 }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();const n=storeOptions().length,step=e.key==='ArrowDown'?1:-1;
  storeIndex=n?(storeIndex<0?(step===1?0:n-1):(storeIndex+step+n)%n):-1;
  renderStoreList();
 }else if(e.key==='Escape'){e.preventDefault();closeStoreList();}
};
$('storeList').onmousedown=e=>{const option=e.target.closest?.('[data-store-index]');if(!option)return;e.preventDefault();chooseStore(Number(option.dataset.storeIndex));};
$('storeList').onclick=e=>{const option=e.target.closest?.('[data-store-index]');if(!option||!storeOpen)return;chooseStore(Number(option.dataset.storeIndex));};
$('store').onblur=()=>{closeStoreList();syncStoreDisplay();};


return {closeReceiptList, closeStoreList, receiptDisplay, receiptIdentityLabel, renderReceiptList,
 resetReceiptIndex(){receiptIndex=-1;}};
}
