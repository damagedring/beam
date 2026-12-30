import { paintSequenceHeading } from '../../components/inspection-console/sequence.js';
import { filterComparisonRows } from '../../components/inspection-console/ledger-deck.js';
import { paintScanCodes, productIdentityMarkup } from '../../components/product-identity/view.js';
import { compareProductNames, scannedProductLabel } from '../../domain/product-identity.js';

// The planned Map is stable for a given reference and scope. Scan counts are not.
const inventoryDisplayOrder=new WeakMap();
function inventoryResultPage(rows,planned,start,end){
 if(!planned)return rows.slice(start,end);
 let order=inventoryDisplayOrder.get(planned);
 if(!order){
  order=rows.slice(0,planned.size).map((row,i)=>({i,name:scannedProductLabel(row.name,row.conflict?null:row.brand).name}))
   .sort((a,b)=>Number(!a.name)-Number(!b.name)||compareProductNames(a.name,b.name)).map(({i})=>i);
  inventoryDisplayOrder.set(planned,order);
 }
 const page=order.slice(start,end).map(i=>rows[i]);
 return page.concat(rows.slice(Math.max(start,planned.size),Math.max(end,planned.size)));
}

const unverifiedRow = row => !!(row.unregistered || row.conflict || row.unresolved);

export const cartonExceptionFilter = {
 short: row=>row.expected>(unverifiedRow(row)?0:row.actual),
 excess: row=>!unverifiedRow(row)&&row.actual>row.expected,
 unknown: row=>unverifiedRow(row)&&row.actual>0,
};
export const cartonExceptionQuantity = (row,kind)=>kind==='short'
 ?-(row.expected-(unverifiedRow(row)?0:row.actual))
 :kind==='unknown'?row.actual:row.actual-row.expected;

export function paintInventoryExceptions($, coverage, rows) {
  const badges = $('inventoryExceptions');
  badges.hidden = !coverage;
  if (!coverage) return;
  badges.toggleAttribute('data-scan-started', rows.some(row=>row.actual>0));
  const unverified = rows.reduce((qty, row) => qty +
    (unverifiedRow(row) ? row.actual : 0), 0);
  for (const [id, qty] of [['inventoryShortCount', coverage.remaining], ['inventoryOverCount', coverage.excess], ['inventoryUnknownCount', unverified]]) {
    const count = $(id), text = qty.toLocaleString();
    if (count.textContent !== text) count.textContent = text;
    count.parentElement.toggleAttribute('data-active', qty > 0);
  }
}

export function renderCartonReadout({$,l,last,preview,ordinal,showLocations,drawCartonPickingLocation,quantityLabel,english,inventoryPack}){
  const readout=$('cartonLastItem');
  paintSequenceHeading(readout,preview,english,ordinal);
  const item=scannedProductLabel(last?.name,last?.brand),badge=$('cartonLastBrand');
  readout.toggleAttribute('data-scan-empty',!last);readout.dataset.result=last?.result||'';
  badge.hidden=!item.brand;badge.textContent=item.brand;
  $('cartonLast').textContent=last?(item.name||last.value):'';
  paintScanCodes({sku:$('cartonLastSku'),barcode:$('cartonLastBarcode')},last,l('상품 바코드','Barcode'));
  drawCartonPickingLocation(last,showLocations);
  const progress=$('cartonLastProgress'),bar=$('cartonLastMeter'),valid=!!last?.expected;
  progress.hidden=!valid&&!preview;
  const pack = $('inventoryPackReadout');
  const size = !preview && last?.key != null ? inventoryPack?.(last) : null;
  pack.hidden = !valid || !(size > 1);
  if (!pack.hidden) {
   const full = Math.floor(last.count / size).toLocaleString();
   const remainder = (last.count % size).toLocaleString() + '/' + size.toLocaleString();
   pack.textContent = l(full + '박스 분량 + 낱개 ' + remainder, full + ' case equiv. + ' + remainder + ' loose');
  }
  $('cartonLastWarning').hidden=last?.result!=='unexpected';
  if(preview){
   progress.dataset.phase='';
   $('cartonLastQuantity').textContent=last.qty.toLocaleString()+' EA';
   $('cartonLastDetail').textContent=l('이 스캔의 수량','Units in this scan');
   $('cartonLastPercent').textContent='';bar.value=0;bar.removeAttribute('aria-valuetext');
  }else if(valid){
   const label=quantityLabel(last.count,last.expected,english);
   progress.dataset.phase=last.count===last.expected?'complete':last.count>last.expected?'excess':'progress';
   $('cartonLastQuantity').textContent=label.quantity;
   $('cartonLastPercent').textContent=Math.floor(last.count/last.expected*100)+'%';
   const detail=last.unit==='case'?'FULL +'+last.qty.toLocaleString()+' EA · '+label.detail:label.detail;
   $('cartonLastDetail').textContent=detail;
   bar.value=Math.min(100,last.count/last.expected*100);
   bar.setAttribute('aria-valuetext',label.quantity+' · '+detail);
  }
}

const retainedComparisonRows=new WeakMap();
export function renderCartonResults({$,l,make,rows,page,planned,box,productReadout,showLocations,locationFor}){
  const body=$('cartonRows'),prior=retainedComparisonRows.get(body)??[],next=[];
  const filter=$('cartonFilter').value;
  // View-only filter: progress, completion, labels and reports use the unfiltered rows.
  const exceptionFilter=cartonExceptionFilter[filter];
  const shown=filter==='all'?rows:exceptionFilter
   ?inventoryResultPage(rows,planned,0,rows.length).filter(exceptionFilter)
   :filterComparisonRows(inventoryResultPage(rows,planned,0,rows.length),filter,
     row=>!unverifiedRow(row)&&row.actual===row.expected);
  const pages=Math.max(1,Math.ceil(shown.length/60));
  page=Math.min(page,pages-1);
  $('cartonPager').hidden=pages===1;
  $('cartonPage').textContent=(page+1)+' / '+pages;
  $('cartonPrev').disabled=page===0;$('cartonNext').disabled=page+1>=pages;
  const start=page*60,end=start+60;
  const resultPage=filter==='all'?inventoryResultPage(rows,planned,start,end):shown.slice(start,end);
  if(!resultPage.length){
   const label=l('조건에 맞는 상품이 없어요.','No products match this filter.');
   const row=prior[0]?.signature===label?prior[0].row:make('tr');if(!row.firstChild)row.append(make('td',label,{colSpan:6,className:'sheet-empty'}));next.push({signature:label,row});
  }
  for(const sourceRow of resultPage){
   const r=productReadout(sourceRow),state=unverifiedRow(r)?'warning':r.actual>r.expected?'excess':r.actual===r.expected?'ok':'progress';
   const statusText=l(...({ok:['일치','Match'],excess:['초과','Excess'],warning:r.conflict?['정보 충돌','Conflict']:r.sku?(box?['현재 박스에 없음','Not in this carton']:['현재 로케이션에 없음','Not at this location']):['미확인','Unknown'],progress:['부족','Short']}[state]));
   const locations=showLocations?locationFor(r.unregistered?{...r,value:r.barcode}:r):[];
   const signature=JSON.stringify([l('ko','en'),r.barcode,r.sku,r.name,r.brand,!!r.conflict,state,statusText,r.expected,r.actual,locations]);
   const old=prior[next.length];
   if(old?.signature===signature&&old.row.parentElement===body){next.push(old);continue;}
   const tr=make('tr'),status=make('td',statusText);
   status.className='carton-row-status';
   const identifiers=make('td',null,{className:'sheet-code activity-code-pair'});
   for(const [code,cls] of [[r.barcode,'primary-code'],[r.sku,'secondary-code']])if(code)identifiers.append(make('span',code,{className:cls}));
   const product=make('td',null);product.innerHTML=productIdentityMarkup(r.name,r.conflict?null:r.brand,{fallback:l('미확인 바코드','Unverified barcode'),identifiers:{sku:r.sku,barcode:r.barcode,barcodeLabel:l('상품 바코드','Barcode')}});
   if(locations.length)product.append(make('div','Location · '+locations.join(' · '),{className:'carton-row-location'}));
   const delta=r.actual-r.expected;
   tr.append(identifiers,product,...[r.expected,r.actual,delta>0?'+'+delta:delta].map((v,i)=>{
    const cell=make('td',i===2?null:String(v),{className:'sheet-qty',dataset:{comparisonLabel:l(...[['예정','Expected'],['실물','Counted'],['차이','Delta']][i])}});
    if(i===2)cell.append(make('span',String(v),{className:'results-delta'}));
    return cell;
   }),status);
   tr.dataset.state=state;
   if(state==='excess'||state==='progress'){
    tr.dataset.resultsDelta=state==='excess'?'over':'short';
    tr.toggleAttribute('data-results-scanned',r.actual>0);
   }
   next.push({signature,row:tr});
  }
  // Reconcile only changed positions. Unchanged rows preserve badge focus and
  // avoid needless layout/paint while comparison is hidden or visible.
  next.forEach(({row},i)=>{const current=body.children[i];if(current!==row){if(current)current.replaceWith(row);else body.append(row);}});
  while(body.children.length>next.length)body.lastElementChild.remove();
  retainedComparisonRows.set(body,next);return page;
}

export function cartonActivityEntry(e,l){
  return {
   ...e,scope:'carton',qty:e.qty,at:new Date(e.at).toISOString(),code:e.value,
   name:e.name||l('미확인 바코드','Unverified barcode'),
   barcode:e.barcode||(!e.sku?e.value:''),scanOutcome:e.result==='unexpected'?'unknown':e.result,
   status:e.result==='unexpected'?'예정 외':e.result==='excess'?'초과':'정상',
  };
}

const retainedLedgerRows=new WeakMap();

function updateLedgerRows(node,entries,key,renderActivity,recentSize,paintRow) {
 const codes=new Set(entries.map(entry=>entry.id));
 const previous=retainedLedgerRows.get(node);
 if(!key||!entries.length||codes.has(undefined)||codes.has('')||codes.has(null)||codes.size!==entries.length){
  retainedLedgerRows.delete(node);
  node.innerHTML=renderActivity(entries,recentSize);
  for(const [index,row] of [...node.querySelectorAll('tbody .sheet-row')].entries())paintRow(row,entries[index]);
  return;
 }
 const snippets=renderActivity(entries,recentSize,true),desired=new Map();
 const signatures=entries.map((entry,index)=>JSON.stringify([snippets[index],entry.unit,entry.innerBox,entry.sku]));
 if(previous?.key!==key||!previous.body.isConnected){
  node.innerHTML=renderActivity(entries,recentSize);
  const body=node.querySelector('tbody');
  entries.forEach((entry,index)=>{
   const row=body.rows[index];paintRow(row,entry);
   desired.set(entry.id,{signature:signatures[index],row});
  });
  retainedLedgerRows.set(node,{key,body,rows:desired});
  return;
 }
 const {body,rows}=previous;
 for(const [id,{row}] of rows)if(!codes.has(id))row.remove();
 let before=body.firstElementChild;
 entries.forEach((entry,index)=>{
  const old=rows.get(entry.id),html=snippets[index],signature=signatures[index];
  let row=old?.row;
  if(old?.signature!==signature){
   const template=body.ownerDocument.createElement('template');
   template.innerHTML='<table><tbody>'+html+'</tbody></table>';
   row=template.content.querySelector('tr');
   paintRow(row,entry);
   if(old?.row){
    if(before===old.row)before=row;
    old.row.replaceWith(row);
   }
  }
  if(row!==before)body.insertBefore(row,before);
  before=row.nextElementSibling;
  desired.set(entry.id,{signature,row});
 });
 previous.rows=desired;
}

export function renderCartonHistory({$,l,make,events,renderActivity,recentSize,outbound,editable,pendingCase,innerNumber,onCaseEdit,target,retainKey,managedLoose=false,groupUnits=()=>0}){
  const recent=events.map(e=>cartonActivityEntry(e,l));
  const history=target??$('cartonHistory');
  for(const heading of history.querySelectorAll('.loose-box-heading'))heading.remove();
  const paintRow=(row,event)=>{
   if(!outbound)return;
   if(event.innerBox!==undefined&&!managedLoose)row.querySelector('.sheet-name')?.append(make('small',l('작은 박스 ','Inner box ')+innerNumber(event.innerBox),{className:'original-input'}));
   if(event.unit!=='case'||!editable)return;
   const cell=row.querySelector('.sheet-qty');
   if(!cell)return;
   const editLabel=l('박스당 수량 수정','Edit units per case');
   const button=make('button',null,{type:'button',className:'case-edit inspection-inline-icon',title:editLabel,ariaLabel:editLabel+' · '+event.sku});
   button.innerHTML='<svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#beam-glyph-edit"/></svg>';
   cell.classList.add('case-editable');
   button.onclick=()=>onCaseEdit(cell,event);
   cell.append(button);
  };
  const key=retainKey&&!pendingCase&&!history.querySelector('.case-edit-input')
   ?[retainKey,outbound,editable,recentSize,managedLoose].join(':'):null;
  updateLedgerRows(history,recent,key,renderActivity,recentSize,paintRow);
  if(managedLoose&&!target){
   const rows=[...history.querySelectorAll('tbody .sheet-row')];
   let previous=null;
   recent.forEach((event,index)=>{
    if(event.innerBox!==undefined&&event.innerBox!==previous&&rows[index]){
     const heading=make('tr',null,{className:'loose-box-heading'});
     const cell=make('td',null,{colSpan:rows[index].cells.length});
     cell.append(make('span','BOX '+innerNumber(event.innerBox)),make('span',groupUnits(event.innerBox).toLocaleString()+' EA'));
     heading.append(cell);rows[index].before(heading);
    }
    previous=event.innerBox;
   });
  }
  if(outbound&&pendingCase&&editable){
   const row=make('tr',null,{className:'case-pending'});
   const label=make('td',pendingCase.item.name+' · '+(pendingCase.item.sku||pendingCase.value),{colSpan:1});
   const cell=make('td',null,{colSpan:3});
   row.append(label,cell);history.querySelector('tbody').prepend(row);
   onCaseEdit(cell,null);
  }
}
