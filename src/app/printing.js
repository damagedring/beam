import { projectReturnWorkPaper, renderReturnWorkTotals } from '../components/print/return-work-report.js';
import { inspectionPrintScans, eventCode, units } from '../domain/reconcile.js';
import { renderInspectionHeader, renderInspectionReport, renderOutboundDispatch } from '../components/print/inspection-report.js';
import { returnTrackingDisplayValues } from '../domain/search-keys.js';
import { createPrintSession } from '../platform/print.js';
import { summarizeExpectedInventoryStatus } from '../domain/expected-inventory-status.js';
import { attachProductLabels } from '../components/product-labels/view.js';

export function attachPrinting({
 $,document,window,esc,getState,rawRows,isB2C,isEnglish,checkedCustomerNames,
 sortProductRows,currentOrderComparison,inspectionCompletion,latestSheetEvent,sheetEvents,activeWorkAudit,
 legacyScanOutcomes,cartonWorkspace,notice,date,reconcileView,getPapers,receiptDisplay,openAsnReport,archiveScope,openAsnArchive,isArchiveOpen,
}){
const printL=(ko,en)=>isEnglish()?en:ko;
function printLocalTime(value){
 const d=new Date(value);if(!value||!Number.isFinite(+d))return '—';
 const pad=n=>String(n).padStart(2,'0'),m=-d.getTimezoneOffset(),offset=(m<0?'-':'+')+pad(Math.floor(Math.abs(m)/60))+':'+pad(Math.abs(m)%60);
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds())+' UTC'+offset;
}
function printGrid(title,labels,widths,rows,{numeric=[],total=null}={}){
 const cls=i=>numeric.includes(i)?' class="pr-number"':'';
 return '<section class="pr-section"><h2>'+esc(title)+'</h2><table><colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup><thead><tr>'+labels.map((v,i)=>'<th scope="col"'+cls(i)+'>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+
 (rows.length?rows.map(row=>'<tr>'+row.map((v,i)=>'<td'+cls(i)+'>'+esc(v)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+labels.length+'" class="pr-empty">'+'No records'+'</td></tr>')+
 '</tbody>'+(!total?'':'<tfoot><tr>'+total.map((v,i)=>'<td'+cls(i)+'>'+esc(v)+'</td>').join('')+'</tr></tfoot>')+'</table></section>';
}
function inspectionPrintContext(state){
 const receipt=state.receipt,meta=rawRows(receipt);
 const field=k=>[...new Set(meta.map(r=>r[k]).filter(Boolean))].join(' / ');
 const party=isB2C()?checkedCustomerNames(state.customerNames,state.data.raw)[receipt]?.join(' / ')||field('seller'):field('seller');
 return {mode:'return',orderId:receipt,externalId:field('external'),returnTracking:returnTrackingDisplayValues(meta),party:party||field('company'),partyLabel:isB2C()?'Customer':'Store',work:'Work '+(state.workNumber||1)+' · '+(isB2C()?'B2C':'B2B')};
}
function inspectionReport(){
 const state=getState();
 const rows=sortProductRows(currentOrderComparison()).map(r=>({
  key:r.key,status:r.status,held:!!r.heldDisplay,
  barcode:r.barcode,sku:r.sku,name:r.name,brand:r.conflict?null:r.brand,expected:r.expected,actual:r.actual,
 }));
 return renderInspectionReport({...inspectionPrintContext(state),scans:inspectionPrintScans(state.data,state.receipt,state.scans),inspectionAt:inspectionCompletion()?.at??latestSheetEvent()?.at,rows});
}
function scanHistoryReport(){
 const state=getState();
 const header=renderInspectionHeader({...inspectionPrintContext(state),inspectionAt:inspectionCompletion()?.at??latestSheetEvent()?.at,history:true});
 const active=sheetEvents(true,'all'),audit=activeWorkAudit();
 const inferred=active.some(e=>!e.scanOutcome)?legacyScanOutcomes(active):null;
 const statuses={accepted:'Accepted',excess:'Excess',unknown:'Not on this order',conflict:'Product data conflict',held:'Held'};
 const inputs=active.map(e=>[printLocalTime(e.at),e.receipt||e.holdOrigin||'—',eventCode(e),units(e),statuses[e.scanOutcome??inferred?.get(e)]||'—',e.id||'—']).sort((a,b)=>a[0].localeCompare(b[0]));
 const log=audit.flatMap(a=>(a.events?.length?a.events:[null]).map(e=>[printLocalTime(a.at),a.action||'—',a.receipt||'—',e?eventCode(e):'—',e?units(e):'',e?printLocalTime(e.at):'—',[a.note,e?.id,a.id].filter(Boolean).join(' · ')||'—']));
 const tables=[
  printGrid('Retained Scans',['Input time','Order No.','Code','Qty','Status','Input ID'],[25,15,20,7,11,22],inputs,{numeric:[3]}),
  printGrid('Audit Log',['Event time','Action','Order No.','Code','Qty','Original input time','Reference / ID'],[18,15,11,13,6,18,19],log,{numeric:[4]})
 ];
 return {...header,markup:'<article class="pr-inspection">'+header.markup+tables.join('')+'</article>'};
}
const printSession = createPrintSession({
 browser:window,document,root:$('printReport'),
 nativeTarget:()=>{
  if(document.body.dataset.beamView!=='carton')return inspectionReport();
  const context=cartonWorkspace().printContext();
  if(context?.report)return renderInspectionReport(context.report);
  if(context?.dispatch)return renderOutboundDispatch(context.dispatch);
  return {paper:'portrait',markup:''};
 },
});
function openPrintDocument(kind){
 const state=getState();
 if(!state.receipt||printSession.busy())return;
 const target=kind==='history'?scanHistoryReport():inspectionReport();
 const order=String(state.receipt).replace(/[^\p{L}\p{N}_.-]/gu,'-');
 printSession.open(target,{
  title:'beam - '+target.title+' '+order+' - '+date().slice(0,10),
  beforePrint:()=>notice(printL('인쇄 창에서 PDF로 저장을 선택하세요.','Choose Save as PDF in the print dialog.')),
 });
}
function printProductLabelDocument(target){ printSession.open({paper:'product-label',markup:target.markup},{
  title:'Beam · '+target.title,size:target,defer:false,onError:error=>notice(error.message,'error'),
 });
}
const productLabels=attachProductLabels({
 getContext:source=>{
  const selected=source.dataset.returnLabel;
  if(source.id!=='productLabelTrigger'&&!selected)return cartonWorkspace().labelContext();
  const {receipt,data,scans}=getState();
  if(!receipt)return null;
  const meta=rawRows(receipt),products=new Map();
  const stores=isB2C()?[]:[...new Set(meta.map(r=>String(r.seller||r.company||'').trim()).filter(Boolean))];
  for(const row of meta){
   const key=row.barcode?'B:'+row.barcode:row.sku?'S:'+row.sku:'';
   if(!products.has(key))products.set(key,[]);
   products.get(key).push(row);
  }
  const rows=reconcileView(data,receipt,scans).filter(row=>!selected||row.key===selected).map(row=>({...row,expectedStatus:summarizeExpectedInventoryStatus(products.get(row.key)||[],{separateBlank:true})}));
  if(selected&&!rows.some(row=>row.missing>0))return null;
  return {key:receipt,external:meta[0]?.external||'',store:stores.length===1?stores[0]:'',rows};
 },
 getPapers,print:printProductLabelDocument,isEnglish,escape:esc
});
function openCartonPrint(target,orderId,stillCurrent,options){ printSession.open(target,{...options,stillCurrent,title:'Beam · '+target.title+' · '+orderId,onError:error=>notice(error.message,'error')});
}
$('asnShare').onclick=()=>{
 const state=getState();
 if(!state.receipt)return;
 const d=$('asnShareDialog');d.dataset.scope=JSON.stringify([state.currentBatch,state.receipt]);
 $('asnPortableExport').hidden=!archiveScope?.();
 $('asnShareTitle').textContent=printL('공유 · ','Share · ')+(receiptDisplay(state.receipt)||state.receipt);d.showModal();$('asnShareClose').focus();
};
$('asnShareClose').onclick=()=>$('asnShareDialog').close();
$('asnShareDialog').onclose=()=>{if(!$('reportDialog').open&&!isArchiveOpen?.())$('asnShare').focus({preventScroll:true});};
$('asnScanXlsx').onclick=async()=>{
 const state=getState(),d=$('asnShareDialog'),scope=JSON.stringify([state.currentBatch,state.receipt]);
 if(!d.open||d.dataset.scope!==scope||$('asnShare').disabled)return;
 d.close();
 const events=sheetEvents(true,'all').slice(),allScans=state.scans.slice(),audit=activeWorkAudit().slice(),data=state.data;
 const current=()=>{
  const now=sheetEvents(true,'all');
  return getState()===state&&JSON.stringify([state.currentBatch,state.receipt])===scope&&state.data===data&&!$('asnShare').disabled&&
   allScans.length===state.scans.length&&allScans.every((e,i)=>e===state.scans[i])&&events.length===now.length&&events.every((e,i)=>e===now[i])&&audit.length===activeWorkAudit().length;
 };
 try{
  const {downloadScanHistory,returnScanHistory}=await import('../export/scan-history-xlsx.js');
  const saved=await downloadScanHistory({host:document.body,scope:state.currentBatch,english:isEnglish(),isCurrent:current,
   project:()=>returnScanHistory({data,events,allScans,audit})});
  if(!saved)notice(printL('검수 기록이 바뀌었어요. 공유를 다시 열어 주세요.','Inspection changed. Reopen Share.'));
 }catch{notice(printL('스캔 이력을 저장하지 못했어요.','Could not download scan history.'),'error');}
};
$('asnPortableExport').onclick=()=>{
 const scope=archiveScope?.(),d=$('asnShareDialog');
 if(!d.open||!scope||d.dataset.scope!==JSON.stringify([scope.batch,scope.receipt]))return;
 d.close();openAsnArchive?.($('asnShare'),scope);
};
$('directReport').onclick=()=>{
 const state=getState(),d=$('asnShareDialog');
 d.close();
 if(d.dataset.scope===JSON.stringify([state.currentBatch,state.receipt]))openAsnReport();
};
for(const [id,kind] of [['print','comparison'],['evidence','history']]){
 $(id).onclick=()=>{
  const state=getState();
  const d=$('asnShareDialog');if(d.dataset.scope!==JSON.stringify([state.currentBatch,state.receipt])){d.close();return;}
  d.close();openPrintDocument(kind);
 };
}
 $('productLabelTrigger').onclick=event=>productLabels.open(event.currentTarget);
 $('discrepancyProducts').onclick=event=>{
  const button=event.target.closest('[data-return-label]');if(button)productLabels.open(button);
 };
 return {
  openLabels:productLabels.open,
  printReturnWorkTotals:(data,stillCurrent,onError)=>{
   if(printSession.busy())return;
   const report=projectReturnWorkPaper(data.works,data.evidence);
   if(report.tooLarge){
    onError(printL('인쇄할 행이 너무 많아요. 작업을 나누어 선택하거나 XLSX로 저장해 주세요.','Too many rows to print. Select fewer works or save as XLSX.'));
    return;
   }
   const target=renderReturnWorkTotals(report,printL);
   printSession.open(target,{
    title:'Beam · '+target.title+' · '+date().slice(0,10),stillCurrent,defer:false,
    onError:()=>onError(printL('인쇄 창을 열지 못했어요.','Could not open the print dialog.')),
   });
  },
  printReturnsComparison:()=>openPrintDocument('comparison'),
  printCompletionReceipt({scope,quantity,label,rows=[]},stillCurrent){
   const line=(name,value)=>'<tr><th scope="row">'+esc(name)+'</th><td>'+esc(value)+'</td></tr>';
   const markup='<article class="print-report"><h1>'+esc(label)+'</h1><table><tbody>'+
    line(printL('작업','Work'),scope)+line(printL('수량','Quantity'),quantity)+
    rows.map(([name,value])=>line(name,value)).join('')+'</tbody></table></article>';
   printSession.open({paper:'portrait',markup},{title:'Beam · '+scope,stillCurrent});
  },
  openReport:(context,stillCurrent,options)=>openCartonPrint(renderInspectionReport(context),context.orderId,stillCurrent,options),
  openDispatch:(context,stillCurrent)=>openCartonPrint(renderOutboundDispatch(context),context.orderId,stillCurrent),
 };
}
