import {readLegacyCheckedWorkbook,legacyRowLimit} from '../../import/legacy-checked-workbook.js';
import {compareLegacyChecks,referenceGradesText,validLegacyReference} from './physical-legacy-comparison.js';

export function bindPhysicalLegacyReference({$,node,l,getActive,apply}) {
  const form=$('physicalLegacyForm'), file=$('physicalLegacyFile'), sheet=$('physicalLegacySheet');
  const preview=$('physicalLegacyPreview'), status=$('physicalLegacyStatus'), confirm=$('physicalLegacyApply');
  const compare=$('physicalLegacyCompare'), label=$('physicalLegacyName'), detach=$('physicalLegacyDetach');
  const disclosure=$('physicalLegacyReference'), receipt=$('physicalReferenceResults');
  const review=$('physicalReview'), recorded=$('physicalRows'), filter=$('physicalReferenceFilter');
  const filterWrap=$('physicalReferenceFilterWrap'), heading=$('physicalResultsTitle');
  let receiptOpen=false, productFor=()=>null;
  const showReceipt=()=>!!(current?.fieldInspection&&current.legacyReference);
  let token=0, fileToken=0, key=null, pending=null, current=null, readRows=()=>[];
  function resetPreview(){
    ++token;pending=null;preview.replaceChildren();confirm.hidden=true;status.textContent='';
  }
  function reset(){
    ++fileToken;resetPreview();form.reset();sheet.replaceChildren();disclosure.open=false;
  }
  function table(rows, initial=false) {
    const tr=node('tr'), thead=node('thead'), tbody=node('tbody'), table=node('table');
    table.className='sheet';
    const showName=rows.some(row=>row.name);
    const showGrade=rows.some(row=>row.gradeRows);
    const identity=['SKU',...(showName?[l('제품명','Product name')]:[]),...(showGrade?[l('엑셀 등급','Excel grade')]:[])];
    for (const caption of initial?[...identity,l('엑셀 확인수량','Historical checked'),l('원본 셀','Source cell')]:
      [...identity,l('예정 (엑셀)','Expected (Excel)'),l('실물','Counted'),l('차이','Difference')]) {
      const th=node('th',caption);th.scope='col';tr.append(th);
    }
    thead.append(tr);
    table.append(thead,tbody);
    const wrapper=node('div');wrapper.className='inspection-results-scroll';wrapper.append(table);
    const pageSize=50;
    let page=0;
    const pager=node('div'), back=node('button',l('이전','Previous')), next=node('button',l('다음','Next')), position=node('output');
    back.type=next.type='button';
    function draw(){
      const start=page*pageSize;
      tbody.replaceChildren(...rows.slice(start,start+pageSize).map(row=>{
        const line=node('tr');
        if(!initial)line.dataset.referenceState=row.delta===null?'review':row.delta>0?'excess':row.delta<0?'progress':'complete';
        const item=[row.sku,...(showName?[row.name??'—']:[]),...(showGrade?[row.gradeRows?referenceGradesText(row.gradeRows,l):'—']:[])];
        const values=initial?[...item,row.checked??'—',row.source]:
          [...item,row.planned??'—',row.actual,row.delta===null?(row.source?l('수량 미정','Qty unknown'):l('예정 외','Unplanned')):row.delta>0?'+'+row.delta:row.delta];
        for(const value of values)line.append(node('td',String(value)));
        return line;
      }));
      position.textContent=(start+1)+'–'+Math.min(start+pageSize,rows.length)+' / '+rows.length;
      back.disabled=page===0;
      next.disabled=start+pageSize>=rows.length;
    }
    back.onclick=()=>{if(!back.disabled){page--;draw();}};
    next.onclick=()=>{if(!next.disabled){page++;draw();}};
    if(rows.length>pageSize){pager.append(back,position,next);wrapper.append(pager);}
    draw();
    return wrapper;
  }
  form.oninput=resetPreview;
  file.onchange=async()=>{
    resetPreview();sheet.replaceChildren();
    const selected=file.files[0], thisFileToken=++fileToken, workKey=getActive()?.key;
    if(!selected||!workKey)return;
    const currentFile=()=>thisFileToken===fileToken&&file.files[0]===selected&&getActive()?.key===workKey;
    try {
      const names=await readLegacyCheckedWorkbook(selected);
      if(!currentFile())return;
      const placeholder=node('option',l('상세 시트 선택','Select detail sheet'));placeholder.value='';
      sheet.append(placeholder);
      for(const name of names){ const opt=node('option',name);opt.value=name;sheet.append(opt); }
    } catch {if(currentFile())status.textContent=l('엑셀을 읽지 못했어요. .xlsx 파일을 다시 확인해 주세요.','Could not read this .xlsx file.');}
  };
  form.onsubmit=async event=>{
    event.preventDefault();resetPreview();
    const active=getActive(), selected=file.files[0], thisToken=token;
    if(!active||active.finishedAt||!selected)return;
    const selection={sheet:sheet.value,first:Number($('physicalLegacyFirst').value),last:Number($('physicalLegacyLast').value),
      skuColumn:$('physicalLegacySku').value.trim().toUpperCase(),qtyColumn:$('physicalLegacyQty').value.trim().toUpperCase()};
    try {
      const rows=await readLegacyCheckedWorkbook(selected,selection);
      if(token!==thisToken||getActive()?.key!==active.key)return;
      const reference={file:selected.name.slice(0,255),rows};
      if(!validLegacyReference(reference))throw Error('Invalid reference.');
      pending={key:active.key,reference};
      status.textContent=l('상세 시트의 SKU와 확인수량을 확인하세요. 최대 ','Check the selected SKUs and checked quantities. Maximum ')+legacyRowLimit;
      preview.replaceChildren(table(rows,true));confirm.hidden=false;
    } catch {
      if(token===thisToken)status.textContent=l('범위·열·중복 SKU를 확인해 주세요. 수식은 값으로 저장해야 해요.','Check the range, columns and duplicate SKUs. Save formulas as values.');
    }
  };
  confirm.onclick=()=>{if(pending)apply(pending.key,pending.reference);};
  detach.onclick=()=>{const active=getActive();if(active&&!active.finishedAt)apply(active.key,null);};
  const numberLabels=()=>[l('예정','Expected'),l('실물','Counted'),l('차이','Difference')];
  function receiptRow(row) {
    const line=node('tr'), product=productFor(row.sku);
    const tone=row.delta===null?(row.source?'review':'unexpected'):row.delta>0?'excess':row.delta<0?'progress':'complete';
    const status={review:l('수량 미정','Qty unknown'),unexpected:l('예정 외','Unplanned'),excess:l('초과','Excess'),
      progress:l('부족','Short'),complete:l('일치','Match')}[tone];
    line.dataset.referenceState=tone;
    if(row.delta>0)line.dataset.resultsDelta='over';
    if(row.delta<0)line.dataset.resultsDelta='short';
    if(row.actual>0)line.dataset.resultsScanned='';
    const code=node('td');code.className='mono comparison-code';
    if(product?.barcode&&product.barcode!==row.sku)code.append(node('span',product.barcode));
    const sku=node('div',row.sku);sku.className='small';code.append(sku);
    const title=node('td'), name=node('span',row.name||product?.name||row.sku);
    title.className='name';name.className='product-name-inline';
    const identity=node('div'), meta=node('div');
    identity.className='inspection-product-identity';meta.className='inspection-product-meta small mono';
    if(product?.barcode&&product.barcode!==row.sku)meta.append(node('span',product.barcode));
    meta.append(node('span',row.sku));identity.append(name,meta);title.append(identity);
    if(row.gradeRows){
      const grades=node('div',referenceGradesText(row.gradeRows,l));grades.className='small';title.append(grades);
    }
    line.append(code,title);
    const values=[row.planned?.toLocaleString()??'—',row.actual.toLocaleString(),
      row.delta===null?'—':(row.delta>0?'+':'')+row.delta.toLocaleString()];
    for(const [i,label] of numberLabels().entries()){
      const cell=node('td');cell.className='num';cell.dataset.comparisonLabel=label;
      const entry=node('span',values[i]);if(i===2)entry.className='results-delta';
      cell.append(entry);line.append(cell);
    }
    const verdict=node('td',status);verdict.className='comparison-status status-cell';line.append(verdict);
    return line;
  }
  function drawReceipt(){
    if(!showReceipt()||!receiptOpen)return;
    const ref=current.legacyReference;
    const {rows,unresolvedUnits}=compareLegacyChecks(ref.rows,readRows());
    const filtered=filter.value==='ok'?rows.filter(row=>row.delta===0)
      :filter.value==='mismatch'?rows.filter(row=>row.delta!==0):rows;
    const wrap=node('div');wrap.className='tablewrap comparison-ledger inspection-results-scroll';
    wrap.tabIndex=0;wrap.setAttribute('role','region');
    wrap.setAttribute('aria-label',l('기준 엑셀 검수 결과','Excel comparison results'));
    const grid=node('table'),head=node('thead'), captions=node('tr'), body=node('tbody');
    for(const [i,label] of [l('바코드 / SKU','Barcode / SKU'),l('제품명','Product'),...numberLabels(),l('상태','Status')].entries()){
      const th=node('th',label);th.scope='col';if(i>=2&&i<=4)th.className='num';captions.append(th);
    }
    head.append(captions);grid.append(head,body);wrap.append(grid);
    let page=0;
    const size=50, pager=node('div'), prev=node('button',l('이전','Previous')), next=node('button',l('다음','Next')), count=node('output');
    pager.className='data-pager';prev.type=next.type='button';pager.append(prev,count,next);pager.hidden=filtered.length<=size;
    const draw=()=>{
      body.replaceChildren(...filtered.slice(page*size,(page+1)*size).map(receiptRow));
      prev.disabled=page===0;next.disabled=(page+1)*size>=filtered.length;
      count.textContent=(page*size+1)+'–'+Math.min((page+1)*size,filtered.length)+' / '+filtered.length;
    };
    prev.onclick=()=>{if(page>0){page--;draw();wrap.scrollTop=0;}};
    next.onclick=()=>{if(!next.disabled){page++;draw();wrap.scrollTop=0;}};
    draw();
    const empty=node('p',filter.value==='ok'?l('일치한 품목이 없어요.','No matched items.'):l('불일치한 품목이 없어요.','No differences.'));
    empty.className='physical-results-meta';empty.hidden=!!filtered.length;
    wrap.hidden=!filtered.length;
    const source=node('small',l('기준 엑셀: ','Reference Excel: ')+ref.file);source.title=ref.file;source.className='physical-results-meta physical-results-source';
    const unresolved=node('p',l('SKU 미확인 실물: ','Counted, unknown SKU: ')+unresolvedUnits+' EA');
    unresolved.className='physical-results-meta';unresolved.hidden=!unresolvedUnits||filter.value==='ok';
    receipt.replaceChildren(wrap,empty,pager,unresolved,source);
  }
  filter.onchange=drawReceipt;
  function paintComparison() {
    compare.replaceChildren();
    const ref=current?.legacyReference;
    if(!disclosure.open||!ref)return;
    const comparison=compareLegacyChecks(ref.rows,readRows());
    const exceptions=comparison.rows.filter(row=>row.delta!==0);
    const note=l('예정수량은 연결된 엑셀의 기준수량이에요. —는 확인할 수 없는 값이에요. 대조 자료는 이 브라우저에만 저장돼요.','Expected comes from the attached Excel reference. — means unknown. The comparison reference stays in this browser.');
    compare.append(node('p',note),table([...exceptions,...comparison.rows.filter(row=>row.delta===0)]));
    if(comparison.unresolvedUnits)compare.append(node('p',l('SKU 미확인 실물: ','Counted, unknown SKU: ')+comparison.unresolvedUnits+' EA'));
  }
  disclosure.ontoggle=paintComparison;
  return {
    openReceipt(){receiptOpen=true;drawReceipt();},
    closeReceipt(){receiptOpen=false;},
    paint(active,actualRows,lookup=()=>null) {
      if((active?.key??null)!==key){key=active?.key??null;reset();filter.value='all';}
      current=active;readRows=actualRows;productFor=lookup;
      const receiptMode=showReceipt();
      receipt.hidden=filterWrap.hidden=!receiptMode;
      disclosure.hidden=receiptMode;recorded.hidden=receiptMode;
      review.classList.toggle('inspection-results-filtered',receiptMode);
      if(receiptMode){
        const order=active.legacyReference.order;
        heading.textContent=[active.store,order?.grade].filter(Boolean).join(' · ');
        drawReceipt();
      }else{
        heading.textContent=l('기록한 제품','Counted products');
        receipt.replaceChildren();
      }
      const ref=active?.legacyReference;
      form.hidden=!active||!!active.finishedAt;
      detach.hidden=form.hidden||!ref;
      disclosure.querySelector('summary > span').textContent=ref?l('기준 엑셀 대조','Compare with reference Excel'):
        l('이전 엑셀과 대조','Compare with earlier Excel');
      label.textContent=ref?.file??l('연결 안 됨','Not attached');
      paintComparison();
    }, resetPreview
  };
}
