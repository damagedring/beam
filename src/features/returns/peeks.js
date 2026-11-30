import { productIdentityMarkup } from '../../components/product-identity/view.js';
import { asnProgress } from '../../domain/reconcile.js';

export function createReturnsPeeks({
 $,document,window,esc,tr,isEnglish,getState,rawRows,asnStoreKey,selectedWorkStoreKey,
 reconcileView,receiptDisplay,activityCellState,beamIcon,updateMobileQuantities,
}){
 let questRows=[],questHotkeyHeld=false,questReturnFocus=null,orderInfoAnchor=null,orderInfoPinned=false;
 const virtualLists=new Map();
function syncQuestPeek(){$('questPeekTitle').textContent=$('questTitle').textContent+' · '+$('questSummary').textContent;setVirtualList('questPeekList',questRows);}
function endQuestPeek(){questHotkeyHeld=false;const pane=$('questPeek'),restore=typeof document!=='undefined'&&pane.contains?.(document.activeElement);pane.hidden=true;virtualLists.delete('questPeekList');$('questPeekList').replaceChildren();if(restore&&questReturnFocus?.isConnected)questReturnFocus.focus({preventScroll:true});questReturnFocus=null;}
function startQuestPeek(e){
 if(e.key!=='F2'||e.isComposing||e.keyCode===229||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return;
 if(!getState().receipt||e.target?.closest?.('dialog'))return;
 e.preventDefault();closeOrderInfo();
 if(questHotkeyHeld)return;
 // F2 never advances focus, including when the scan input owns focus.
 questHotkeyHeld=true;questReturnFocus=document.activeElement;syncQuestPeek();$('questPeek').hidden=false;
}
function questItemMarkup(r){const v=activityCellState({status:r.status,actual:r.actual,expected:r.expected}),note=r.status==='부족'?(isEnglish()?`${r.missing} left`:`${r.missing}개 남음`):r.status==='일치'?(isEnglish()?'Complete':'완료'):(r.status==='예정 외'?(isEnglish()?'Not on this ASN':'현재 ASN에 없음'):tr(r.status));return `<li class="quest-item" data-phase="${v.kind}" title="${esc(r.name+' · '+(r.sku||r.barcode||'—')+' · '+v.label)}"><span class="quest-symbol" aria-label="${esc(v.label)}">${v.kind==='complete'?beamIcon('check'):v.kind==='progress'?beamIcon('clock'):v.symbol==='⚠︎'?beamIcon('warning'):v.symbol}</span><div class="quest-product"><strong>${productIdentityMarkup(r.name,r.conflict?null:r.brand)}</strong><small tabindex="0">${esc(r.sku||r.barcode||'—')}</small></div><div class="quest-count"><b>${r.actual.toLocaleString()} <span>/ ${r.expected.toLocaleString()}</span></b><small>${esc(note)}</small></div></li>`;}
function setVirtualList(id,rows){const el=$(id);virtualLists.set(id,{rows,start:-1,end:-1});el.scrollTop=0;renderVirtualList(id);}
function renderVirtualList(id){const el=$(id),model=virtualLists.get(id);if(!model)return;const height=64,start=Math.max(0,Math.floor(el.scrollTop/height)-6),end=Math.min(model.rows.length,start+Math.ceil((el.clientHeight||600)/height)+18);if(model.start===start&&model.end===end)return;model.start=start;model.end=end;const spacer=n=>n?`<li class="virtual-spacer" aria-hidden="true" style="height:${n*height}px"></li>`:'';el.innerHTML=spacer(start)+model.rows.slice(start,end).map((r,i)=>questItemMarkup(r).replace('<li ',`<li aria-posinset="${start+i+1}" aria-setsize="${model.rows.length}" `)).join('')+spacer(model.rows.length-end);if(!model.rows.length)el.innerHTML='<li class="quest-empty">'+(isEnglish()?'No expected items':'예정 상품 없음')+'</li>';}
function drawSkuQuest(rows){const expected=rows.filter(r=>!r.unregistered),done=expected.filter(r=>r.status==='일치').length;questRows=expected;$('skuQuest').hidden=!getState().receipt;$('questTitle').textContent=isEnglish()?'Expected return receipts':'반품 입고 예정 수량';$('questSummary').textContent=isEnglish()?`${done} / ${expected.length} SKU complete`:`${done} / ${expected.length} SKU 완료`;$('questNote').textContent=isEnglish()?'Inspected / expected · EA':'검수 / 예정 · EA';$('questAlerts').textContent='';$('questList').replaceChildren();updateMobileQuantities();}

function closeOrderInfo(restore=false){
 const pane=$('orderInfoPopover');if(!pane)return;const inside=pane.contains(document.activeElement),anchor=orderInfoAnchor;
 pane.hidden=true;pane.inert=false;delete pane.dataset.preview;pane.removeAttribute('data-receipt');virtualLists.delete('orderInfoList');$('orderInfoList').replaceChildren();orderInfoPinned=false;orderInfoAnchor=null;
 for(const b of document.querySelectorAll('[data-order-info]'))b.setAttribute('aria-expanded','false');
 if(inside)(restore&&anchor?.isConnected?anchor:$('barcode')).focus({preventScroll:true});
}
function showOrderInfo(id,anchor,pinned=false){
 const state=getState();
 if(!id||!rawRows(id).length||asnStoreKey(id)!==selectedWorkStoreKey())return;
 if(document.querySelector('dialog[open]')||!$('questPeek').hidden)return;
 if(orderInfoPinned&&!pinned)return;
 const rows=reconcileView(state.data,id,state.scans),p=asnProgress(state.data,id,state.scans,state.pending||[],state.currentBatch||''),normal=rows.filter(r=>!r.unregistered&&r.status==='일치');
 const pane=$('orderInfoPopover');orderInfoAnchor=anchor;orderInfoPinned=pinned;pane.dataset.receipt=id;
 $('orderInfoTitle').textContent=receiptDisplay(id)||id;
 $('orderInfoCounts').textContent=(isEnglish()?'Actual ':'실물 ')+p.actual.toLocaleString()+' / '+(isEnglish()?'Expected ':'예정 ')+p.expected.toLocaleString()+' EA';
 $('orderInfoComplete').textContent=(isEnglish()?'Matched ':'정상 확인 ')+normal.length+' SKU · '+normal.reduce((n,r)=>n+r.actual,0).toLocaleString()+' EA';
 $('orderInfoListTitle').textContent=isEnglish()?'Expected return receipts':'반품 입고 예정 수량';
 setVirtualList('orderInfoList',rows.filter(r=>!r.unregistered));
 const rect=anchor.getBoundingClientRect(),width=Math.min(520,window.innerWidth-24);
 const top=Math.min(rect.bottom+8,Math.max(12,window.innerHeight-180));
 pane.dataset.preview=String(!pinned);
 pane.inert=!pinned;
 pane.hidden=false;
 Object.assign(pane.style,{
  left:Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+'px',top:top+'px',
  width:width+'px',maxHeight:Math.max(140,Math.min(window.innerHeight-top-12,window.innerHeight*.7))+'px'
 });
 for(const b of document.querySelectorAll('[data-order-info]'))b.setAttribute('aria-expanded',String(b.dataset.orderInfo===id));
 if(pinned)$('orderInfoClose').focus({preventScroll:true});
}
function bindQuest(){
document.addEventListener('keydown',startQuestPeek);
document.addEventListener('keyup',e=>{if(e.key==='F2')endQuestPeek();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')endQuestPeek();});
window.addEventListener('blur',endQuestPeek);document.addEventListener('visibilitychange',()=>{if(document.hidden)endQuestPeek();});

}
function bindOrder(){
const orderInfoButton=$('activeOrderInfo');
orderInfoButton.addEventListener('pointerenter',e=>{
 if(e.pointerType!=='touch'&&!orderInfoButton.disabled)showOrderInfo(orderInfoButton.dataset.orderInfo,orderInfoButton);
});
orderInfoButton.addEventListener('pointerleave',()=>{if(!orderInfoPinned)closeOrderInfo();});
orderInfoButton.addEventListener('click',()=>{
 if(orderInfoPinned){closeOrderInfo(true);return;}
 showOrderInfo(orderInfoButton.dataset.orderInfo,orderInfoButton,true);
});
document.querySelector('.order-workspace-top').addEventListener('scroll',()=>closeOrderInfo());
$('orderInfoClose').onclick=()=>closeOrderInfo(true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('orderInfoPopover').hidden){e.preventDefault();closeOrderInfo(true);}});
document.addEventListener('pointerdown',e=>{if(!$('orderInfoPopover').hidden&&!$('orderInfoPopover').contains(e.target)&&!orderInfoButton.contains(e.target))closeOrderInfo();});
window.addEventListener('scroll',e=>{if(!$('orderInfoPopover').contains(e.target))closeOrderInfo();},true);
window.addEventListener('resize',()=>closeOrderInfo());window.addEventListener('blur',()=>closeOrderInfo());document.addEventListener('visibilitychange',()=>{if(document.hidden)closeOrderInfo();});


 for(const id of ['questPeekList','orderInfoList'])$(id).addEventListener('scroll',()=>renderVirtualList(id));
}
return {
 bindQuest,bindOrder,closeOrderInfo,endQuestPeek,drawSkuQuest,
 rows:()=>questRows,
 virtualList:{set:setVirtualList,render:renderVirtualList,forget:id=>virtualLists.delete(id)},
};
}
