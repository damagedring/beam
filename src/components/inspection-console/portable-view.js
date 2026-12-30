// Render only a projection already authenticated by the archive reader.
// These tables cannot dispatch scans, restage a Finish, restore, or publish.
export function drawPortableInspection({root,record,l}){
 const doc=root.ownerDocument;
 const make=(tag,text,cls='')=>{
  const node=doc.createElement(tag);
  if(text!==undefined)node.textContent=text;
  node.className=cls;
  return node;
 };
 const outbound=record.workflow==='outbound',inventory=record.workflow==='inventory';
 const managedInventory=inventory&&[1,2].includes(record.portableVersion);
 const blind=record.workflow==='blind-returns',returns=record.workflow==='returns';
 const cartonLayout=outbound||inventory||returns;
 const scope=outbound?record.order+' · '+record.carton:inventory?
  record.location+' · '+(record.carton??l('Location 전체','Whole location')):blind?
  record.store+' · '+(record.untracked?l('반송장 미지정','No waybill assigned'):record.waybill):returns?[record.store,record.receipt].filter(Boolean).join(' · '):record.receipt;
 const workflow=outbound?l('출고검수','Outbound inspection'):inventory?l('로케이션 검수','Inventory inspection'):
  blind?l('블라인드 반품검수','Blind returns inspection'):returns?l('반품검수','Returns inspection'):l('반품 입고','Returns intake');
 const plan=blind?null:record.items.reduce((sum,item)=>sum+item[cartonLayout?3:4],0);
 const actual=record.items.reduce((sum,item)=>sum+(blind?item.quantity:item[cartonLayout?4:5]),0);
 const summary=make('article',undefined,'beam-portable-summary');
 const when=(instant,zone)=>{
  const localized={dateStyle:'medium',timeStyle:'medium',...(zone?{timeZone:zone}:{})};
  const stamp=make('time');
  stamp.dateTime=instant;
  stamp.title=[instant,zone].filter(Boolean).join(' · ');
  try{stamp.textContent=new Intl.DateTimeFormat(l('ko-KR','en-GB'),localized).format(new Date(instant));}
  catch{stamp.textContent=instant;}
  return stamp;
 };
 const metadata=make('small',undefined,'beam-portable-meta');
 metadata.append(l('완료','Completed')+' · ',when(record.completedAt));
 summary.append(make('small',workflow),make('strong',scope),make('span',blind?l('실물 ','Counted ')+actual+' EA':actual+' / '+plan+' EA','beam-portable-total'),metadata);
 root.replaceChildren(summary,make('p',l('읽기 전용 · 현재 검수나 기준데이터는 바뀌지 않아요.','Read only. This does not change current work or reference data.')));
 if(blind)root.append(make('p',record.comparison
  ?l('기준은 당시 엑셀 확인수량이에요. 빈 수량은 0으로 보지 않아요.','Reference quantities come from the original checked workbook. Missing quantities are not zero.')
  :l('실물과 등급만 기록했어요. 기준 수량과의 대조는 없어요.','Only physical counts and grades were recorded. No planned comparison.')));
 if(returns){
  const waybills=[[l('실물 반송장','Physical waybill'),record.physicalWaybill],[l('ASN 반송장','ASN waybill'),record.asnWaybill]].filter(([,value])=>value);
  for(const [label,value] of waybills)root.append(make('p',label+' · '+value));
  const pending=record.events.filter(event=>event.result==='pending').reduce((sum,event)=>sum+event.quantity,0);
  if(pending)root.append(make('p',l('배정 보류 ','Pending assignment ')+pending+' EA'));
  if(record.followUp?.length){
   const later=make('section',undefined,'beam-portable-follow-up');
   later.append(make('h3',l('기록된 후속 조치','Recorded follow-up')));
   const actions=make('ul',undefined,'beam-portable-list');
   const labels={reported:l('고객사 전달','Report sent to customer'),
    'new-reference':l('새 전산 수신','Revised order received'),
    'confirmed-original':l('기존 전산 확정','Original order confirmed'),
    'adjustment-requested':l('재고 조정 요청','Inventory adjustment requested'),
    adjusted:l('재고 조정 확인','Inventory adjustment verified')};
   for(const step of record.followUp){
    const line=make('li');line.append(make('strong',labels[step.stage]),when(step.at));actions.append(line);
   }
   later.append(actions);root.append(later);
  }
  if(record.omissions.includes('uncapturedActions'))root.append(make('p',
   l('확정 당시 입력을 보여요. 과거의 모든 작업 동작이 남아 있는 건 아니에요.','Showing confirmation evidence. Some prior actions were not captured.')));
 }
 if(managedInventory)root.append(make('p',record.omissions.includes('pastePhysicalTime')?
  l('재검수와 취소 기록을 포함해요. 붙여넣은 행은 가져온 시각과 행 번호를 보여요.','Includes recheck and undo history. Pasted rows show import time and row number.'):
  l('원래 입력, 재검수, 취소 기록을 보여요.','Showing original inputs, rechecks and undone entries.')));
 else if(inventory)root.append(make('p',record.omissions.includes('pastePhysicalTime')?
  l('붙여넣은 행에는 실제 스캔 시간이 없어요. 가져온 시각과 행 번호를 보여요.','Pasted rows have no original scan time. Showing import time and row number.'):
  l('완료에 남은 입력을 보여요. 취소한 입력은 포함되지 않아요.','Showing retained inputs. Undone inputs are not included.')));
 if(cartonLayout){
  const difference=record.outcome==='difference';
  root.append(make('p',difference?l('완료 당시 차이가 있었어요.','Difference recorded at completion.'):l('완료 당시 일치했어요.','Matched at completion.')));
  if(record.originalCompletedAt!==record.completedAt){
   const original=make('p');original.append(l('원래 완료','Original completion')+' · ',when(record.originalCompletedAt));root.append(original);
  }
 }
 const controls=make('div',undefined,'work-folder-nav');
 const compare=make('button',blind&&!record.comparison?l('실물 내역','Physical counts'):l('당시 대조','Original comparison'),'work-folder-tertiary');
 const scanHistory=make('button',l('스캔 기록','Scan history'),'work-folder-tertiary');
 const fieldsButton=make('button',l('보존된 필드','Recovered fields'),'work-folder-tertiary');
 const results=make('section'),navigation=make('nav',undefined,'work-folder-nav');
 navigation.setAttribute('aria-label',l('기록 페이지','Record pages'));
 const previous=make('button',l('이전','Previous'),'work-folder-tertiary');
 const next=make('button',l('다음','Next'),'work-folder-tertiary');
 const position=make('span'); position.setAttribute('role','status');
 for(const button of [compare,scanHistory,fieldsButton,previous,next])button.type='button';
 controls.append(compare,scanHistory,fieldsButton);navigation.append(previous,position,next);
 root.append(controls,results,navigation);
 const chunks=50;
 const intakeItems=cartonLayout||blind?null:new Map(record.items.map(item=>[item[0],item]));
 const managedScans=managedInventory?new Map(record.audit.filter(action=>action.kind==='scan').map(action=>[action.event.id,action.event])):null;
 const inventoryActionLabel=action=>({
  scan:l('입력','Input'),undo:l('되돌림','Undo'),reconcile:l('재검수','Recheck'),reclassify:l('기준 재대조','Reference reclassification'),
  'box-open':l('작은 박스 열기','Inner box opened'),'box-close':l('작은 박스 닫기','Inner box closed'),
 })[action.kind];
 function managedActionDetail(action){
  if(action.kind==='reclassify')return l('분류 변경 ','Reclassified ')+action.changes.length;
  if(action.kind==='reconcile')return [l('유지 ','Kept ')+action.kept.length,l('분리 ','Separated ')+action.separated.length].join(' · ');
  return '';
 }
 const returnItems=new Map();
 if(returns)for(const item of record.items){
  const [sku,barcode]=item;
  if(item[5])continue;
  for(const code of new Set([sku,barcode].filter(Boolean)))returnItems.set(code,returnItems.has(code)?null:item);
 }
 const historicalRows=record.comparison?.rows.map(row=>({...row,actual:0}));
 if(historicalRows){
  const bySku=new Map(historicalRows.map(row=>[row.sku,row]));
  for(const {sku,quantity} of record.items){
   if(!bySku.has(sku)){
    const row={sku,checked:null,source:null,actual:0};
    historicalRows.push(row);bySku.set(sku,row);
   }
   bySku.get(sku).actual+=quantity;
  }
 }
 let view='comparison',page=0;

 function comparison(item){
  if(blind){
   const line=make('li');
   if(historicalRows){
    const expected=item.checked===null?l('기준 미확인','Reference unavailable'):l('기준 ','Reference ')+item.checked+' EA';
    const info=[expected,l('실물 ','Counted ')+item.actual+' EA'];
    if(item.checked!==null){
     const diff=item.actual-item.checked;
     info.push(diff<0?l('부족 ','Short ')+(-diff)+' EA':diff>0?l('초과 ','Over ')+diff+' EA':l('일치','Match'));
    }
    line.append(make('strong',item.sku),make('small',info.join(' · ')));
    if(item.source)line.append(make('small',item.source));
    return line;
   }
   const grade=item.condition==='SELLABLE'?l('가용','Sellable'):l('불용','Non-sellable');
   line.append(make('strong',item.sku),make('small',[grade+' '+item.grade,item.quantity+' EA'].join(' · ')));
   return line;
  }
  const [code,sku,name]=cartonLayout?[item[1],item[0],item[2]]:item;
  const expected=item[cartonLayout?3:4],seen=item[cartonLayout?4:5];
  const line=make('li');
  line.append(make('strong',name||sku||code||l('미확인 상품','Unverified item')),
    make('small',[sku,code,l('예정 ','Expected ')+expected+' EA',l('실물 ','Counted ')+seen+' EA'].filter(Boolean).join(' · ')));
  return line;
 }
 function chronology(item,ordinal){
  const line=make('li');
  if(outbound){
   const titles={scan:l('스캔','Scan'),adjust:l('수량 수정','Count corrected'),undo:l('되돌림','Undo'),reclassify:l('기준 재대조','Reference reclassification'),
     'box-open':l('작은 박스 열기','Inner box opened'),'box-close':l('작은 박스 닫기','Inner box closed')};
   const quantity=item.kind==='scan'?(item.unit==='case'?'FULL · ':'')+item.quantity+' EA':
    item.kind==='adjust'?item.before+' → '+item.quantity+' EA':item.kind==='undo'?item.before+' → 0 EA':'';
   line.value=item.sequence;
   line.append(make('strong',[titles[item.kind],item.product?.name,item.product?.sku,quantity].filter(Boolean).join(' · ')),
    when(new Date(item.at).toISOString(),item.timezone));
   if(item.innerBox)line.append(make('small',l('작은 박스 ','Inner box ')+item.innerBox));
   if(item.kind==='reclassify')line.append(make('small',[l('미확인 → 정상','Unverified → Accepted'),item.product.barcode,l('스캔 #','Scan #')+item.scanSequence].filter(Boolean).join(' · ')));
  }else if(blind){
   line.value=item.sequence;
   line.append(make('strong',[item.sku,item.grade,item.quantity+' EA'].join(' · ')),when(item.at));
  }else if(returns){
   if(item.sequence!==null)line.value=item.sequence;
   const allocation=item.result==='pending'?l('배정 보류','Pending assignment'):item.assignedAsn;
   const source=item.observedAsn&&item.observedAsn!==item.assignedAsn?
    l('처음 확인 ','Originally observed ')+item.observedAsn:'';
   const frozen=returnItems.get(item.sku||item.barcode);
   const product=[frozen?.[2],item.sku||frozen?.[0]].filter(Boolean).join(' · ');
   line.append(make('strong',[product||l('상품 식별 미확인','Item identity unavailable'),item.quantity+' EA',allocation].filter(Boolean).join(' · ')));
   const detail=[source,item.grade,item.carton].filter(Boolean);
   if(detail.length)line.append(make('small',detail.join(' · ')));
   if(item.at)line.append(when(item.at,item.timezone));
  }else if(managedInventory){
   const event=item.kind==='scan'?item.event:item.kind==='undo'?managedScans.get(item.scanId):null;
   if(event){
    const {observation:{recordedAt,timeZone,method,importRow,product,result}}=event;
    const label=product?.name||product?.sku||product?.barcode||l('미확인 상품','Unverified item');
    const quantity=(event.unit==='FULL'?'FULL · ':'')+event.quantity+' EA';
    const type=item.kind==='undo'?inventoryActionLabel(item):method==='paste'?l('붙여넣기','Pasted'):method==='camera'?l('카메라','Camera'):inventoryActionLabel(item);
    const note=make('small',undefined,'beam-portable-meta');
    if(item.kind==='scan'&&importRow!==null)note.append(l('원본 행 ','Source row ')+importRow+' · ');
    note.append(when(new Date(item.kind==='scan'?recordedAt:item.at).toISOString(),item.kind==='scan'?timeZone:undefined));
    const state=item.kind==='scan'?(result==='excess'?l('초과','Excess'):result==='unexpected'?l('예정 외','Not planned'):''):'';
    line.append(make('strong',[type,label,quantity,state].filter(Boolean).join(' · ')),note);
    if(event.innerBox)line.append(make('small',l('작은 박스 ','Inner box ')+event.innerBox));
   }else{
    line.append(make('strong',[inventoryActionLabel(item),l('작은 박스 ','Inner box ')+item.innerBox,managedActionDetail(item)].filter(Boolean).join(' · ')),
     when(new Date(item.at).toISOString()));
    if(item.kind==='reclassify'){
     for(const {observation} of item.changes.slice(0,20))line.append(make('small',[observation.product.name,observation.product.sku,observation.product.barcode,
      observation.result==='excess'?l('초과','Excess'):l('정상','Accepted')].filter(Boolean).join(' · ')));
     if(item.changes.length>20)line.append(make('small',l('외 ','Additional ')+(item.changes.length-20)));
    }
   }
   line.value=ordinal;
  }else if(inventory){
   const {observation:{recordedAt,timeZone,method,importRow,product,result},sequence}=item;
   const type=method==='paste'?l('붙여넣기','Pasted'):method==='camera'?l('카메라','Camera'):l('입력','Input');
   const label=product?.name||product?.sku||product?.barcode||l('미확인 상품','Unverified item');
   const note=make('small',undefined,'beam-portable-meta');
   const state=result==='excess'?l('초과','Excess'):result==='unexpected'?l('예정 외','Not planned'):'';
   if(importRow!==null)note.append(l('원본 행 ','Source row ')+importRow+' · ');
   note.append(when(new Date(recordedAt).toISOString(),timeZone));
   line.value=sequence;
   line.append(make('strong',[type,label,'1 EA',state].filter(Boolean).join(' · ')),note);
  }else{
   const [,sequence,code,at,zone,input]=item; line.value=sequence;
   const product=intakeItems.get(code);
   line.append(make('strong',[product?.[2],code,input!==code?input:'','1 EA'].filter(Boolean).join(' · ')),when(at,zone));
  }
  return line;
 }
 function recordedFields(items){
  const wrapper=make('div',undefined,'beam-portable-recovered');wrapper.tabIndex=0;
  wrapper.setAttribute('role','region');wrapper.setAttribute('aria-label',l('보존된 검수 필드','Recovered inspection fields'));
  const info=make('p',l('원본 RAW 없음 · 보존된 검수 필드만 표시합니다.','Original RAW unavailable · Recovered fields only.'));
  const grid=make('table',undefined,'beam-portable-field-grid'),head=make('thead'),heading=make('tr'),body=make('tbody');
  const labels={sku:l('상품 코드','SKU'),barcode:l('상품 바코드','Product barcode'),name:l('상품명','Product name'),quantity:l('기록 수량','Recorded quantity'),unit:l('단위','Unit'),innerBox:l('작은 박스','Inner box'),before:l('수정 전 수량','Previous quantity'),grade:l('등급','Grade'),scope:l('검수 범위','Scope'),carton:l('박스','Carton'),observed:l('확인 ASN','Observed ASN'),input:l('입력값','Scanned input'),status:l('기록 상태','Recorded status'),action:l('기록 동작','Recorded action'),at:l('기록 시각','Recorded time')};
  const keys=blind?['sku','quantity','grade','scope','at']:returns?['sku','barcode','name','quantity','grade','scope','observed','carton','status','at']:
   outbound?['sku','barcode','name','quantity','before','scope','carton','action','at']:managedInventory?['sku','barcode','name','quantity','unit','scope','carton','innerBox','input','status','action','at']:inventory?['sku','barcode','name','quantity','scope','carton','input','status','at']:['sku','barcode','name','quantity','scope','input','at'];
  for(const key of keys){const th=make('th',labels[key]);th.scope='col';heading.append(th);}head.append(heading);
  const valueOf=item=>{
   if(blind)return {sku:item.sku,quantity:item.quantity,grade:item.grade,scope:record.untracked?null:record.waybill,at:item.at};
   if(returns){const product=returnItems.get(item.sku||item.barcode);return {sku:item.sku,barcode:item.barcode,name:product?.[2],quantity:item.quantity,grade:item.grade,scope:item.assignedAsn,observed:item.observedAsn,carton:item.carton,status:item.result==='pending'?l('배정 보류','Pending assignment'):l('배정됨','Assigned'),at:item.at};}
   if(outbound)return {sku:item.product?.sku,barcode:item.product?.barcode,name:item.product?.name,quantity:item.quantity,before:item.before,scope:record.order,carton:record.carton,action:({scan:l('스캔','Scan'),adjust:l('수량 수정','Count corrected'),undo:l('되돌림','Undo'),reclassify:l('기준 재대조','Reference reclassification'),'box-open':l('작은 박스 열기','Inner box opened'),'box-close':l('작은 박스 닫기','Inner box closed')})[item.kind],at:new Date(item.at).toISOString()};
   if(managedInventory){
    const event=item.kind==='scan'?item.event:item.kind==='undo'?managedScans.get(item.scanId):null;
    const observation=event?.observation??(item.kind==='reclassify'&&item.changes.length===1?item.changes[0].observation:null);
    const status=item.kind==='undo'?l('취소','Canceled'):({accepted:l('정상','Accepted'),excess:l('초과','Excess'),unexpected:l('예정 외','Not planned')})[observation?.result];
    return {sku:observation?.product?.sku,barcode:observation?.product?.barcode,name:observation?.product?.name,
     quantity:event?.quantity,unit:event?.unit,scope:record.location,carton:record.carton,innerBox:event?.innerBox??item.innerBox,
     input:item.kind==='scan'?event?.input:null,status,action:[inventoryActionLabel(item),managedActionDetail(item)].filter(Boolean).join(' · '),
     at:new Date(item.kind==='scan'?observation.recordedAt:item.at).toISOString()};
   }
   if(inventory){const observation=item.observation;return {sku:observation.product?.sku,barcode:observation.product?.barcode,name:observation.product?.name,quantity:item.quantity,scope:record.location,carton:record.carton,input:item.input,status:({accepted:l('정상','Accepted'),excess:l('초과','Excess'),unexpected:l('예정 외','Not planned')})[observation.result]??observation.result,at:new Date(observation.recordedAt).toISOString()};}
   const [,,code,at,,input]=item,product=intakeItems.get(code);return {sku:product?.[1],barcode:code,name:product?.[2],quantity:1,scope:record.receipt,input,at};
  };
  for(const item of items){const value=valueOf(item),tr=make('tr');for(const key of keys){const field=value[key],td=make('td',field==null?'':String(field));if(field==null||field===''){td.classList.add('unavailable');td.setAttribute('aria-label',l('기록 없음','Not recorded'));}tr.append(td);}body.append(tr);}
  grid.append(head,body);wrapper.append(grid);return [info,wrapper];
 }
 function paint(){
  const history=view!=='comparison';
  const source=history?(outbound?record.actions:managedInventory?record.audit:record.events):(historicalRows??record.items);
  const pages=Math.max(1,Math.ceil(source.length/chunks));
  page=Math.min(pages-1,Math.max(0,page));
  const slice=source.slice(page*chunks,(page+1)*chunks);
  if(view==='fields')results.replaceChildren(...recordedFields(slice));
  else{const list=make(history?'ol':'ul',undefined,'beam-portable-list');list.append(...slice.map((item,index)=>history?chronology(item,page*chunks+index+1):comparison(item)));results.replaceChildren(list);}
  compare.setAttribute('aria-pressed',String(view==='comparison'));
  scanHistory.setAttribute('aria-pressed',String(view==='history'));
  fieldsButton.setAttribute('aria-pressed',String(view==='fields'));
  previous.disabled=page===0;next.disabled=page+1===pages;
  navigation.hidden=pages===1;position.textContent=(page+1)+' / '+pages;
 }
 compare.onclick=()=>{view='comparison';page=0;paint();};
 scanHistory.onclick=()=>{view='history';page=0;paint();};
 fieldsButton.onclick=()=>{view='fields';page=0;paint();};
 previous.onclick=()=>{page--;paint();};next.onclick=()=>{page++;paint();};
 paint();
}
