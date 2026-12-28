const formatters=new Map();
function activityClock(language){
 const locale=language==='ko'?'ko-KR':'en-GB';
 if(!formatters.has(locale))formatters.set(locale,{
  time:new Intl.DateTimeFormat(locale,{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'}),
  day:new Intl.DateTimeFormat(locale,{weekday:'short'}),
 });
 return formatters.get(locale);
}
export function activityDateLabel(date,language){
 const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 const weekday=activityClock(language).day.format(date);
 return day+' ('+weekday+')';
}
export function activityCellState(e,ledger,language,tr){
 if(e.outsideStore)return {kind:'unknown',symbol:'?',label:language==='en'?'Not on any ASN for this store':'선택 매장 전체 ASN에 미등록'};
 if(ledger&&e.held&&!e.assignedReceipt)return {kind:'hold',symbol:'Ⅱ',label:language==='en'?'Another ASN may match':'다른 ASN 혼입 후보 · 배정 확인'};
 if(ledger&&e.scanOutcome==='held')return {kind:'hold',symbol:'Ⅱ',label:language==='en'?'Held at scan time':'입력 당시 보류'};
 if(ledger&&e.scanOutcome==='accepted')return {kind:'accepted',symbol:'✓',label:language==='en'?'Scan accepted':'스캔 정상 등록'};
 if(ledger&&e.scanOutcome==='excess')return {kind:'excess',symbol:'⚠︎',label:language==='en'?'This entry exceeded the expected quantity':'이 입력부터 예정 수량 초과'};
 if(ledger&&e.scanOutcome==='unknown')return {kind:'unknown',symbol:e.sku?'⚠︎':'?',label:e.scope==='carton'?(language==='en'?'Not expected in this scope':'현재 검수 범위의 예정 외 상품'):(language==='en'?'Entry not on the selected order':'현재 ASN에 없는 입력')};
 if(ledger&&e.scanOutcome==='conflict')return {kind:'review',symbol:'⚠︎',label:language==='en'?'Product identifiers conflict':'상품 식별 정보 충돌'};
 const count=Number.isFinite(e.expected)&&Number.isFinite(e.actual)?` · ${e.actual} / ${e.expected} EA`:'';
 if(e.held)return {kind:'hold',symbol:'Ⅱ',label:language==='en'?'On hold · Assign an ASN':'보류 · ASN 배정 필요'};
 if(e.status==='일치')return {kind:'complete',symbol:'O',label:(language==='en'?'Quantity matched':'수량 일치')+count};
 if(e.status==='부족')return {kind:'progress',symbol:'◔',label:(language==='en'?'Inspection in progress':'검수 진행 중')+count+(language==='en'?` · ${e.expected-e.actual} remaining`:` · ${e.expected-e.actual}개 남음`)};
 if(e.status==='초과')return {kind:'excess',symbol:'⚠︎',label:tr(e.status)+count};
 if(e.status==='예정 외')return {kind:'unknown',symbol:'⚠︎',label:(language==='en'?'Unverified barcode':'미확인 바코드')+count};
 if(e.pending||e.status==='입력 기록 유지')return {kind:'waiting',symbol:'…',label:language==='en'?'Waiting for ASN · Entry preserved':'ASN 선택 대기 · 입력 기록 유지'};
 return {kind:'review',symbol:'?',label:tr(e.status)};
}


export function activityMarkup(events,compact,{language,historyPage,state,tr,esc,beamIcon,productIdentityMarkup,recentLabel,rowsOnly}){
 const columns=compact?(language==='en'?['Product','Qty','Timestamp','Status']:['제품명','수량','타임스탬프','상태']):(language==='en'?['#','Barcode','SKU','Product','Qty','Timestamp','Status']:['#','Barcode','SKU','제품명','수량','타임스탬프','상태']);
 const head='<thead><tr>'+columns.map((label,i)=>'<th scope="col" class="'+(compact?'compact-col-'+(i+1):'sheet-col-'+i)+'">'+esc(label)+'</th>').join('')+'</tr></thead>';
 const body=events.map((e,i)=>{const visual=activityCellState(e,true,language,tr);
 const mixCandidate=compact&&visual.kind==='excess'&&e.reallocatable;
 const statusLabel=mixCandidate?(language==='en'?'Excess input · May belong to another ASN':'초과 입력 · 다른 ASN 혼입 가능성'):visual.label;
 const moveExcess=visual.kind==='excess'&&e.reallocatable&&e.canAssign&&!e.priorWork;
 const moveLabel=esc(language==='en'?'Review moving this excess to another ASN':'이 초과분을 다른 ASN으로 옮기기');
 const warningAction=moveExcess?'<button type="button" class="excess-move-trigger inspection-inline-icon" data-assign-event="'+esc(e.id)+'" aria-haspopup="dialog" aria-controls="allocationDialog" aria-label="'+moveLabel+'" title="'+moveLabel+'">'+beamIcon('warning')+'</button>':'';
 const date=new Date(e.at),validDate=Number.isFinite(date.getTime()),time=!validDate?'—':activityClock(language).time.format(date);
 return `<tr class="sheet-row"${compact?' data-sequence-row data-return-scan-event="'+esc(e.id||'')+'"':''}${e.outsideStore?(e.catalogIdentified?' data-store-unregistered="catalog"':' data-store-unregistered') :''}${mixCandidate?' data-mix-candidate':''}${e.result?' data-result="'+esc(e.result)+'"':''} data-status="${esc(e.held?'보류':e.status)}">${compact?'':`<th scope="row" class="sheet-index">${historyPage*200+i+1}</th><td class="sheet-code sheet-barcode">${esc(e.barcode||'—')}</td><td class="sheet-code sheet-sku">${esc(e.sku||'—')}</td>`}<td class="sheet-name" title="${esc(e.name)}">${productIdentityMarkup(e.name,e.brand,compact?{identifiers:{sku:e.sku,barcode:e.barcode,barcodeLabel:language==='en'?'Barcode':'상품 바코드'}}:undefined)}${e.code&&e.code!==e.barcode&&e.code!==e.sku?'<small class="original-input">'+esc((language==='en'?'Input: ':'입력: ')+e.code)+'</small>':''}</td><td class="sheet-qty"><b>${e.qty.toLocaleString()}</b><small>EA</small></td><td class="sheet-time"><time datetime="${esc(validDate?e.at:'')}" title="${esc(validDate?date.toLocaleString(language==='en'?'en-US':'ko-KR',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'}):(language==='en'?'Timestamp unavailable':'입력 시각 확인 필요'))}"><span>${esc(time)}</span><small>${esc(validDate?activityDateLabel(date,language):'—')}</small></time>${e.priorWork?'<small>'+esc(tr('이전 작업'))+'</small>':''}</td><td class="sheet-status" data-cell-state="${visual.kind}" title="${esc(statusLabel)}" aria-label="${esc(statusLabel)}">${warningAction||(`<span class="status-symbol${visual.symbol==='⚠︎'?' status-warning':visual.kind==='accepted'?' status-accepted':''}" aria-hidden="true">${visual.symbol==='⚠︎'?beamIcon('warning'):visual.kind==='accepted'?beamIcon('check'):visual.symbol}</span>`)}${e.held&&!e.priorWork?'<button type="button" class="assign-entry inspection-inline-icon" data-assign-event="'+esc(e.id)+'" aria-haspopup="dialog" aria-label="'+esc(tr('이 입력을 ASN에 배정'))+'" title="'+esc(tr(e.canAssign?'이 입력을 ASN에 배정':state.receiptLocked?'검수 대상 고정을 먼저 해제해 주세요.':'배정 가능한 ASN 없음'))+'"'+(e.canAssign?'':' disabled')+'>↗</button>':''}</td></tr>`;
 });
 if(rowsOnly)return body;
 const tableBody=body.join('')||'<tr><td colspan="'+columns.length+'" class="sheet-empty">'+esc(tr('스캔 기록이 없습니다.'))+'</td></tr>';
 return '<table class="activity-sheet'+(compact?' compact-activity inspection-recent-table':'')+'" aria-label="'+esc(compact?(recentLabel||tr('최근 입력 5건')):tr('입력 기록'))+'">'+head+'<tbody>'+tableBody+'</tbody></table>';
}
