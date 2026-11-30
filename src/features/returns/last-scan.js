import { scannedProductLabel } from '../../domain/product-identity.js';

export function lastScannedOutsideStore(last,{state,selectedWorkStoreKey,asnStoreKey,masterInfo,candidateReceipts,modeAllowsReceipt}){
 if(!last||last.status==='정보 충돌')return false;
 const key=selectedWorkStoreKey();if(!key)return false;
 const events=[...state.scans,...(state.pending||[])].filter(e=>e.id===last.id&&e.batch===state.currentBatch);if(events.length!==1)return false;
 const e=events[0],eventStore=e.receipt?asnStoreKey(e.receipt):e.holdForStore||e.workStoreKey||'';if(eventStore!==key)return false;
 const master=masterInfo(state.data,e);if(master.conflict)return false;
 return ![...candidateReceipts(state.data,e,{allowMasterSku:true})].some(id=>modeAllowsReceipt(id)&&asnStoreKey(id)===key);
}

export function lastScannedCountLabel(actual,expected,english){
 const delta=expected-actual, count=Math.abs(delta).toLocaleString(english?'en':'ko');
 const quantity=actual.toLocaleString(english?'en':'ko')+' / '+expected.toLocaleString(english?'en':'ko')+' EA';
 return {quantity,detail:delta===0?(english?'Quantity matched':'수량 일치'):delta>0?(english?count+' remaining':count+'개 남음'):(english?count+' excess':count+'개 초과')};
}

export function drawLastScanned(rows, {element:$, getState, getLanguage, scanActivityRows,
 selectedWorkStoreKey, asnStoreKey, masterInfo, candidateReceipts, modeAllowsReceipt,
 drawPickingLocation, activityCellState}){
 const state=getState(), language=getLanguage();
 const entries=scanActivityRows(rows),last=entries.at(-1),box=$('lastScanned');$('scanReadout').hidden=!last&&!state.availabilityEnabled;
 box.hidden=!last;
 const outside=lastScannedOutsideStore(last,{state,selectedWorkStoreKey,asnStoreKey,masterInfo,candidateReceipts,modeAllowsReceipt});box.classList.toggle('store-unregistered',outside);$('lastScannedStoreWarning').hidden=!outside;$('lastScannedStoreWarning').textContent=outside?(language==='en'?'Not registered in any order for this store':'선택 매장 전체 오더에 미등록'):'';
 drawPickingLocation(last);
 const label=scannedProductLabel(last?.name,last?.brand),badge=$('lastScannedBrand');
 badge.hidden=!label.brand;badge.textContent=label.brand;
 if(!last)return;
 $('lastScannedName').textContent=label.name;
 $('lastScannedSku').textContent='SKU · '+(last.sku||'—');
 $('lastScannedBarcode').textContent=(language==='en'?'Barcode · ':'상품 바코드 · ')+(last.barcode||'—');
 $('lastScannedContext').textContent=last.pending?(language==='en'?'ASN pending':'ASN 미배정'):last.assignedReceipt!==state.receipt?'ASN · '+last.assignedReceipt:'';
 const progress=$('lastScannedProgress'),group=$('lastScannedProgressGroup'),bar=$('lastScannedBar');
 const valid=last.assignedReceipt===state.receipt&&!last.pending&&Number.isFinite(last.actual)&&Number.isFinite(last.expected)&&last.expected>0&&!['정보 충돌','식별자 없음','예정 외','확인 필요'].includes(last.status);
 const phase=valid?activityCellState(last).kind:'';
 const {quantity,detail}=valid?lastScannedCountLabel(last.actual,last.expected,language==='en'):{quantity:'',detail:''};
 group.hidden=!valid;group.dataset.phase=phase;
 progress.textContent=quantity;$('lastScannedRemaining').textContent=detail;
 $('lastScannedPercent').textContent=valid?Math.floor(last.actual/last.expected*100)+'%':'';
 bar.value=valid?Math.min(100,Math.max(0,last.actual/last.expected*100)):0;
 bar.dataset.phase=phase;bar.setAttribute('aria-valuetext',valid?quantity+' · '+detail:'');
 box.title=(language==='en'?'Last input: ':'마지막 입력: ')+last.code;
}
