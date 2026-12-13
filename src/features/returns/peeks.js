import { bindResultsDisclosure,setScopePaneOpen } from '../../components/inspection-console/scope-info.js';
import { productIdentityMarkup } from '../../components/product-identity/view.js';

export function createReturnsPeeks({
 $,document,window,esc,tr,isEnglish,getState,
 receiptDisplay,activityCellState,beamIcon,
}){
 let questRows=[],questHotkeyHeld=false,questReturnFocus=null,results=null;
 const virtualLists=new Map();
function syncQuestPeek(){$('questPeekTitle').textContent=$('questTitle').textContent+' · '+$('questSummary').textContent;setVirtualList('questPeekList',questRows);}
function endQuestPeek(){questHotkeyHeld=false;const pane=$('questPeek'),restore=typeof document!=='undefined'&&pane.contains?.(document.activeElement);setScopePaneOpen(pane,false);virtualLists.delete('questPeekList');$('questPeekList').replaceChildren();if(restore&&questReturnFocus?.isConnected)questReturnFocus.focus({preventScroll:true});questReturnFocus=null;}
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
function drawSkuQuest(rows){const expected=rows.filter(r=>!r.unregistered),done=expected.filter(r=>r.status==='일치').length;questRows=expected;$('skuQuest').hidden=!getState().receipt;$('questTitle').textContent=isEnglish()?'Expected return receipts':'반품 입고 예정 수량';$('questSummary').textContent=isEnglish()?`${done} / ${expected.length} SKU complete`:`${done} / ${expected.length} SKU 완료`;$('questNote').textContent=isEnglish()?'Inspected / expected · EA':'검수 / 예정 · EA';$('questAlerts').textContent='';$('questList').replaceChildren();}

function closeOrderInfo(restore=false){results?.close(restore);}
function bindQuest(){
document.addEventListener('keydown',startQuestPeek);
document.addEventListener('keyup',e=>{if(e.key==='F2')endQuestPeek();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')endQuestPeek();});
window.addEventListener('blur',endQuestPeek);document.addEventListener('visibilitychange',()=>{if(document.hidden)endQuestPeek();});

}
function bindOrder(){
 const button=$('activeOrderInfo'),pane=$('orderInfoPopover');
 results=bindResultsDisclosure({button,pane,closeButton:$('orderInfoClose'),scanner:$('barcode'),
  beforeOpen(){
   const id=button.dataset.resultsReceipt;
   if(!id||id!==getState().receipt||!$('questPeek').hidden)return false;
   pane.dataset.receipt=id;
   const title=$('orderInfoTitle');title.textContent=title.title=receiptDisplay(id)||id;
   return true;
  },
  onClose:()=>pane.removeAttribute('data-receipt'),
 });
 for(const id of ['questPeekList'])$(id).addEventListener('scroll',()=>renderVirtualList(id));
}
return {
 bindQuest,bindOrder,closeOrderInfo,endQuestPeek,drawSkuQuest,
};
}
