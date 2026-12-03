import { printStatusIcon, printWordmark } from './print-identity.js';
import { productIdentityMarkup } from '../product-identity/view.js';
import { encodeReceiptCode128 } from '../../domain/code128.js';
import { scannedProductLabel } from '../../domain/product-identity.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isBlank=value=>value==null||value==='';
const show=value=>isBlank(value)?'—':value;
const signed=count=>count>0?'+'+count:String(count);
const displayBrand=row=>row.status==='conflict'||row.status==='정보 충돌'?null:row.brand;
// Explicit locales keep the report's order independent of the browser language.
const reportProductOrder=new Intl.Collator(['en','ko'],{numeric:true,sensitivity:'base'});
const printDate=new Intl.DateTimeFormat('en-GB',{year:'numeric',month:'short',day:'numeric'});
const englishStatus=new Map([
 ['일치','Matched'],['부족','Short'],['초과','Excess'],['예정 외','Unexpected'],['정보 충돌','Data conflict'],['식별자 없음','Missing identifier'],
 ['matched','Matched'],['short','Short'],['excess','Excess'],['unexpected','Unexpected'],['conflict','Data conflict'],['unidentified','Missing identifier'],
]);

function orderBarcode(orderId,label='Order No.',allowCompact=false){
 if(typeof orderId!=='string'||!/^[\x20-\x7e]{1,80}$/.test(orderId)||!orderId.trim()){
  return {paper:'portrait',compact:allowCompact,markup:'<section class="pr-pda pr-pda-missing"><b>'+label+'</b><strong class="pr-pda-value">'+escape(show(orderId))+'</strong><small>'+'Barcode unavailable'+'</small></section>'};
 }
 const {runs,modules}=encodeReceiptCode128(orderId);
 // Preserve quiet space and switch paper orientation for longer IDs.
 const landscape=modules*.30>168,paper=landscape?'landscape':'portrait';
 const compact=allowCompact&&!landscape&&modules*.30<=71;
 const width=Math.max(compact?44:112,modules*(landscape?.26:.30)).toFixed(2);
 let x=10,bars='';
 for(const [i,n] of runs.entries()){
  if(i%2===0)bars+='<rect x="'+x+'" y="0" width="'+n+'" height="26"/>';
  x+=n;
 }
 return {paper,compact,markup:'<section class="pr-pda" data-pda-paper="'+paper+'"><b>'+label+'</b>'+
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+modules+' 26" width="'+width+'mm" height="26mm" preserveAspectRatio="none" role="img" aria-label="'+escape('Code 128 · '+orderId)+'"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">'+bars+'</g></svg>'+
  '<strong class="pr-pda-value">'+escape(orderId)+'</strong></section>'};
}

const dayOf=value=>{
 if(value==null||value==='')return null;
 const date=new Date(value);
 return Number.isFinite(date.getTime())?date:null;
};
function calendarMarkup(date){
 if(!date)return '';
 const y=date.getFullYear(),m=date.getMonth(),offset=new Date(y,m,1).getDay();
 const days=new Date(y,m+1,0).getDate();
 return '<section class="pr-calendar" aria-label="Inspection date: '+escape(printDate.format(date))+'"><div><b>Inspected</b><strong>'+escape(printDate.format(date))+'</strong></div><div class="pr-calendar-grid" aria-hidden="true">'+
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat',...Array(offset).fill(''),...Array.from({length:days},(_,i)=>i+1)].map(day=>day===date.getDate()?
   '<span class="pr-calendar-selected">'+day+'<svg viewBox="0 0 24 19"><path d="M2 12C-1 5 6 2 12 2S23 5 22 10 17 18 10 17 1 15 2 10" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg></span>':'<span>'+day+'</span>').join('')+
  '</div></section>';
}
function reportIdentity({title,party=null,partyLabel='Store',work='',quantities=null}){
 const titleText=String(show(party)),length=[...titleText].reduce((width,c)=>width+(/[^\x00-\x7F]/.test(c)?1.75:1),0);
 const caption='<div class="pr-masthead"><div class="pr-title"><h1>'+escape(title)+'</h1><div class="pr-reference">Printed '+escape(printDate.format(new Date()))+'</div></div>'+printWordmark+'</div>';
 return caption+(party===null?'':'<div class="pr-party"><span>'+escape(partyLabel)+'</span><strong class="pr-label-party'+(length>82?' pr-party-long':'')+'" style="--party-size:'+Math.min(35,Math.max(9,720/Math.max(1,length))).toFixed(2)+'pt">'+escape(titleText)+'</strong></div>')+
  (work?'<p class="pr-label-work">'+escape(work)+'</p>':'')+
  (quantities?'<dl class="pr-checked"><dt>Checked / Expected</dt><dd>'+escape(quantities.actual)+' / '+escape(quantities.expected)+'</dd></dl>':'');
}
const externalMarkup=value=>'<dl class="pr-identity-band"><div><dt>External Order No.</dt><dd class="pr-external-value">'+escape(show(value))+'</dd></div></dl>';
export function renderInspectionHeader({mode,orderId,externalId='',party='',partyLabel=mode==='outbound'?'Destination Store':'Store',
 work='',history=false,quantities=null,inspectionAt=null,returnTracking=[],progress=''}){
 if(!['return','outbound','inventory'].includes(mode))throw TypeError('Unsupported inspection workflow');
 const title=({return:'Return',outbound:'Outbound',inventory:'Inventory'}[mode])+(history?' Inspection Scan History':' Inspection Report');
 const barcode=orderBarcode(orderId,mode==='inventory'?'Location':'Internal Order No.',true);
 const identity=reportIdentity({title,party,partyLabel,work,quantities});
 const tracking=mode==='return'&&returnTracking.length?'<dl class="pr-identity-band pr-return-tracking"><div><dt>Return Tracking No.</dt><dd>'+escape(returnTracking.join(' · '))+'</dd></div></dl>':'';
 const metadata='<div class="pr-meta"><div class="pr-identifiers">'+(mode==='inventory'?'':externalMarkup(externalId))+(barcode.compact?barcode.markup+tracking:'')+'</div><div class="pr-meta-side">'+calendarMarkup(dayOf(inspectionAt))+(barcode.compact?progress:'')+'</div></div>'+
  (barcode.compact?'':barcode.markup+tracking+progress);
 return {markup:'<div class="pr-label pr-receipt">'+identity+metadata+'</div>',paper:barcode.paper,title};
}

const verificationRow=row=>!row.held&&!['conflict','정보 충돌','unidentified','식별자 없음'].includes(row.status);
const eventClock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function printProgress(rows,scans,expected){
 if(!expected)return '';
 const planned=new Map(rows.filter(row=>row.key&&row.expected>0&&verificationRow(row)).map(row=>[row.key,row]));
 const matched=rows.reduce((sum,row)=>sum+(verificationRow(row)?Math.min(row.expected,row.actual):0),0);
 const counts=new Map(),markers=[],excess=[];
 let covered=0;
 scans.forEach((scan,index)=>{
  const row=planned.get(scan.key);
  if(!row)return;
  const before=counts.get(scan.key)||0,after=before+scan.qty;
  counts.set(scan.key,after);
  covered+=Math.min(row.expected,after)-Math.min(row.expected,before);
  const x=Math.max(6,Math.min(694,covered/expected*700));
  if(row.actual<row.expected)markers.push('<text x="'+x.toFixed(2)+'" y="14">?</text>');
  if(after>row.expected){
   markers.push('<path d="M'+(x-5).toFixed(2)+' 14l5-9 5 9z"/>');
   const date=dayOf(scan.at);
   if(date)excess.push('Scan '+(index+1)+' · '+eventClock.format(date));
  }
 });
 const timeline='<svg viewBox="0 0 700 25" aria-hidden="true"><path d="M0 20h700" fill="none" stroke="currentColor" stroke-width=".5"/><path d="M0 20h'+(matched/expected*700).toFixed(2)+'" fill="none" stroke="currentColor" stroke-width="2"/>'+markers.join('')+'</svg>';
 const times=excess.slice(0,3).map(time=>'<div>'+escape(time)+'</div>').join('')+(excess.length>3?'<div>+'+(excess.length-3)+' excess scans</div>':'');
 const notes=(markers.some(mark=>mark.startsWith('<text'))?'<div>? Short item scan</div>':'')+times;
 return '<section class="pr-progress"><b>Matched / Expected</b><strong>'+matched+' / '+expected+'</strong>'+timeline+notes+'</section>';
}
export function renderInspectionReport({rows=[],scans=[],...context}){
 const columns=['','Product / Variant','SKU / Barcode','Expected','Checked','Diff.'];
 const widths=[4,38,23,12,12,11];
 const cells=(tag,values,product=null)=>values.map((v,i)=>'<'+tag+(tag==='th'?' scope="col"'+(i===0?' aria-label="Inspection status"':''):'')+
  (i>=columns.length-3?' class="pr-number"':'')+'>'+(i===1&&product?productIdentityMarkup(product.name,displayBrand(product))+escape(v):
   i===0&&product&&v?'<span title="'+escape(v)+'">'+printStatusIcon('warning')+'</span>':escape(v))+'</'+tag+'>').join('');
 let expected=0,actual=0,short=0,over=0,unexpected=0;
 const differencesOnly=context.mode==='return'&&rows.some(row=>row.actual!==row.expected);
 for(const r of rows){
  expected+=r.expected;actual+=r.actual;
  const delta=r.actual-r.expected;
  if(verificationRow(r)){
   if(delta<0)short-=delta;
   else if(delta>0&&r.expected>0)over+=delta;
   else if(delta>0)unexpected+=delta;
  }
 }
 const shown=differencesOnly?rows.filter(row=>row.actual!==row.expected):rows;
 const sorted=shown.map(row=>({row,name:scannedProductLabel(row.name,displayBrand(row)).name}));
 sorted.sort((a,b)=>reportProductOrder.compare(a.name,b.name));
 const body=sorted.map(({row:r})=>{
  const delta=r.actual-r.expected;
  const status=(englishStatus.get(r.status)||'Review')+(r.held?' · Held':'');
  const warning=r.actual!==r.expected||status!=='Matched';
  const detail=['Matched','Short','Excess'].includes(status)?'':' · '+status;
  return '<tr>'+cells('td',[warning?status:'',detail,[r.sku,r.barcode].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' / '),
   r.expected,r.actual,delta?signed(delta):'—'],r)+'</tr>';
 }).join('');
 const header=renderInspectionHeader({...context,quantities:{expected,actual},progress:printProgress(rows,scans,expected)});
 const totals=['',differencesOnly?'Order Total':'Total','',expected,actual,signed(actual-expected)];
 const tile=(kind,label,value)=>'<div><dt>'+printStatusIcon(kind)+' '+label+'</dt><dd>'+String(value).padStart(2,'0')+'</dd></div>';
 const summary='<tr><td colspan="6" class="pr-diff-summary"><dl>'+tile('short','Units Short',short)+tile('over','Units Over',over)+
  (unexpected?tile('warning','Unexpected',unexpected):'')+'</dl></td></tr>';
 const markup='<article class="pr-inspection pr-result">'+header.markup+'<section class="pr-section"><h2 class="pr-items-title">'+(differencesOnly?'Differences':'Items')+' <span>'+new Set(shown.map(r=>r.sku||r.key).filter(Boolean)).size+' SKUs · A–Z</span></h2><table aria-label="Inspection results">'+
  '<colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup>'+
  '<thead><tr>'+cells('th',columns)+'</tr></thead><tbody>'+
  (body||'<tr><td colspan="'+columns.length+'" class="pr-empty">'+'No inspection items'+'</td></tr>')+
  '</tbody><tfoot><tr>'+cells('td',totals)+'</tr>'+summary+'</tfoot></table></section></article>';
 return {...header,markup};
}


// Order-level paperwork is deliberately independent from a carton inspection.
export function renderOutboundDispatch({orderId,externalId='',stores=[],countries=[],cartons=[],fields}){
 const title='Outbound Shipment Summary';
 const enabled=key=>!fields||fields.includes(key);
 const barcode=enabled('internalId')?orderBarcode(orderId,'Internal Order No.',true):{paper:'portrait',markup:''};
 const destination=values=>values.length?values.map(escape).join(' · '):'Not provided';
 const values=[['totalCartons','Total Cartons',cartons.length],
  ['store','Destination Store',destination(stores)],['country','Destination Country',destination(countries)]].filter(([key])=>enabled(key));
 const markup='<article class="pr-inspection pr-dispatch"><div class="pr-label pr-receipt">'+reportIdentity({title,party:enabled('store')?stores.join(' · '):null,partyLabel:'Destination Store'})+'<div class="pr-meta"><div class="pr-identifiers">'+(enabled('externalId')?externalMarkup(externalId):'')+(enabled('internalId')&&barcode.paper==='portrait'?barcode.markup:'')+'</div></div>'+(barcode.paper==='landscape'?barcode.markup:'')+'</div>'+
  (values.length?'<section class="pr-section"><dl class="pr-dispatch-fields">'+values.map(([,name,value])=>'<div><dt>'+name+'</dt><dd>'+value+'</dd></div>').join('')+'</dl></section>':'')+
  (enabled('cartonLabels')?'<section class="pr-section"><h2>Carton Labels</h2><ol class="pr-dispatch-cartons">'+cartons.map(id=>'<li>'+escape(id)+'</li>').join('')+'</ol></section>':'')+'</article>';
 return {title,paper:barcode.paper,markup};
}
