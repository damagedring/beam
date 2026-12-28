import {applyTableFilters,cellAvailable,columnType,columnValue,controlDown,moveTableColumn,remapTableSelection,selectionBounds,tableDistinct,tableSelectionTSV} from './inspection-table-model.js';

const ROW=34,HEAD=44;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const isEditable=target=>target.closest('input,textarea,select,button,a,[contenteditable],label,summary,[role=button]');
export function attachInspectionTable({root,identity,docks,scanner,l,capture,project}){
 const document=root.ownerDocument,window=document.defaultView;
 const make=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
 const button=(text,cls='')=>{const b=make('button',cls,text);b.type='button';return b;};
 const toggle=button('', 'inspection-table-toggle');
 const panel=make('section','inspection-table-page');panel.hidden=true;panel.id=root.id+'SourceTable';panel.setAttribute('aria-label',l('검수 원본 표','Inspection source table'));
 toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');toggle.hidden=true;
 const toolbar=make('div','inspection-table-toolbar'),back=button('', 'inspection-table-back'),tabs=make('div','inspection-table-tabs');
 const normal=button(''),exceptions=button(''),clear=button(''),resetColumns=button('');resetColumns.hidden=true;
 tabs.append(normal,exceptions,clear,resetColumns);toolbar.append(back,tabs);
 const sourceNote=make('div','inspection-table-source-note');sourceNote.setAttribute('role','status');
 const viewport=make('div','inspection-table-viewport');viewport.tabIndex=0;viewport.setAttribute('role','grid');viewport.setAttribute('aria-readonly','true');
 const table=make('div','inspection-table-grid'),head=make('div','inspection-table-head'),body=make('div','inspection-table-body');
 head.setAttribute('role','row');body.setAttribute('role','rowgroup');table.append(head,body);viewport.append(table);
 const footer=make('div','inspection-table-footer'),count=make('span'),detail=make('span','inspection-table-detail'),copy=button('', 'inspection-table-copy');footer.append(count,detail,copy);
 const picker=make('div','inspection-table-filter');picker.hidden=true;picker.setAttribute('role','dialog');picker.setAttribute('aria-modal','false');picker.tabIndex=-1;
 panel.append(toolbar,sourceNote,viewport,footer,picker);document.body.append(toggle,panel);
 let target=null,model=null,visible=[],mode='accepted',filters=new Map(),sort=null,selection=null,drag=null,frame=0,generation=0,pending=false,pickerCol=null,lastWindow='';
 let currentScope=null,opened=false,closeTimer=0,loadedToken=null,loadedSource=null;const muted=new Map(),orders=new Map();let columns=[],schema='',columnDrag=null;
 const rect=node=>node?.getClientRects().length?node.getBoundingClientRect():null;
 function geometry(){
  const subject=rect(root),id=rect(identity());
  if(!subject)return;
  const lower=docks().map(rect).filter(r=>r&&r.height>0&&r.top>80);
  const bottom=lower.length?Math.min(...lower.map(r=>r.top))-8:window.innerHeight-14;
  const top=clamp((id?.bottom??subject.top)+12,56,Math.max(56,bottom-150));
  panel.style.setProperty('--source-table-top',Math.round(top)+'px');
  panel.style.setProperty('--source-table-bottom',Math.max(0,window.innerHeight-bottom)+'px');
  const toggleTop=Math.max(top,Math.min(window.innerHeight-58,bottom-48));
  toggle.style.setProperty('--source-toggle-top',Math.round(toggleTop)+'px');
 }
 function updateLabels(){
  toggle.textContent=l('표 보기 ↑','Table ↑');
  toggle.setAttribute('aria-label',l('원본 표 페이지 열기','Open source table page'));
  back.textContent=l('↓ 검수 화면','↓ Inspection');
  clear.textContent=l('필터 초기화','Clear filters');resetColumns.textContent=l('열 순서 초기화','Reset column order');copy.textContent=l('복사','Copy');
  viewport.setAttribute('aria-label',l('읽기 전용 원본 표','Read-only source table'));
  panel.setAttribute('aria-label',l('검수 원본 표','Inspection source table'));
 }
 const eligible=()=>root.isConnected&&root.getClientRects().length&&!root.closest('[hidden],[inert]')&&capture();
 function muteUnderlying(){
  // Don't make the scan dock or primary actions inert: they may be descendants
  // of the common ledger. Only the obscured readout/scrolling content is muted.
  for(const node of root.querySelectorAll('[data-scan-preview],.inspection-recent-ledger,.inspection-history-expand,.inspection-recent-header,.inspection-results-body,.inspection-ledger-scope,.inspection-recent-panel button:not(.inspection-action-widget button)')){
   if(node.closest('.inspection-action-widget,.inspection-scan-dock')||node.querySelector('.inspection-action-widget,.inspection-scan-dock'))continue;
   if(!muted.has(node)){muted.set(node,node.inert);node.inert=true;}
  }
 }
 function restoreUnderlying(){for(const [node,value] of muted)node.inert=value;muted.clear();}
 function clearPicker(restore=true){
  if(picker.hidden)return;
  const col=pickerCol;head.querySelector('[data-filter-col="'+col+'"]')?.setAttribute('aria-expanded','false');picker.hidden=true;pickerCol=null;picker.replaceChildren();
  if(restore&&opened)head.querySelector('[data-filter-col="'+col+'"]')?.focus({preventScroll:true});
 }
 function close({focus=false,immediate=false}={}){
  if(!opened&&panel.hidden)return;
  opened=false;generation++;pending=false;currentScope=null;loadedToken=null;loadedSource=null;target=null;model=null;columns=[];schema='';columnDrag=null;visible=[];selection=null;drag=null;filters.clear();sort=null;mode='accepted';lastWindow='';
  clearPicker(false);restoreUnderlying();toggle.setAttribute('aria-expanded','false');
  clearTimeout(closeTimer);
  const hide=()=>{if(!opened){panel.hidden=true;panel.removeAttribute('data-closing');head.replaceChildren();body.replaceChildren();}};
  if(immediate)hide();else{panel.setAttribute('data-closing','');closeTimer=window.setTimeout(hide,180);}
  toggle.hidden=!eligible();
  if(focus&&!toggle.hidden){const field=scanner();if(field?.getClientRects().length&&!field.disabled)field.focus({preventScroll:true});else toggle.focus({preventScroll:true});}
 }
 async function load(reset=false){
  const selected=eligible();
  if(!opened||!selected||selected.key!==currentScope){if(opened)close({immediate:true});return;}
  target=selected;
  loadedToken=selected.token;loadedSource=selected.source;
  const ticket=++generation;pending=true;
  if(!model){sourceNote.hidden=false;sourceNote.textContent=l('원본 표를 준비하는 중…','Preparing the source table…');viewport.setAttribute('aria-busy','true');}
  try{
   const next=await project(selected,()=>opened&&ticket===generation&&eligible()?.key===selected.key);
   if(!opened||ticket!==generation||eligible()?.key!==selected.key)return;
   if(!next)throw Error('unavailable projection');
   if(model&&JSON.stringify(model.headers)!==JSON.stringify(next.headers)){filters.clear();sort=null;selection=null;clearPicker(false);}
   model=next;const nextSchema=JSON.stringify(next.headers);
   if(schema!==nextSchema){schema=nextSchema;columns=orders.get(schema)?.slice()??next.headers.map((_,i)=>i);columnDrag=null;}
   pending=false;viewport.removeAttribute('aria-busy');paint({reset});
  }catch{
   if(ticket!==generation||!opened)return;
   pending=false;viewport.removeAttribute('aria-busy');
   sourceNote.textContent=l('원본 기록을 확인할 수 없어요. 다시 열어 주세요.','Unable to verify the source records. Reopen the table.');
   model=null;visible=[];selection=null;head.replaceChildren();body.replaceChildren();detail.textContent='';count.textContent='';copy.disabled=true;
  }
 }
 function open({keyboard=false}={}){
  if(opened)return;const selected=eligible();if(!selected)return;
  clearTimeout(closeTimer);currentScope=selected.key;opened=true;panel.hidden=false;panel.removeAttribute('data-closing');toggle.hidden=true;toggle.setAttribute('aria-expanded','true');
  updateLabels();geometry();muteUnderlying();void load(true);
  if(keyboard)back.focus({preventScroll:true});
  else if(document.activeElement===toggle&&scanner()?.getClientRects().length&&!scanner().disabled)scanner().focus({preventScroll:true});
 }
 function update(){
  if(frame)return;
  frame=window.requestAnimationFrame(()=>{
   frame=0;
   const selected=eligible();updateLabels();
   if(!selected){toggle.hidden=true;if(opened)close({immediate:true});return;}
   if(toggle.hidden||opened)geometry();
   toggle.hidden=opened;
   if(!opened)return;
   if(currentScope!==selected.key){close({immediate:true});return;}
   muteUnderlying();
   if(loadedToken!==selected.token||loadedSource!==selected.source)void load(false);
  });
 }
 function paint({reset=false}={}){
  if(!model)return;
  const prior=selection&&visible[selection.anchor.row]?.rowId,end=selection&&visible[selection.end.row]?.rowId;
  normal.textContent=l('최종 유효 ','Accepted ')+model.accepted.length;
  exceptions.textContent=l('예외 · 작업 이력 ','Exceptions · Actions ')+model.exceptions.length;
  normal.setAttribute('aria-pressed',String(mode==='accepted'));exceptions.setAttribute('aria-pressed',String(mode==='exceptions'));
  clear.hidden=!filters.size&&!sort;clear.disabled=clear.hidden;resetColumns.hidden=columns.every((col,i)=>col===i);
  const info={missing:l('원본 RAW가 이 세션에 없어요. 원본을 연결하면 실제 열을 확인할 수 있어요. 기록된 스캔은 아래에서 확인하세요.','Original RAW is not available in this session. Reconnect the source to see its columns. Recorded scans remain below.'),
   mixed:l('서로 다른 원본 열이 있어 한 표로 합치지 않았어요. 작업 기록은 아래에서 확인하세요.','Source headers differ; they are not combined. Recorded actions remain below.'),
   partial:l('일부 원본 행만 확인할 수 있어요. 확인 불가 행은 빈 원본 셀로 표시해요.','Some source rows are unavailable. Unverified source cells are left empty.'),
   ready:''}[model.state];
  const uncertain=[...model.accepted,...model.exceptions].filter(r=>r.join==='ambiguous').length;
  sourceNote.textContent=[info,uncertain?l('원본 행 중복 · 확정 불가 ','Ambiguous source rows · ')+uncertain:'',model.omitted?l('수식 셀은 검증할 수 없어 표시하지 않아요.','Formula cells are unavailable and are not evaluated.'):'',mode==='exceptions'&&['inventory','physical','partial','unavailable'].includes(model.coverage)?l('저장되지 않은 작업 이력은 표시할 수 없어요.','Unrecorded action history is unavailable.'):''].filter(Boolean).join(' · ');
  sourceNote.hidden=!sourceNote.textContent;
  const rows=model[mode];
  visible=applyTableFilters(rows,filters,sort);
  if(!reset&&selection&&prior&&end){
   const a=visible.findIndex(r=>r.rowId===prior),b=visible.findIndex(r=>r.rowId===end);
   if(a>=0&&b>=0)selection={anchor:{row:a,col:selection.anchor.col},end:{row:b,col:selection.end.col}};else selection=null;
  }else selection=null;
  if(reset)viewport.scrollTo(0,0);
  viewport.setAttribute('aria-rowcount',String(visible.length+1));viewport.setAttribute('aria-colcount',String(Math.max(2,model.headers.length+1)));
  const measure=document.createElement('canvas').getContext('2d');
  const font=window.getComputedStyle(panel).fontFamily;
  const widths=model.headers.map((h,col)=>{
   measure.font='650 14px '+font;const headerWidth=measure.measureText(h).width+(window.innerWidth<=760?96:75);
   measure.font='500 14px '+font;
   const contentWidth=model[mode].slice(0,60).reduce((max,r)=>cellAvailable(r,col)?Math.max(max,measure.measureText(columnValue(r,col)).width+22):max,0);
   return Math.round(Math.max(105,Math.min(350,Math.max(headerWidth,contentWidth))));
  });
  table.style.setProperty('--source-grid-cols',['76px',...(widths.length?columns.map(col=>widths[col]+'px'):['minmax(220px,1fr)'])].join(' '));
  table.style.minWidth=(76+widths.reduce((n,w)=>n+w,0))+'px';
  head.replaceChildren();
  const number=make('span','inspection-table-number','#');number.setAttribute('role','columnheader');head.append(number);
  if(model.headers.length)for(const [position,col]of columns.entries()){const name=model.headers[col];
   const cell=make('div','inspection-table-column');cell.setAttribute('role','columnheader');cell.setAttribute('aria-colindex',String(position+2));cell.dataset.sourceColumn=String(col);
   const label=make('span','',name);label.title=name;
   const filter=button('▾','inspection-table-filter-button');filter.dataset.filterCol=String(col);
   filter.setAttribute('aria-label',l('열 필터: ','Filter column: ')+(name||l('빈 제목','Blank header')));
   filter.setAttribute('aria-haspopup','dialog');filter.setAttribute('aria-expanded',String(pickerCol===col));
   if(filters.has(col)||sort?.col===col)filter.dataset.active='';
   if(sort?.col===col)cell.setAttribute('aria-sort',sort.dir==='asc'?'ascending':'descending');
   filter.onclick=()=>showPicker(col,filter);
   const handle=button('⠿','inspection-table-column-grab');handle.dataset.moveColumn=String(col);
   handle.setAttribute('aria-label',l('열 이동: ','Move column: ')+(name||l('빈 제목','Blank header')));handle.title=l('드래그 또는 Alt+방향키','Drag or Alt+Arrow');
   handle.addEventListener('keydown',event=>{if(event.altKey&&['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();event.stopPropagation();reorder(moveTableColumn(columns,col,position+(event.key==='ArrowLeft'?-1:2)),col);}});
   handle.addEventListener('pointerdown',event=>startColumnDrag(event,col));
   label.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse')startColumnDrag(event,col);});
   cell.append(handle,label,filter);head.append(cell);
  }else{const cell=make('span','inspection-table-column',l('기록된 입력 · 원본 열 없음','Recorded input · no RAW columns'));cell.setAttribute('role','columnheader');head.append(cell);}
  body.style.height=(visible.length*ROW)+'px';lastWindow='';drawWindow();updateFooter();
 }
 function rowDescription(row){
  const statusLabel={accepted:l('정상','Accepted'),excess:l('초과','Excess'),unknown:l('미확인','Unknown'),held:l('보류','Held'),conflict:l('정보 충돌','Conflict'),unverified:l('미검증','Unverified'),canceled:l('취소','Canceled'),retained:l('잔존','Retained'),removed:l('제거','Removed')}[row.status]||row.status;
  const joinLabel={ambiguous:l('중복 원본 행','Ambiguous RAW rows'),unavailable:l('원본 행 미확인','RAW row unavailable'),unmatched:l('원본 행 없음','No matching RAW row')}[row.join];
  const at=typeof row.at==='number'&&Number.isFinite(row.at)?new Date(row.at).toISOString():row.at;
  return [at,row.input,row.id,row.quantity!=null?row.quantity+' EA':'',row.grade,statusLabel,row.action,joinLabel].filter(Boolean).join(' · ');
 }
 function drawWindow(){
  if(!model)return;
  const from=Math.max(0,Math.floor((viewport.scrollTop-HEAD)/ROW)-6);
  const to=Math.min(visible.length,from+Math.ceil(viewport.clientHeight/ROW)+15);
  const bounds=selection&&selectionBounds(selection.anchor,selection.end);
  const signature=[from,to,bounds?.top,bounds?.bottom,bounds?.left,bounds?.right].join(':');
  if(signature===lastWindow)return;lastWindow=signature;
  const docFragment=document.createDocumentFragment();
  for(let i=from;i<to;i++){
   const row=visible[i],line=make('div','inspection-table-row');line.style.top=i*ROW+'px';line.setAttribute('role','row');line.setAttribute('aria-rowindex',String(i+2));
   const index=make('button','inspection-table-index',String(i+1));index.type='button';
   index.title=rowDescription(row);index.setAttribute('aria-label',l('기록 ','Record ')+(i+1)+' · '+rowDescription(row));index.dataset.gridRow=i;
   if(row.join!=='matched')index.dataset.unavailable='';
   index.onclick=()=>{detail.textContent=rowDescription(row);detail.title=detail.textContent;};const rowHead=make('div','inspection-table-rowhead');rowHead.setAttribute('role','rowheader');rowHead.append(index);line.append(rowHead);
   if(model.headers.length&&!(mode==='exceptions'&&row.join!=='matched')){
    for(let col=0;col<columns.length;col++){
     const sourceCol=columns[col],available=cellAvailable(row,sourceCol),value=available?columnValue(row,sourceCol):'';
     const cell=make('div','inspection-table-cell',value);cell.title=available?value:l('원본 셀 확인 불가','Source cell unavailable');if(!available)cell.dataset.unavailable='';cell.setAttribute('role','gridcell');cell.dataset.row=i;cell.dataset.col=col;cell.dataset.sourceCol=sourceCol;
     cell.id=panel.id+'-cell-'+i+'-'+col;cell.setAttribute('aria-rowindex',String(i+2));cell.setAttribute('aria-colindex',String(col+2));
     const selected=bounds&&i>=bounds.top&&i<=bounds.bottom&&col>=bounds.left&&col<=bounds.right;
     cell.setAttribute('aria-selected',String(!!selected));
     if(selected)cell.dataset.selected='';
     if(selection?.end.row===i&&selection?.end.col===col)cell.dataset.active='';
     line.append(cell);
    }
   }else{const cell=make('div','inspection-table-evidence',rowDescription(row));cell.setAttribute('role','gridcell');line.append(cell);}
   docFragment.append(line);
  }
  body.replaceChildren(docFragment);
  if(selection){
   const id=panel.id+'-cell-'+selection.end.row+'-'+selection.end.col;
   if(document.getElementById(id))viewport.setAttribute('aria-activedescendant',id);else viewport.removeAttribute('aria-activedescendant');
  }else viewport.removeAttribute('aria-activedescendant');
 }
 function updateFooter(){
  const units=visible.reduce((n,row)=>n+(row.action?0:row.quantity??0),0);
  count.textContent=l('기록 ','Records ')+visible.length+' · '+units+' EA';
  copy.disabled=!selection||!model?.headers.length;
  detail.textContent=selection&&visible[selection.end.row]?rowDescription(visible[selection.end.row]):'';
 }
 function choose(next,extend=false,scroll=true){
  if(!visible.length||!model?.headers.length)return;
  next={row:clamp(next.row,0,visible.length-1),col:clamp(next.col,0,model.headers.length-1)};
  selection={anchor:extend&&selection?selection.anchor:next,end:next};
  if(scroll){
   const top=next.row*ROW+HEAD,bottom=top+ROW;
   if(top<viewport.scrollTop+HEAD)viewport.scrollTop=top-HEAD;
   else if(bottom>viewport.scrollTop+viewport.clientHeight)viewport.scrollTop=bottom-viewport.clientHeight;
  }
  lastWindow='';drawWindow();updateFooter();
  if(scroll)document.getElementById(panel.id+'-cell-'+next.row+'-'+next.col)?.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 const cellPoint=target=>{const cell=target.closest?.('[data-row][data-col]');return cell&&body.contains(cell)?{row:Number(cell.dataset.row),col:Number(cell.dataset.col)}:null;};
 viewport.addEventListener('pointerdown',event=>{
  const point=cellPoint(event.target);if(!point||event.button!==0)return;
  if(event.pointerType==='mouse'){event.preventDefault();viewport.focus({preventScroll:true});choose(point,event.shiftKey,false);drag={pointer:event.pointerId};viewport.setPointerCapture(event.pointerId);}
 });
 viewport.addEventListener('pointermove',event=>{
  if(!drag||drag.pointer!==event.pointerId)return;
  const target=document.elementFromPoint(event.clientX,event.clientY),point=target&&cellPoint(target);
  if(point)choose(point,true,false);
  else{
   const r=viewport.getBoundingClientRect();if(event.clientY<r.top+HEAD)viewport.scrollTop-=ROW;else if(event.clientY>r.bottom-14)viewport.scrollTop+=ROW;
   const hit=document.elementFromPoint(clamp(event.clientX,r.left+2,r.right-2),clamp(event.clientY,r.top+HEAD+1,r.bottom-2)),p=hit&&cellPoint(hit);if(p)choose(p,true,false);
  }
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(type,()=>{drag=null;});
 viewport.addEventListener('click',event=>{const point=cellPoint(event.target);if(point&&event.detail&&event.pointerType!=='mouse'){viewport.focus({preventScroll:true});choose(point,event.shiftKey,false);}});
 viewport.addEventListener('scroll',()=>drawWindow(),{passive:true});
 async function copySelection(){
  if(!opened||!selection)return;
  const text=tableSelectionTSV(visible,selection,columns);
  try{await window.navigator.clipboard.writeText(text);if(opened)detail.textContent=l('선택 셀 복사됨','Selected cells copied');}
  catch{if(opened)detail.textContent=l('복사 권한을 확인해 주세요.','Clipboard permission is unavailable.');}
 }
 viewport.addEventListener('keydown',event=>{
  if(event.target!==viewport)return;
  const control=event.ctrlKey||event.metaKey;
  if(control&&event.key.toLowerCase()==='c'){event.preventDefault();event.stopPropagation();void copySelection();return;}
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close({focus:true});return;}
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key)||!visible.length||!model?.headers.length)return;
  event.preventDefault();event.stopPropagation();
  const at=selection?.end??{row:0,col:0},next={...at};
  if(event.key==='ArrowDown')next.row=control?controlDown(visible,{...at,col:columns[at.col]}):at.row+1;
  if(event.key==='ArrowUp')next.row=control?0:at.row-1;
  if(event.key==='ArrowLeft')next.col=control?0:at.col-1;
  if(event.key==='ArrowRight')next.col=control?model.headers.length-1:at.col+1;
  if(event.key==='Home'){next.col=0;if(control)next.row=0;}
  if(event.key==='End'){next.col=model.headers.length-1;if(control)next.row=visible.length-1;}
  if(event.key==='PageUp')next.row-=Math.max(1,Math.floor(viewport.clientHeight/ROW)-1);
  if(event.key==='PageDown')next.row+=Math.max(1,Math.floor(viewport.clientHeight/ROW)-1);
  choose(next,event.shiftKey);
 });
 copy.onclick=()=>void copySelection();
 normal.onclick=()=>switchMode('accepted');exceptions.onclick=()=>switchMode('exceptions');
 function switchMode(next){if(next===mode)return;mode=next;filters.clear();sort=null;clearPicker(false);paint({reset:true});}
 clear.onclick=()=>{filters.clear();sort=null;clearPicker(false);paint({reset:true});};
 back.onclick=()=>close({focus:true});
 toggle.onclick=event=>open({keyboard:event.detail===0});
 function canGesture(event){
  if(opened||!eligible()||document.querySelector('dialog[open]')||event.target.closest('.inspection-glass-ledger,.inspection-recent-ledger,.inspection-results-scroll,.inspection-results-body,.inspection-glass-head,.physical-scope-context,.inspection-scan-dock,.inspection-action-widget,.inspection-table-page,.scope-receipt-popover,.inspection-discrepancy-pane')||isEditable(event.target))return false;
  const identityBounds=rect(identity()),dockBounds=docks().map(rect).filter(Boolean);
  const low=dockBounds.length?Math.min(...dockBounds.map(r=>r.top)):window.innerHeight;
  if(event.clientY<(identityBounds?.bottom??56)||event.clientY>=low)return false;
  let node=event.target;
  while(node&&node!==document.body){if(node.scrollHeight>node.clientHeight+3&&node.scrollTop+node.clientHeight<node.scrollHeight-3&&/(auto|scroll)/.test(window.getComputedStyle(node).overflowY))return false;node=node.parentElement;}
  const documentScroll=document.scrollingElement;
  return !documentScroll||documentScroll.scrollTop+documentScroll.clientHeight>=documentScroll.scrollHeight-3;
 }
 let wheel=0,wheelAt=0,touch=null;
 document.addEventListener('wheel',event=>{
  if(event.ctrlKey||!canGesture(event)||event.deltaY<=0||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
  const now=performance.now();wheel=now-wheelAt>350?event.deltaY:wheel+event.deltaY;wheelAt=now;
  if(wheel>65){event.preventDefault();wheel=0;open();}
 },{passive:false});
 document.addEventListener('pointerdown',event=>{if(event.pointerType==='touch'&&canGesture(event))touch={id:event.pointerId,x:event.clientX,y:event.clientY};});
 document.addEventListener('pointerup',event=>{if(touch?.id===event.pointerId&&touch.y-event.clientY>65&&Math.abs(touch.x-event.clientX)<50)open();touch=null;});
 document.addEventListener('pointercancel',()=>touch=null);
 toggle.addEventListener('wheel',event=>{if(event.deltaY>0){event.preventDefault();open();}},{passive:false});
 toggle.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')touch={id:event.pointerId,x:event.clientX,y:event.clientY};});
 toggle.addEventListener('pointerup',event=>{if(touch?.id===event.pointerId&&touch.y-event.clientY>40)open();touch=null;});
 // A down swipe on the return handle (not the scrolling table) returns to page 1.
 back.addEventListener('wheel',event=>{if(event.deltaY<0){event.preventDefault();close({focus:true});}},{passive:false});
 back.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')touch={id:event.pointerId,y:event.clientY};});
 back.addEventListener('pointerup',event=>{if(touch?.id===event.pointerId&&event.clientY-touch.y>40)close({focus:true});touch=null;});
 let compact=window.innerWidth<=760;
 const resized=()=>{if(eligible()){geometry();const next=window.innerWidth<=760;if(opened&&model&&next!==compact)paint();else{lastWindow='';drawWindow();}compact=next;}};
 window.addEventListener('resize',resized);
 window.visualViewport?.addEventListener('resize',resized);
 window.visualViewport?.addEventListener('scroll',resized);
 new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-beam-view']});
 new MutationObserver(()=>{updateLabels();if(opened&&model){clearPicker(false);paint();}update();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 new MutationObserver(update).observe(root,{attributes:true,attributeFilter:['hidden','inert']});
 function reorder(next,focusCol){
  if(!model||next.every((col,i)=>col===columns[i]))return;
  const hadSelection=!!selection;selection=remapTableSelection(selection,columns,next);
  columns=next;orders.set(schema,next.slice());clearPicker(false);paint();
  if(hadSelection&&!selection)detail.textContent=l('열 순서가 바뀌어 흩어진 셀 선택을 해제했어요.','Selection cleared because the moved cells are no longer contiguous.');
  if(focusCol!==undefined)head.querySelector('[data-move-column="'+focusCol+'"]')?.focus({preventScroll:true});
 }
 resetColumns.onclick=()=>reorder(model.headers.map((_,i)=>i));
 function clearColumnFeedback(){for(const node of head.querySelectorAll('[data-column-drag],[data-insert-before],[data-insert-after]')){delete node.dataset.columnDrag;delete node.dataset.insertBefore;delete node.dataset.insertAfter;}}
 function startColumnDrag(event,col){
  if(event.button!==0||columnDrag)return;
  event.preventDefault();event.stopPropagation();clearPicker(false);
  columnDrag={id:event.pointerId,col,startX:event.clientX,insertion:columns.indexOf(col),moved:false};
  head.setPointerCapture(event.pointerId);
 }
 head.addEventListener('pointermove',event=>{
  if(!columnDrag||event.pointerId!==columnDrag.id)return;
  if(Math.abs(event.clientX-columnDrag.startX)<5&&!columnDrag.moved)return;
  columnDrag.moved=true;clearColumnFeedback();
  const viewportRect=viewport.getBoundingClientRect();
  if(event.clientX>viewportRect.right-28)viewport.scrollLeft+=32;
  else if(event.clientX<viewportRect.left+28)viewport.scrollLeft-=32;
  const coordinates=[...head.querySelectorAll('[data-source-column]')].map(node=>({node,rect:node.getBoundingClientRect()}));
  let index=coordinates.findIndex(({rect})=>event.clientX<rect.left+rect.width/2);
  if(index<0)index=coordinates.length;
  columnDrag.insertion=index;
  head.querySelector('[data-source-column="'+columnDrag.col+'"]')?.setAttribute('data-column-drag','');
  if(index<coordinates.length)coordinates[index].node.dataset.insertBefore='';else if(index)coordinates[index-1].node.dataset.insertAfter='';
 });
 head.addEventListener('pointerup',event=>{
  if(!columnDrag||event.pointerId!==columnDrag.id)return;
  const {moved,col,insertion}=columnDrag;columnDrag=null;clearColumnFeedback();
  if(moved)reorder(moveTableColumn(columns,col,insertion),col);
 });
 for(const type of ['pointercancel','lostpointercapture'])head.addEventListener(type,()=>{columnDrag=null;clearColumnFeedback();});
 function showPicker(col,anchor){
  if(!model)return;
  if(pickerCol===col&&!picker.hidden){clearPicker();return;}
  clearPicker(false);pickerCol=col;picker.hidden=false;anchor.setAttribute('aria-expanded','true');
  const heading=make('div','inspection-filter-heading');
  const title=make('strong','',model.headers[col]||l('빈 제목','Blank header'));
  const x=button('×','inspection-filter-close');x.setAttribute('aria-label',l('닫기','Close'));x.onclick=()=>clearPicker();
  heading.append(title,x);picker.setAttribute('aria-label',l('열 필터: ','Filter column: ')+title.textContent);
  const sortBar=make('div','inspection-filter-actions');
  const kind=columnType(model[mode],col);
  const asc=button(l('오름차순 ↑','Ascending ↑')),desc=button(l('내림차순 ↓','Descending ↓'));
  const remove=button(l('이 열 초기화','Clear column'));
  asc.onclick=()=>{sort={col,dir:'asc',type:kind};clearPicker(false);paint({reset:true});head.querySelector('[data-filter-col="'+col+'"]')?.focus();};
  desc.onclick=()=>{sort={col,dir:'desc',type:kind};clearPicker(false);paint({reset:true});head.querySelector('[data-filter-col="'+col+'"]')?.focus();};
  remove.onclick=()=>{filters.delete(col);if(sort?.col===col)sort=null;clearPicker(false);paint({reset:true});head.querySelector('[data-filter-col="'+col+'"]')?.focus();};
  sortBar.append(asc,desc,remove);
  const existing=filters.get(col)??{},values=tableDistinct(model[mode],col);
  const checked=new Set(existing.values??values);
  const search=make('input','inspection-filter-search');search.type='search';search.placeholder=l('값 검색','Find a value');search.setAttribute('aria-label',search.placeholder);
  const selectBar=make('div','inspection-filter-select-actions'),all=button(l('검색 결과 전체 선택','Select all matches')),none=button(l('검색 결과 해제','Clear matches'));
  selectBar.append(all,none);
  const checklist=make('div','inspection-filter-values');checklist.setAttribute('role','group');checklist.setAttribute('aria-label',l('고유 값','Distinct values'));
  let shown=0,matching=values,emptyNote=make('div','inspection-filter-empty');
  function appendValues(){
   const end=Math.min(shown+150,matching.length),fragment=document.createDocumentFragment();
   for(let i=shown;i<end;i++){
    const value=matching[i],label=make('label'),input=make('input');input.type='checkbox';input.checked=checked.has(value);
    input.onchange=()=>{if(input.checked)checked.add(value);else checked.delete(value);};
    const text=make('span','',value||l('(빈 셀)','(Blank)'));text.title=value;
    label.append(input,text);fragment.append(label);
   }
   shown=end;checklist.append(fragment);
  }
  function drawList(){
   matching=values.filter(value=>(value||l('(빈 셀)','(Blank)')).toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
   shown=0;checklist.replaceChildren();checklist.scrollTop=0;
   if(matching.length)appendValues();else {emptyNote.textContent=l('일치하는 값 없음','No matching values');checklist.append(emptyNote);}
  }
  search.oninput=drawList;
  all.onclick=()=>{matching.forEach(value=>checked.add(value));drawList();};
  none.onclick=()=>{matching.forEach(value=>checked.delete(value));drawList();};
  checklist.addEventListener('scroll',()=>{if(shown<matching.length&&checklist.scrollTop+checklist.clientHeight>checklist.scrollHeight-120)appendValues();},{passive:true});
  const condition=make('div','inspection-filter-condition'),op=make('select'),term=make('input');
  op.setAttribute('aria-label',l('조건','Condition'));term.setAttribute('aria-label',l('조건 값','Condition value'));
  const options=[['',l('조건 없음','No condition')],['blank',l('빈 셀','Blank')],['nonblank',l('빈 셀 제외','Nonblank')],['unavailable',l('원본 행 확인 불가','RAW unavailable')],['equals',l('같음','Equals')]];
  if(kind==='text')options.push(['contains',l('포함','Contains')],['notcontains',l('포함하지 않음','Does not contain')]);
  if(kind==='number')options.push(['lt',l('보다 작음','Less than')],['lte',l('이하','At most')],['gt',l('보다 큼','Greater than')],['gte',l('이상','At least')]);
  if(kind==='date')options.push(['before',l('이전','Before')],['after',l('이후','After')]);
  for(const [value,label]of options){const option=make('option','',label);option.value=value;op.append(option);}
  op.value=existing.op??'';term.value=existing.term??'';
  function conditionChanged(){
   term.hidden=!['equals','contains','notcontains','lt','lte','gt','gte','before','after'].includes(op.value);
   term.type=['lt','lte','gt','gte'].includes(op.value)?'number':['before','after'].includes(op.value)?'date':'text';
   if(term.type==='number')term.step='any';
  }
  op.onchange=conditionChanged;conditionChanged();condition.append(op,term);
  const error=make('span','inspection-filter-error');error.setAttribute('role','status');
  const apply=button(l('적용','Apply'),'inspection-filter-apply');
  apply.onclick=()=>{
   if(!term.hidden&&(!term.value||!term.checkValidity())){error.textContent=l('조건 값을 확인해 주세요.','Enter a valid condition value.');return;}
   const selection=checked.size!==values.length?new Set(checked):null;
   if(!selection&&!op.value)filters.delete(col);else filters.set(col,{values:selection,op:op.value,term:term.value,type:kind});
   clearPicker(false);paint({reset:true});head.querySelector('[data-filter-col="'+col+'"]')?.focus();
  };
  picker.append(heading,sortBar,search,selectBar,checklist,condition,error,apply);drawList();
  const p=panel.getBoundingClientRect(),a=anchor.getBoundingClientRect();
  picker.style.left=clamp(a.right-p.left-picker.offsetWidth,6,Math.max(6,p.width-picker.offsetWidth-6))+'px';
  picker.style.top=clamp(a.bottom-p.top+4,6,Math.max(6,p.height-picker.offsetHeight-6))+'px';
  search.focus({preventScroll:true});
 }
 picker.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();clearPicker();}});
 document.addEventListener('pointerdown',e=>{if(opened&&!picker.hidden&&!picker.contains(e.target)&&!e.target.closest('[data-filter-col]'))clearPicker(false);},true);
 updateLabels();
 return {update,close:()=>close({immediate:true}),isOpen:()=>opened};
}
