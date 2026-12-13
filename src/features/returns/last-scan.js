import { paintSequenceHeading, scanSequencePreview, scanSequenceOrdinal } from '../../components/inspection-console/sequence.js';
import { paintScanIdentity } from '../../components/product-identity/view.js';

export function lastScannedCountLabel(actual,expected,english){
 const delta=expected-actual, count=Math.abs(delta).toLocaleString(english?'en':'ko');
 const quantity=actual.toLocaleString(english?'en':'ko')+' / '+expected.toLocaleString(english?'en':'ko')+' EA';
 return {quantity,detail:delta===0?(english?'Quantity matched':'수량 일치'):delta>0?(english?count+' remaining':count+'개 남음'):(english?count+' excess':count+'개 초과')};
}

export function drawLastScanned(rows, {element:$, getState, getLanguage, scanActivityRows,
 drawPickingLocation, activityCellState, preview:fixedPreview}){
 const state=getState(), language=getLanguage();
 const preview=fixedPreview??scanSequencePreview($('returnScanSequence'));
 const last=preview?.entry??scanActivityRows(rows).at(-1),box=$('lastScanned');
 paintSequenceHeading(box,preview,language==='en',preview?.number??scanSequenceOrdinal($('returnScanSequence')));
 box.toggleAttribute('data-scan-empty',!last);
 const outside=!!last?.outsideStore;box.classList.toggle('store-unregistered',outside);$('lastScannedStoreWarning').hidden=!outside;$('lastScannedStoreWarning').textContent=outside?(language==='en'?'Not registered in any order for this store':'선택 매장 전체 ASN에 미등록'):'';
 drawPickingLocation(last);
 paintScanIdentity({name:$('lastScannedName'),badge:$('lastScannedBrand'),sku:$('lastScannedSku'),barcode:$('lastScannedBarcode')},
  last,{barcodeLabel:language==='en'?'Barcode':'상품 바코드'});
 $('lastScannedContext').textContent=!last?'':last.pending?(language==='en'?'ASN pending':'ASN 미배정'):last.assignedReceipt!==state.receipt?'ASN · '+last.assignedReceipt:'';
 const progress=$('lastScannedProgress'),group=$('lastScannedProgressGroup'),bar=$('lastScannedBar');
 const valid=!!last&&last.assignedReceipt===state.receipt&&!last.pending&&Number.isFinite(last.actual)&&Number.isFinite(last.expected)&&last.expected>0&&!['정보 충돌','식별자 없음','예정 외','확인 필요'].includes(last.status);
 const phase=valid?activityCellState(last).kind:'';
 const {quantity,detail}=valid?lastScannedCountLabel(last.actual,last.expected,language==='en'):{quantity:'',detail:''};
 group.hidden=!valid&&!preview;group.dataset.phase=preview?'':phase;
 progress.textContent=preview?last.qty.toLocaleString()+' EA':quantity;
 $('lastScannedRemaining').textContent=preview?(language==='en'?'Units in this scan':'이 스캔의 수량'):detail;
 $('lastScannedPercent').textContent=valid?Math.floor(last.actual/last.expected*100)+'%':'';
 bar.value=valid?Math.min(100,Math.max(0,last.actual/last.expected*100)):0;
 bar.dataset.phase=phase;bar.setAttribute('aria-valuetext',valid?quantity+' · '+detail:'');
 if(last) box.title=(language==='en'?'Last input: ':'마지막 입력: ')+last.code;
 else box.removeAttribute('title');
}
