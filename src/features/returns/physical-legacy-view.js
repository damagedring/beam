import {readLegacyCheckedWorkbook,legacyRowLimit} from '../../import/legacy-checked-workbook.js';
import {compareLegacyChecks,referenceGradesText,validLegacyReference} from './physical-legacy-comparison.js';

export function bindPhysicalLegacyReference({$,node,l,getActive,apply}) {
  const form=$('physicalLegacyForm'), file=$('physicalLegacyFile'), sheet=$('physicalLegacySheet');
  const preview=$('physicalLegacyPreview'), status=$('physicalLegacyStatus'), confirm=$('physicalLegacyApply');
  const compare=$('physicalLegacyCompare'), label=$('physicalLegacyName'), detach=$('physicalLegacyDetach');
  const disclosure=$('physicalLegacyReference');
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
    paint(active,actualRows) {
      if((active?.key??null)!==key){key=active?.key??null;reset();}
      current=active;readRows=actualRows;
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
