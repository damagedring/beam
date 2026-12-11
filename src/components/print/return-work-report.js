import { printWordmark } from './print-identity.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const display=value=>escape(value||'—');
const groupLimit=5000;
export function projectReturnWorkPaper(works,evidence) {
  const byWork=new Map(works.map(work=>[work.number,{...work,rows:new Map(),units:0,excluded:0}]));
  let units=0,size=0;
  for(const [number,observedId,assignedId,waybill,box,,,,,sku,qty,state,observedAsn,assignedAsn] of evidence) {
    const work=byWork.get(number);
    if(state==='Excluded'){work.excluded+=qty;continue;}
    // Do not disclose arbitrary unverified scanner input or copy the ASN waybill into the physical column.
    const fields=[sku,waybill,box,observedAsn,observedId,assignedAsn,assignedId,state];
    const key=JSON.stringify(fields), row=work.rows.get(key);
    if(row)row.qty+=qty;
    else {
      if(++size>groupLimit)return {tooLarge:true};
      work.rows.set(key,{fields,qty});
    }
    work.units+=qty;
    units+=qty;
  }
  return {works:[...byWork.values()],units};
}

export function renderReturnWorkTotals({works,units},l) {
  const title=l('반품 작업 합산','Return Work Totals');
  const headers=[l('SKU','SKU'),l('스캔 당시 위치','Physical scan context'),l('당시 검수 ASN','Observed ASN'),
    l('배정 ASN','Assigned ASN'),l('실물 수량','Physical units')];
  const details=(a,b,label)=>display(a)+(b?'<br><small>'+escape(label)+' · '+escape(b)+'</small>':'');
  const physical=(waybill,box)=>{
    const parts=[waybill?escape(l('반송장','Waybill'))+' · '+escape(waybill):'',box?escape(l('박스','Box'))+' · '+escape(box):''].filter(Boolean);
    return parts.join('<br>')||'—';
  };
  const printRows=rows=>[...rows.values()].map(({fields:[sku,waybill,box,observedAsn,observedId,assignedAsn,assignedId,state],qty})=>
    '<tr><td>'+escape(sku||l('SKU 미확인','Unknown SKU'))+
    (state==='Unreviewed'?'<br><small>'+escape(l('미검토','Unreviewed'))+'</small>':'')+
    '</td><td>'+physical(waybill,box)+'</td><td>'+details(observedAsn,observedId,l('외부 ID','External ID'))+
    '</td><td>'+details(assignedAsn,assignedId,l('외부 ID','External ID'))+'</td><td class="pr-number">'+qty+'</td></tr>').join('');
  const section=work=>'<section class="pr-section"><h2>'+escape(l('작업 ','Work ')+work.number+(work.workName?' · '+work.workName:''))+
    '</h2>'+(work.workWaybill?'<p>'+escape(l('작업 실물 반송장번호','Work physical return waybill'))+' · <strong>'+escape(work.workWaybill)+'</strong></p>':'')+
    (work.excluded?'<p>'+escape(l('제외 수량','Excluded units'))+' · '+work.excluded+'</p>':'')+
    '<table><colgroup><col style="width:23%"><col style="width:25%"><col style="width:20%"><col style="width:20%"><col style="width:12%"></colgroup><thead><tr>'+
    headers.map((header,i)=>'<th scope="col"'+(i===4?' class="pr-number"':'')+'>'+escape(header)+'</th>').join('')+
    '</tr></thead><tbody>'+(printRows(work.rows)||'<tr><td colspan="5" class="pr-empty">'+escape(l('포함된 스캔 없음','No included scans'))+'</td></tr>')+
    '</tbody><tfoot><tr><td colspan="4">'+escape(l('작업 소계','Work subtotal'))+'</td><td class="pr-number">'+work.units+'</td></tr></tfoot></table></section>';
  const markup='<article class="pr-inspection pr-receipt pr-work-return"><div class="pr-masthead"><div class="pr-title"><h1>'+escape(title)+
    '</h1></div>'+printWordmark+'</div><div class="pr-identity-band"><dl><dt>'+escape(l('실물 합계 · 포함된 스캔','Physical total · included scans'))+
    '</dt><dd data-return-work-total="'+units+'">'+units+' EA</dd></dl></div><p>'+
    escape(l('작업에 기록된 실물을 합산했어요. ASN 예정 수량이나 검수완료 여부를 뜻하지 않아요.','Totals are from recorded physical scans, not ASN expected quantities or inspection completion.'))+
    '</p>'+works.map(section).join('')+'</article>';
  return {paper:'portrait',title,markup};
}
