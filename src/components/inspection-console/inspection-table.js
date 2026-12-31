import {attachEntryDock} from '../../platform/scan-dock.js';
import {entryChanges,unitEditable,validEntryValue} from '../../domain/scan-history.js';
import {parseDelimited} from '../../import/delimited.js';
import {downloadScanHistory} from '../../export/scan-history-xlsx.js';
import {projectEntryFields,applyTableFilters,cellAvailable,columnType,columnValue,controlDown,moveTableColumn,remapTableSelection,selectionBounds,tableDistinct,tableSelectionTSV,tableRowAtOffset,tableRowOffsets} from './inspection-table-model.js';

const ROW=34,HEAD=44,ROW_MIN=28,ROW_MAX=240,COL_MAX=640;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const isEditable=target=>target.closest('input,textarea,select,button,a,[contenteditable],label,summary,[role=button]');
export function attachInspectionTable({root,identity,docks,scanner,l,capture,project,entryProfile,entrySession}){
 const document=root.ownerDocument,window=document.defaultView;
 const make=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
 const button=(text,cls='')=>{const b=make('button',cls,text);b.type='button';return b;};
 function prepare(config){
  const scope=capture(),session=entrySession();
  if(!scope||!session)return null;
  return async patches=>{
   const current=capture();
   if(!current||current.source!==scope.source||current.key!==scope.key||current.token!==scope.token||
      config.profile!==entryProfile().profile)return false;
   const updates=entryChanges(session.events,config.fields,patches);
   return !!updates&&session.commit(updates,config);
  };
 }
 const dock=entryProfile&&attachEntryDock({field:scanner(),l,profile:entryProfile,capture,prepare,valid:validEntryValue,canEdit:unitEditable});
 const toggle=button('', 'inspection-table-toggle');
 const panel=make('section','inspection-table-page');panel.hidden=true;panel.tabIndex=-1;panel.id=root.id+'SourceTable';panel.setAttribute('aria-label',l('검수 원본 표','Inspection source table'));
 toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');toggle.hidden=true;
 const toolbar=make('div','inspection-table-toolbar'),back=button('', 'inspection-table-back'),tabs=make('div','inspection-table-tabs');
 const normal=button(''),exceptions=button(''),clear=button(''),resetColumns=button(''),columnPicker=button('');resetColumns.hidden=true;columnPicker.hidden=true;columnPicker.setAttribute('aria-haspopup','dialog');columnPicker.setAttribute('aria-expanded','false');
 tabs.append(normal,exceptions,columnPicker,clear,resetColumns);toolbar.append(back,tabs);
 const sourceNote=make('div','inspection-table-source-note');sourceNote.setAttribute('role','status');
 const viewport=make('div','inspection-table-viewport');viewport.tabIndex=0;viewport.setAttribute('role','grid');viewport.setAttribute('aria-readonly','true');
 const table=make('div','inspection-table-grid'),head=make('div','inspection-table-head'),body=make('div','inspection-table-body');
 head.setAttribute('role','row');body.setAttribute('role','rowgroup');table.append(head,body);viewport.append(table);
 const footer=make('div','inspection-table-footer'),count=make('span'),detail=make('span','inspection-table-detail'),copy=button('', 'inspection-table-copy');footer.append(count,detail,copy);
 const panelChrome=[toolbar,sourceNote,footer];
 const picker=make('div','inspection-table-filter');picker.hidden=true;picker.setAttribute('role','dialog');picker.setAttribute('aria-modal','false');picker.tabIndex=-1;
 panel.append(toolbar,sourceNote,viewport,footer,picker);
 document.body.append(toggle,panel);
 const phone=window.matchMedia('(max-width:760px)'),ledger=root.querySelector('.inspection-ledger-deck');
 const compactAnchor=ledger?.querySelector('.inspection-ledger-actions > button')??ledger?.querySelector('.inspection-recent-panel > details');
 function placeToggle(){
  const anchor=phone.matches&&compactAnchor?compactAnchor:panel;
  if(toggle.parentElement===anchor.parentElement)return;
  const focused=document.activeElement===toggle;
  anchor.before(toggle);
  if(focused)toggle.focus({preventScroll:true});
 }
 placeToggle();
 phone.addEventListener('change',placeToggle);
 let target=null,model=null,visible=[],mode='accepted',filters=new Map(),sort=null,selection=null,drag=null,frame=0,generation=0,pending=false,pickerCol=null,lastWindow='';
 let rememberedView=null,restoreView=null,gestureReadyAt=0;
 let lastSelection='',visibleUnits=0,widthCache=null;
 let currentScope=null,opened=false,closeTimer=0,loadedToken=null,loadedSource=null;const muted=new Map(),orders=new Map(),columnVisibility=new Map();let columns=[],fullOrder=[],schema='',columnDrag=null,displayWidths=[],baseWidths=[],offsets=new Float64Array(1),selectionType=null,headerSelect=null,resizeDrag=null,resizeTap=null;const columnSizes=new Map(),rowSizes=new Map();
 const rect=node=>node?.getClientRects().length?node.getBoundingClientRect():null;
 const header=document.querySelector('body > header');
 const headerParts=[header,header?.querySelector('.beam-header-nav'),header?.querySelector(':scope > .toolbar')];
 function setOffset(node,name,pixels){
  const value=Math.round(pixels)+'px';
  if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value);
 }
 function minimumPanelHeight(){
  const chrome=panelChrome.map(rect).filter(Boolean);
  const panelStyle=window.getComputedStyle(panel),gridStyle=window.getComputedStyle(viewport);
  const gridHeight=HEAD+ROW+parseFloat(gridStyle.borderBlockStartWidth)+parseFloat(gridStyle.borderBlockEndWidth);
  setOffset(viewport,'min-block-size',Math.ceil(gridHeight));
  const padding=parseFloat(panelStyle.paddingBlockStart)+parseFloat(panelStyle.paddingBlockEnd);
  const borders=parseFloat(panelStyle.borderBlockStartWidth)+parseFloat(panelStyle.borderBlockEndWidth);
  const gaps=chrome.length*parseFloat(panelStyle.rowGap);
  return Math.ceil(chrome.reduce((height,part)=>height+part.height,gridHeight+padding+borders+gaps));
 }
 function geometry(){
  const subject=rect(root),id=rect(identity());
  if(!subject)return;
  const lower=docks().map(rect).filter(r=>r&&r.height>0&&r.top>80);
  const bottom=lower.length?Math.min(...lower.map(r=>r.top))-8:window.innerHeight-14;
  const headerEdge=Math.max(0,...headerParts.map(node=>rect(node)?.bottom??0));
  const topFloor=Math.max(56,Math.ceil(headerEdge)+8);
  const minimumHeight=opened?minimumPanelHeight():150;
  const top=clamp((id?.bottom??subject.top)+12,topFloor,Math.max(topFloor,bottom-minimumHeight));
  setOffset(panel,'--source-table-top',top);
  setOffset(panel,'--source-table-bottom',Math.max(0,window.innerHeight-bottom));
  panel.toggleAttribute('data-table-overflow',opened&&bottom-topFloor<minimumHeight);
  const toggleTop=Math.max(top,Math.min(window.innerHeight-58,bottom-48));
  setOffset(toggle,'--source-toggle-top',toggleTop);
 }
 let geometryFrame=0;
 function queueGeometry(){
  if(!opened||geometryFrame)return;
  geometryFrame=window.requestAnimationFrame(()=>{
   geometryFrame=0;
   if(opened){geometry();drawWindow();}
  });
 }
 window.addEventListener('scroll',queueGeometry,{passive:true});
 const boundsObserver=new window.ResizeObserver(queueGeometry);
 function updateLabels(){
  dock?.sync();
  toggle.textContent=l('표 보기 ↑','Table ↑');
  toggle.setAttribute('aria-label',l('원본 표 페이지 열기','Open source table page'));
  back.textContent=l('검수 화면으로 돌아가기','Return to inspection');back.setAttribute('aria-keyshortcuts','Escape');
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
  const col=pickerCol;if(col==='columns')columnPicker.setAttribute('aria-expanded','false');head.querySelector('[data-filter-col="'+col+'"]')?.setAttribute('aria-expanded','false');picker.hidden=true;pickerCol=null;picker.replaceChildren();
  if(restore&&opened){const source=col==='columns'?columnPicker:head.querySelector('[data-filter-col="'+col+'"]');source?.focus({preventScroll:true});}
 }
 const rowIdentity=row=>row===-1?-1:visible[row]?.rowId;
 function rememberView(){
  if(!model)return null;
  const selected=selection&&{anchor:{row:rowIdentity(selection.anchor.row),col:selection.anchor.col},end:{row:rowIdentity(selection.end.row),col:selection.end.col}};
  return {key:currentScope,source:loadedSource,headers:JSON.stringify(model.headers),filters:new Map(filters),sort,mode,selection:selected,selectionType,top:viewport.scrollTop,left:viewport.scrollLeft};
 }
 function restoreSelection(saved){
  if(!saved?.selection)return;
  const index=key=>key===-1?-1:visible.findIndex(row=>row.rowId===key);
  const a=index(saved.selection.anchor.row),b=index(saved.selection.end.row);
  if((a<0&&saved.selection.anchor.row!==-1)||(b<0&&saved.selection.end.row!==-1))return;
  if(saved.selection.anchor.col>=columns.length||saved.selection.end.col>=columns.length)return;
  selection={anchor:{row:a,col:saved.selection.anchor.col},end:{row:b,col:saved.selection.end.col}};selectionType=saved.selectionType;
 }
 function close({focus=false,immediate=false}={}){
  if(!opened&&panel.hidden)return;
  rememberedView=focus?rememberView():null;restoreView=null;
  gestureReadyAt=performance.now()+220;opened=false;generation++;pending=false;currentScope=null;loadedToken=null;loadedSource=null;target=null;model=null;widthCache=null;columns=[];fullOrder=[];schema='';columnDrag=null;visible=[];selection=null;selectionType=null;headerSelect=null;resizeDrag=null;drag=null;filters.clear();sort=null;mode='accepted';lastWindow='';
  boundsObserver.disconnect();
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
   if(entryProfile){
    const config=entryProfile();
    next.config=config;
    const editable=new Set(),session=entrySession();
    for(const e of session?.events??[])if(unitEditable(e))editable.add(e.id);
    if(config.fields.length)projectEntryFields(next,config.fields,editable,session?.receipt);
    viewport.setAttribute('aria-readonly',String(!config.fields.length||!editable.size));
    setupEntryTools(config,next);
   }
   if(model&&(model.recorded!==next.recorded||JSON.stringify(model.headers)!==JSON.stringify(next.headers))){filters.clear();sort=null;selection=null;clearPicker(false);}
   model=next;resizeDrag=null;columnDrag=null;headerSelect=null;
   const nextSchema=JSON.stringify([next.recorded,next.headers,next.defaultColumns]);
   if(schema!==nextSchema){
    schema=nextSchema;fullOrder=orders.get(schema)?.slice()??next.headers.map((_,i)=>i);
    const shown=columnVisibility.get(schema)??new Set(next.defaultColumns);columns=fullOrder.filter(col=>shown.has(col));
   }
   const saved=restoreView;restoreView=null;
   if(saved&&saved.key===selected.key&&saved.source===selected.source&&saved.headers===JSON.stringify(model.headers)){
    filters=new Map(saved.filters);sort=saved.sort;mode=saved.mode;
    pending=false;viewport.removeAttribute('aria-busy');paint({reset:true});restoreSelection(saved);
    viewport.scrollTo(saved.left,saved.top);lastWindow='';drawWindow();updateFooter();
   }else{pending=false;viewport.removeAttribute('aria-busy');paint({reset});}
  }catch{
   if(ticket!==generation||!opened)return;
   pending=false;viewport.removeAttribute('aria-busy');
   sourceNote.textContent=l('원본 기록을 확인할 수 없어요. 다시 열어 주세요.','Unable to verify the source records. Reopen the table.');
   model=null;widthCache=null;visible=[];selection=null;head.replaceChildren();body.replaceChildren();detail.textContent='';count.textContent='';copy.disabled=true;
  }
 }
 function open({keyboard=false,fromToggle=false}={}){
  if(opened)return;const selected=eligible();if(!selected)return;
  clearTimeout(closeTimer);currentScope=selected.key;restoreView=rememberedView;rememberedView=null;gestureReadyAt=performance.now()+220;reverseWheel=0;reverseAt=0;innerWheelAt=0;returnTouch=null;opened=true;panel.hidden=false;panel.removeAttribute('data-closing');toggle.hidden=true;toggle.setAttribute('aria-expanded','true');
  panel.scrollTop=0;
  for(const node of [...headerParts,...docks(),...panelChrome])if(node)boundsObserver.observe(node);
  updateLabels();geometry();muteUnderlying();void load(true);
  if(keyboard)viewport.focus({preventScroll:true});
  else if(fromToggle)panel.focus({preventScroll:true});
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
  const prior=selection&&rowIdentity(selection.anchor.row),end=selection&&rowIdentity(selection.end.row);
  normal.textContent=l('최종 유효 ','Accepted ')+model.accepted.length;
  exceptions.textContent=l('예외 · 작업 이력 ','Exceptions · Actions ')+model.exceptions.length;
  normal.setAttribute('aria-pressed',String(mode==='accepted'));exceptions.setAttribute('aria-pressed',String(mode==='exceptions'));
  clear.hidden=!filters.size&&!sort;clear.disabled=clear.hidden;resetColumns.hidden=fullOrder.every((col,i)=>col===i);columnPicker.hidden=!model.headers.length;columnPicker.textContent=l('열 ','Columns ')+columns.length+'/'+model.headers.length;
  const info={missing:l('원본 RAW 없음 · 보존된 검수 필드만 표시합니다.','Original RAW unavailable · Recovered fields only.'),
   mixed:l('원본 열이 서로 달라 보존된 검수 필드를 표시합니다.','Source headers differ · Recorded fields only.'),
   partial:l('일부 원본 행만 확인할 수 있어요. 확인 불가 행은 빈 원본 셀로 표시해요.','Some source rows are unavailable. Unverified source cells are left empty.'),
   ready:''}[model.state];
  const uncertain=[...model.accepted,...model.exceptions].filter(r=>r.join==='ambiguous').length;
  sourceNote.textContent=[info,model.missingRequired?l('필수 항목 미입력 ','Missing required values ')+model.missingRequired:'',model.fields?l('낱개 기록만 편집 · 입력 칸을 두 번 누르거나 붙여넣기','Single units only · Double-click a data cell or paste'):'',model.headers.length&&!columns.length?l('표시할 원본 열을 선택하세요.','Choose source columns to display.'):'',uncertain?l('원본 행 중복 · 확정 불가 ','Ambiguous source rows · ')+uncertain:'',model.omitted?l('수식 셀은 검증할 수 없어 표시하지 않아요.','Formula cells are unavailable and are not evaluated.'):'',mode==='exceptions'&&['inventory','physical','partial','unavailable'].includes(model.coverage)?l('저장되지 않은 작업 이력은 표시할 수 없어요.','Unrecorded action history is unavailable.'):''].filter(Boolean).join(' · ');
  sourceNote.hidden=!sourceNote.textContent;
  const rows=model[mode];
  visible=applyTableFilters(rows,filters,sort);
  visibleUnits=visible.reduce((n,row)=>n+(row.action?0:row.quantity??0),0);
  if(!reset&&selection&&prior!==undefined&&end!==undefined){
   const a=prior===-1?-1:visible.findIndex(r=>r.rowId===prior),b=end===-1?-1:visible.findIndex(r=>r.rowId===end);
   if((a>=0||prior===-1)&&(b>=0||end===-1))selection={anchor:{row:a,col:selection.anchor.col},end:{row:b,col:selection.end.col}};else selection=null;
  }else selection=null;
  if(!selection)selectionType=null;
  if(reset)viewport.scrollTo(0,0);
  viewport.setAttribute('aria-rowcount',String(visible.length+1));viewport.setAttribute('aria-colcount',String(Math.max(2,columns.length+1)));
  const font=window.getComputedStyle(panel).fontFamily,compactWidth=window.innerWidth<=760;
  const sizingKey=[mode,font,compactWidth,document.fonts?.status].join(':');
  if(widthCache?.model!==model||widthCache.key!==sizingKey){
   const measure=document.createElement('canvas').getContext('2d'),sample=model[mode].slice(0,60);
   const widths=model.headers.map((h,col)=>{
    measure.font='650 14px '+font;const headerWidth=measure.measureText(h).width+(compactWidth?96:75);
    measure.font='500 14px '+font;
    const contentWidth=sample.reduce((max,r)=>cellAvailable(r,col)?Math.max(max,measure.measureText(columnValue(r,col)).width+22):max,0);
    return Math.round(Math.max(105,Math.min(350,Math.max(headerWidth,contentWidth))));
   });
   widthCache={model,key:sizingKey,widths};
  }
  baseWidths=widthCache.widths;applyColumnWidths();
  head.replaceChildren();
  const number=button('#','inspection-table-number');number.setAttribute('aria-label',l('제목 행 선택','Select header row'));number.onclick=()=>{viewport.focus({preventScroll:true});selectWhole('header',0);};head.append(number);
  if(columns.length)for(const [position,col]of columns.entries()){const name=model.headers[col];
   const cell=make('div','inspection-table-column');cell.setAttribute('role','columnheader');cell.setAttribute('aria-colindex',String(position+2));cell.dataset.sourceColumn=String(col);cell.id=panel.id+'-cell--1-'+position;cell.setAttribute('aria-rowindex','1');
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
   label.tabIndex=0;label.setAttribute('role','button');label.setAttribute('aria-label',l('열 선택: ','Select column: ')+name);
   label.addEventListener('pointerdown',event=>startHeaderSelect(event,position));label.addEventListener('click',event=>{if(event.detail===0||event.pointerType==='touch'){viewport.focus({preventScroll:true});if(event.shiftKey&&selection&&selectionType!=='column')choose({row:-1,col:position},true,false);else selectWhole('column',position,event.shiftKey);}});
   label.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectWhole('column',position,event.shiftKey);}});
   const resize=resizeHandle('column',col,name);
   cell.append(handle,label,filter,resize);head.append(cell);
  }else{const cell=make('span','inspection-table-column',model.headers.length?l('기록된 입력 · 표시된 원본 열 없음','Recorded input · no visible RAW columns'):l('기록된 입력 · 원본 열 없음','Recorded input · no RAW columns'));cell.setAttribute('role','columnheader');head.append(cell);}
  applyRowOffsets();lastWindow='';drawWindow();updateFooter();
 }
 function rowDescription(row){
  const statusLabel={accepted:l('정상','Accepted'),excess:l('초과','Excess'),unknown:l('미확인','Unknown'),held:l('보류','Held'),conflict:l('정보 충돌','Conflict'),unverified:l('미검증','Unverified'),canceled:l('취소','Canceled'),retained:l('잔존','Retained'),removed:l('제거','Removed')}[row.status]||row.status;
  const joinLabel={ambiguous:l('중복 원본 행','Ambiguous RAW rows'),unavailable:l('원본 행 미확인','RAW row unavailable'),unmatched:l('원본 행 없음','No matching RAW row')}[row.join];
  const at=typeof row.at==='number'&&Number.isFinite(row.at)?new Date(row.at).toISOString():row.at;
  return [at,row.input,row.id,row.quantity!=null?row.quantity+' EA':'',row.grade,statusLabel,row.action,joinLabel].filter(Boolean).join(' · ');
 }
 function drawWindow(){
  if(!model)return;
  const from=Math.max(0,tableRowAtOffset(offsets,Math.max(0,viewport.scrollTop-HEAD))-6);
  const to=Math.min(visible.length,tableRowAtOffset(offsets,viewport.scrollTop-HEAD+viewport.clientHeight)+10);
  const signature=[from,to].join(':');
  if(signature===lastWindow){syncSelection();return;}lastWindow=signature;
  const docFragment=document.createDocumentFragment();
  for(let i=from;i<to;i++){
   const row=visible[i],line=make('div','inspection-table-row');line.style.top=offsets[i]+'px';line.style.height=(offsets[i+1]-offsets[i])+'px';line.dataset.tableRow=String(i);line.setAttribute('role','row');line.setAttribute('aria-rowindex',String(i+2));
   const index=make('button','inspection-table-index',String(i+1));index.type='button';
   const description=rowDescription(row);index.title=description;index.setAttribute('aria-label',l('기록 ','Record ')+(i+1)+' · '+description);index.dataset.gridRow=i;
   if(row.join!=='matched'&&row.join!=='recorded')index.dataset.unavailable='';
   index.onclick=event=>{if(event.detail===0)selectWhole('row',i,event.shiftKey);detail.textContent=rowDescription(row);detail.title=detail.textContent;};const rowHead=make('div','inspection-table-rowhead');rowHead.setAttribute('role','rowheader');rowHead.append(index,resizeHandle('row',i,String(i+1)));line.append(rowHead);
   if(columns.length&&(model.fields||model.recorded||!(mode==='exceptions'&&row.join!=='matched'))){
    for(let col=0;col<columns.length;col++){
     const sourceCol=columns[col],available=cellAvailable(row,sourceCol),value=available?columnValue(row,sourceCol):'';
     const cell=make('div','inspection-table-cell',value);cell.title=available?value:l('원본 셀 확인 불가','Source cell unavailable');if(!available)cell.dataset.unavailable='';cell.setAttribute('role','gridcell');cell.dataset.row=i;cell.dataset.col=col;cell.dataset.sourceCol=sourceCol;
     cell.id=panel.id+'-cell-'+i+'-'+col;cell.setAttribute('aria-rowindex',String(i+2));cell.setAttribute('aria-colindex',String(col+2));
     if(model.fields&&sourceCol>=model.entryStart&&row.editable){
      cell.dataset.entry=model.fields[sourceCol-model.entryStart].id;
      cell.setAttribute('aria-readonly','false');
     }
     line.append(cell);
    }
   }else{const cell=make('div','inspection-table-evidence',description);cell.setAttribute('role','gridcell');line.append(cell);}
   docFragment.append(line);
  }
  body.replaceChildren(docFragment);syncSelection(true);
 }
 // Changing a range is a paint-only operation. Keep the virtual rows, resize
 // handles and cell identity stable unless the viewport or actual data changes.
 function syncSelection(force=false){
  const bounds=selection&&selectionBounds(selection.anchor,selection.end);
  const signature=[selectionType,bounds?.top,bounds?.bottom,bounds?.left,bounds?.right,selection?.end.row,selection?.end.col].join(':');
  if(!force&&signature===lastSelection)return;lastSelection=signature;
  for(const line of body.querySelectorAll('[data-table-row]')){
   const row=Number(line.dataset.tableRow),within=!!bounds&&row>=bounds.top&&row<=bounds.bottom;
   const rowHead=line.firstElementChild,whole=String(within&&selectionType==='row');
   if(rowHead.getAttribute('aria-selected')!==whole)rowHead.setAttribute('aria-selected',whole);
   for(const cell of line.querySelectorAll('[data-row][data-col]')){
    const col=Number(cell.dataset.col),selected=within&&col>=bounds.left&&col<=bounds.right;
    if(cell.getAttribute('aria-selected')!==String(selected))cell.setAttribute('aria-selected',String(selected));
    cell.toggleAttribute('data-selected',selected);cell.toggleAttribute('data-active',selection?.end.row===row&&selection?.end.col===col);
   }
  }
  let edge=body.querySelector('.inspection-table-selection-outline');
  // One rectangle across the whole range, even when rows are virtualized.
  if(bounds&&bounds.bottom>=0&&displayWidths.length){
   if(!edge){edge=make('div','inspection-table-selection-outline');edge.setAttribute('aria-hidden','true');body.append(edge);}
   const top=Math.max(0,bounds.top);edge.style.top=offsets[top]+'px';edge.style.height=(offsets[bounds.bottom+1]-offsets[top])+'px';edge.toggleAttribute('data-includes-header',bounds.top<0);
   edge.style.left=(76+displayWidths.slice(0,bounds.left).reduce((n,w)=>n+w,0))+'px';
   edge.style.width=displayWidths.slice(bounds.left,bounds.right+1).reduce((n,w)=>n+w,0)+'px';
  }else edge?.remove();
  syncHeaderSelection();
  if(selection){
   const id=panel.id+'-cell-'+selection.end.row+'-'+selection.end.col;
   if(document.getElementById(id))viewport.setAttribute('aria-activedescendant',id);else viewport.removeAttribute('aria-activedescendant');
  }else viewport.removeAttribute('aria-activedescendant');
 }
 function updateFooter(){
  const text=l('기록 ','Records ')+visible.length+' · '+visibleUnits+' EA';if(count.textContent!==text)count.textContent=text;
  copy.disabled=!selection||!columns.length;
  const selectedDetail=selection&&visible[selection.end.row]?rowDescription(visible[selection.end.row]):'';if(detail.textContent!==selectedDetail)detail.textContent=selectedDetail;
 }
 function choose(next,extend=false,scroll=true){
  if(!columns.length)return;
  next={row:clamp(next.row,-1,visible.length-1),col:clamp(next.col,0,columns.length-1)};
  const anchor=extend&&selection?selection.anchor:next;
  if(!scroll&&!selectionType&&selection?.anchor.row===anchor.row&&selection.anchor.col===anchor.col&&selection.end.row===next.row&&selection.end.col===next.col)return;
  selection={anchor,end:next};selectionType=null;
  if(scroll){
   const topNow=viewport.scrollTop,leftNow=viewport.scrollLeft,height=viewport.clientHeight,width=viewport.clientWidth;
   if(next.row>=0){const top=offsets[next.row]+HEAD,bottom=offsets[next.row+1]+HEAD;
    if(top<topNow+HEAD)viewport.scrollTop=top-HEAD;
    else if(bottom>topNow+height)viewport.scrollTop=bottom-height;
   }
   const left=76+displayWidths.slice(0,next.col).reduce((n,w)=>n+w,0),right=left+displayWidths[next.col];
   if(left<leftNow+76)viewport.scrollLeft=left-76;
   else if(right>leftNow+width)viewport.scrollLeft=right-width;
  }
  drawWindow();updateFooter();
 }
 const cellPoint=target=>{const cell=target?.closest?.('[data-row][data-col]');if(cell&&body.contains(cell))return {row:Number(cell.dataset.row),col:Number(cell.dataset.col)};const header=target?.closest?.('[data-source-column]');return header&&head.contains(header)&&!target.closest('button')?{row:-1,col:columns.indexOf(Number(header.dataset.sourceColumn))}:null;};
 viewport.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest('.entry-cell-input'))return;
  const rowHead=event.target.closest('[data-grid-row]');
  if(rowHead&&body.contains(rowHead)&&columns.length){
   event.preventDefault();viewport.focus({preventScroll:true});selectWhole('row',Number(rowHead.dataset.gridRow),event.shiftKey);drag={pointer:event.pointerId,whole:'row'};viewport.setPointerCapture(event.pointerId);return;
  }
  const point=cellPoint(event.target);if(!point)return;
  if(event.pointerType==='mouse'){event.preventDefault();viewport.focus({preventScroll:true});choose(point,event.shiftKey,false);drag={pointer:event.pointerId};viewport.setPointerCapture(event.pointerId);}
 });
 viewport.addEventListener('pointermove',event=>{
  if(!drag||drag.pointer!==event.pointerId)return;
  if(drag.whole==='row'){
   const r=viewport.getBoundingClientRect();if(event.clientY<r.top+HEAD)viewport.scrollTop-=ROW;else if(event.clientY>r.bottom-14)viewport.scrollTop+=ROW;
   selectWhole('row',tableRowAtOffset(offsets,viewport.scrollTop+event.clientY-r.top-HEAD),true);return;
  }
  const target=document.elementFromPoint(event.clientX,event.clientY),point=target&&cellPoint(target);
  if(point)choose(point,true,false);
  else{
   const r=viewport.getBoundingClientRect();if(event.clientY<r.top+HEAD)viewport.scrollTop-=ROW;else if(event.clientY>r.bottom-14)viewport.scrollTop+=ROW;
   const hit=document.elementFromPoint(clamp(event.clientX,r.left+2,r.right-2),clamp(event.clientY,r.top+2,r.bottom-2)),p=hit&&cellPoint(hit);if(p)choose(p,true,false);
  }
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(type,()=>{drag=null;});
 viewport.addEventListener('click',event=>{const point=cellPoint(event.target);if(point&&point.row>=0&&event.detail&&event.pointerType!=='mouse'){viewport.focus({preventScroll:true});choose(point,event.shiftKey,false);}});
 viewport.addEventListener('scroll',()=>drawWindow(),{passive:true});
 const entryTools=make('div','entry-tools'),addField=button(''),xlsx=button('XLSX'),split=make('select','entry-split');
 let submitting=false;
 function setupEntryTools(config,next){
  addField.textContent=l('+ 필드','+ Field');addField.hidden=!config.edit;
  const name=l('시트 나누기','Split sheets');
  split.setAttribute('aria-label',name);
  split.replaceChildren(new window.Option(name,''));
  for(const field of config.fields)split.append(new window.Option(field.name,field.id));
  if(!config.fields.some(field=>field.id==='grade')&&next.accepted.some(row=>row.grade))
   split.append(new window.Option(l('실물 등급','Physical Grade'),'grade'));
  split.hidden=split.options.length===1;
  entryTools.append(addField,split,xlsx);toolbar.append(entryTools);
 }
 addField.onclick=async()=>{
  if(dock?.pending())return;
  await entryProfile().edit?.();
  if(opened)void load(false);
 };
 function live(snapshot){
  const current=eligible();
  return opened&&!pending&&snapshot===model&&current?.key===currentScope&&current.source===loadedSource&&
   current.token===loadedToken&&entryProfile().profile===snapshot?.config?.profile;
 }
 xlsx.onclick=async()=>{
  const snapshot=model;
  if(!snapshot||!live(snapshot)||submitting)return;
  try{
   await downloadScanHistory({host:panel,scope:snapshot.exportData.accepted[0]?.scope,english:l(false,true),
    project:()=>snapshot.exportData,isCurrent:()=>live(snapshot),split:split.value});
  }catch{detail.textContent=l('시트 수와 파일 크기를 확인하세요.','Check worksheet count and file size.');}
 };
 async function paste(values,point,editor){
  const snapshot=model;
  if(!snapshot||!live(snapshot)||submitting||dock?.pending())return;
  const save=prepare(snapshot.config);
  submitting=true;
  try{
   const bounds=point?selectionBounds(point):selectionBounds(selection.anchor,selection.end);
   if(!values.length||bounds.top<0||!save||
      (bounds.top!==bounds.bottom||bounds.left!==bounds.right)&&
      (bounds.bottom-bounds.top+1!==values.length||bounds.right-bounds.left+1!==values[0].length))throw Error();
   const patches=values.map((line,i)=>{
    const row=visible[bounds.top+i];
    if(!row?.editable||line.length!==values[0].length)throw Error();
    return {id:row.id,values:line.map((value,j)=>{
     const field=snapshot.fields?.[columns[bounds.left+j]-snapshot.entryStart];
     if(!field||!validEntryValue(field,value))throw Error();
     return [field.id,value];
    })};
   });
   if(!await save(patches))throw Error();
   editor?.remove();viewport.focus({preventScroll:true});
   if(opened)await load(false);
  }catch{
   detail.textContent=l('저장하지 못했어요. 낱개 기록과 입력 범위, 형식을 확인하세요.','Not saved. Check single units, range and field types.');
   editor?.focus();
  }finally{submitting=false;}
 }
 viewport.addEventListener('paste',event=>{
  if(!selection||event.target.closest('input')||!model?.fields)return;
  event.preventDefault();
  try{void paste(parseDelimited(event.clipboardData.getData('text/plain'),'\t',true));}
  catch{detail.textContent=l('붙여넣을 값을 확인하세요.','Check pasted data.');}
 });
 function editCell(cell){
  if(!cell?.dataset.entry||submitting||dock?.pending()||cell.querySelector('input'))return;
  const snapshot=model,point=cellPoint(cell),id=visible[point.row].id,source=columns[point.col],editor=make('input','entry-cell-input'),original=cell.textContent;
  editor.value=original;editor.setAttribute('aria-label',model.headers[columns[point.col]]);
  cell.replaceChildren(editor);editor.focus();editor.select();
  editor.onkeydown=event=>{
   event.stopPropagation();
   if(event.isComposing||event.keyCode===229)return;
   if(event.key==='Enter'){
    event.preventDefault();
    if(live(snapshot)&&visible[point.row]?.id===id&&columns[point.col]===source)void paste([[editor.value]],point,editor);
   }
   if(event.key==='Escape'){event.preventDefault();cell.textContent=original;viewport.focus();}
  };
 }
 viewport.addEventListener('dblclick',event=>{
  // Mouse range selection captures the pointer on the viewport.
  const hit=document.elementFromPoint(event.clientX,event.clientY)?.closest('.inspection-table-cell[data-entry]');
  if(hit&&body.contains(hit))editCell(hit);
 });
 viewport.addEventListener('keydown',event=>{
  if(selection&&!event.isComposing&&['Enter','F2'].includes(event.key)){
   event.preventDefault();
   editCell(body.querySelector('[data-row="'+selection.end.row+'"][data-col="'+selection.end.col+'"]'));
  }
 });
 async function copySelection(){
  if(!opened||!selection)return;
  const text=tableSelectionTSV(visible,selection,columns,model.headers);
  try{await window.navigator.clipboard.writeText(text);if(opened)detail.textContent=l('선택 셀 복사됨','Selected cells copied');}
  catch{if(opened)detail.textContent=l('복사 권한을 확인해 주세요.','Clipboard permission is unavailable.');}
 }
 viewport.addEventListener('keydown',event=>{
  if(event.target!==viewport)return;
  const control=event.ctrlKey||event.metaKey;
  if(event.key===' '&&(control||event.shiftKey)&&columns.length){event.preventDefault();event.stopPropagation();const at=selection?.end??{row:0,col:0};selectWhole(control?'column':at.row<0?'header':'row',control?at.col:at.row,false);return;}
  if(control&&event.key.toLowerCase()==='c'){event.preventDefault();event.stopPropagation();void copySelection();return;}
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close({focus:true});return;}
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key)||!columns.length)return;
  event.preventDefault();event.stopPropagation();
  const at=selection?.end??{row:0,col:0},next={...at};
  if(event.key==='ArrowDown')next.row=control?controlDown(visible,{...at,col:columns[at.col]}):at.row+1;
  if(event.key==='ArrowUp')next.row=control?-1:at.row-1;
  if(event.key==='ArrowLeft')next.col=control?0:at.col-1;
  if(event.key==='ArrowRight')next.col=control?columns.length-1:at.col+1;
  if(event.key==='Home'){next.col=0;if(control)next.row=-1;}
  if(event.key==='End'){next.col=columns.length-1;if(control)next.row=visible.length-1;}
  if(event.key==='PageUp')next.row=tableRowAtOffset(offsets,Math.max(0,offsets[Math.max(0,at.row)]-viewport.clientHeight+HEAD));
  if(event.key==='PageDown')next.row=tableRowAtOffset(offsets,offsets[Math.max(0,at.row)]+viewport.clientHeight-HEAD);
  choose(next,event.shiftKey);
 });
 copy.onclick=()=>void copySelection();
 normal.onclick=()=>switchMode('accepted');exceptions.onclick=()=>switchMode('exceptions');
 function switchMode(next){if(next===mode)return;mode=next;filters.clear();sort=null;clearPicker(false);paint({reset:true});}
 clear.onclick=()=>{filters.clear();sort=null;clearPicker(false);paint({reset:true});};
 back.onclick=()=>close({focus:true});
 document.addEventListener('keydown',event=>{
  if(!opened||event.key!=='Escape'||event.defaultPrevented||event.repeat||event.isComposing||event.ctrlKey||event.altKey||event.shiftKey||event.metaKey||document.querySelector('dialog[open]')||!(panel.contains(event.target)||event.target===scanner()))return;
  event.preventDefault();event.stopImmediatePropagation();if(!picker.hidden)clearPicker();else close({focus:true});
 },true);
 toggle.onclick=event=>open({keyboard:event.detail===0,fromToggle:true});
 function canGesture(event){
  if(opened||performance.now()<gestureReadyAt||!eligible()||document.querySelector('dialog[open]')||event.target.closest('.inspection-glass-ledger,.inspection-recent-ledger,.inspection-results-scroll,.inspection-results-body,.inspection-glass-head,.physical-scope-context,.inspection-scan-dock,.inspection-action-widget,.inspection-table-page,.scope-receipt-popover,.inspection-discrepancy-pane')||isEditable(event.target))return false;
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
 toggle.addEventListener('wheel',event=>{if(event.deltaY>0){event.preventDefault();open({fromToggle:true});}},{passive:false});
 toggle.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')touch={id:event.pointerId,x:event.clientX,y:event.clientY};});
 toggle.addEventListener('pointerup',event=>{if(touch?.id===event.pointerId&&touch.y-event.clientY>40)open({fromToggle:true});touch=null;});
 // A fresh down-pull at the table's top returns to the scan screen. Scrolling
 // within the table, filtering, horizontal gestures or selecting never closes it.
 let reverseWheel=0,reverseAt=0,innerWheelAt=0,returnTouch=null;
 const canReturn=target=>opened&&performance.now()>=gestureReadyAt&&picker.hidden&&!drag&&!headerSelect&&!columnDrag&&!resizeDrag&&panel.contains(target)&&!isEditable(target)&&viewport.scrollTop<=1&&panel.scrollTop<=1;
 panel.addEventListener('wheel',event=>{
  const now=performance.now();
  if(event.ctrlKey||event.shiftKey||Math.abs(event.deltaX)>Math.abs(event.deltaY)||event.deltaY>=0||viewport.scrollTop>1||panel.scrollTop>1){reverseWheel=0;innerWheelAt=now;return;}
  if(!canReturn(event.target)||now-innerWheelAt<180)return;
  const delta=-event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1);
  reverseWheel=now-reverseAt>350?delta:reverseWheel+delta;reverseAt=now;
  if(reverseWheel>65){reverseWheel=0;event.preventDefault();close({focus:true});}
 },{passive:false});
 panel.addEventListener('touchstart',event=>{
  const p=event.touches[0];returnTouch=event.touches.length===1&&canReturn(event.target)?{id:p.identifier,x:p.clientX,y:p.clientY}:null;
 },{passive:true});
 panel.addEventListener('touchend',event=>{
  const start=returnTouch;returnTouch=null;const p=[...event.changedTouches].find(item=>item.identifier===start?.id);
  if(p&&canReturn(event.target)&&p.clientY-start.y>65&&Math.abs(p.clientX-start.x)<50)close({focus:true});
 },{passive:true});
 panel.addEventListener('touchcancel',()=>returnTouch=null,{passive:true});
 let compact=window.innerWidth<=760;
 const resized=()=>{if(!eligible())return;geometry();const next=window.innerWidth<=760;if(opened&&model){if(next!==compact)paint();else drawWindow();}compact=next;};
 window.addEventListener('resize',resized);
 window.visualViewport?.addEventListener('resize',resized);
 window.visualViewport?.addEventListener('scroll',resized);
 new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-beam-view']});
 new MutationObserver(()=>{updateLabels();if(opened&&model){clearPicker(false);if(model.recorded)void load(false);else paint();}update();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 new MutationObserver(update).observe(root,{attributes:true,attributeFilter:['hidden','inert']});
 function mutableSizes(kind){
  const outer=kind==='column'?columnSizes:rowSizes,key=kind==='column'?schema:currentScope;
  let map=outer.get(key);if(!map){map=new Map();outer.set(key,map);}return map;
 }
 function applyColumnWidths(){
  const sizes=mutableSizes('column');
  displayWidths=columns.map(col=>sizes.get(col)??baseWidths[col]);
  table.style.setProperty('--source-grid-cols',['76px',...(displayWidths.length?displayWidths.map(width=>width+'px'):['minmax(220px,1fr)'])].join(' '));
  table.style.minWidth=(76+displayWidths.reduce((n,w)=>n+w,0))+'px';
 }
 function applyRowOffsets(){
  offsets=tableRowOffsets(visible,mutableSizes('row'),ROW);
  body.style.height=offsets.at(-1)+'px';
 }
 function selectWhole(kind,index,extend=false){
  if(!columns.length||kind==='row'&&!visible.length)return;
  if(kind==='header'){selection={anchor:{row:-1,col:0},end:{row:-1,col:columns.length-1}};}
  else if(kind==='column'){
   index=clamp(index,0,columns.length-1);const start=extend&&selectionType==='column'?selection.anchor.col:index;
   selection={anchor:{row:-1,col:start},end:{row:visible.length-1,col:index}};
  }else{
   index=clamp(index,0,visible.length-1);const start=extend&&selectionType==='row'?selection.anchor.row:index;
   selection={anchor:{row:start,col:0},end:{row:index,col:columns.length-1}};
  }
  selectionType=kind;drawWindow();updateFooter();
 }
 function syncHeaderSelection(){
  const bounds=selection&&selectionBounds(selection.anchor,selection.end);
  for(const node of head.querySelectorAll('[data-source-column]')){
   const position=columns.indexOf(Number(node.dataset.sourceColumn));
   const selected=String(!!(bounds&&bounds.top<0&&position>=bounds.left&&position<=bounds.right));if(node.getAttribute('aria-selected')!==selected)node.setAttribute('aria-selected',selected);
  }
  let edge=head.querySelector('.inspection-table-header-selection-outline');
  if(bounds&&bounds.top<0&&displayWidths.length){if(!edge){edge=make('div','inspection-table-header-selection-outline');edge.setAttribute('aria-hidden','true');head.append(edge);}edge.toggleAttribute('data-includes-body',bounds.bottom>=0);edge.style.left=(76+displayWidths.slice(0,bounds.left).reduce((n,w)=>n+w,0))+'px';edge.style.width=displayWidths.slice(bounds.left,bounds.right+1).reduce((n,w)=>n+w,0)+'px';}else edge?.remove();
 }
 function startHeaderSelect(event,position){
  if(event.button!==0||event.pointerType==='touch')return; // touch uses tap, not swallowed horizontal scroll
  event.preventDefault();event.stopPropagation();viewport.focus({preventScroll:true});
  const extend=event.shiftKey&&selection&&selectionType!=='column';
  if(extend)choose({row:-1,col:position},true,false);else selectWhole('column',position,event.shiftKey);
  headerSelect={id:event.pointerId,position,rect:!!extend};head.setPointerCapture(event.pointerId);
 }
 head.addEventListener('pointermove',event=>{
  if(!headerSelect||event.pointerId!==headerSelect.id)return;
  const r=viewport.getBoundingClientRect();if(event.clientX>r.right-28)viewport.scrollLeft+=32;else if(event.clientX<r.left+28)viewport.scrollLeft-=32;
  const positions=[...head.querySelectorAll('[data-source-column]')];
  const index=positions.findIndex(node=>event.clientX<node.getBoundingClientRect().right);
  const point=cellPoint(document.elementFromPoint(event.clientX,event.clientY));
  if(point&&point.row>=0){if(!headerSelect.rect){selection={anchor:{row:-1,col:headerSelect.position},end:{row:-1,col:headerSelect.position}};headerSelect.rect=true;}choose(point,true,false);}
  else if(headerSelect.rect)choose({row:-1,col:index<0?columns.length-1:index},true,false);
  else selectWhole('column',index<0?columns.length-1:index,true);
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])head.addEventListener(type,()=>headerSelect=null);
 function resizeHandle(kind,index,name){
  const handle=button('', 'inspection-table-resize-'+kind);handle.dataset.resizeKind=kind;handle.dataset.resizeIndex=String(index);
  handle.setAttribute('aria-label',l(kind==='column'?'열 너비 조절: ':'행 높이 조절: ',kind==='column'?'Resize column: ':'Resize row: ')+name);
  handle.title=l('드래그로 크기 조절 · 두 번 클릭하면 자동 맞춤','Drag to resize · Double click to auto-fit');
  handle.addEventListener('pointerdown',event=>beginResize(event,kind,index));
  handle.addEventListener('dblclick',event=>{event.preventDefault();event.stopPropagation();autoFit(kind,index);});
  handle.addEventListener('keydown',event=>{
   const plus=kind==='column'?'ArrowRight':'ArrowDown',minus=kind==='column'?'ArrowLeft':'ArrowUp';
   if(event.key==='Enter'||event.key===' '){event.preventDefault();autoFit(kind,index);}
   else if(event.altKey&&(event.key===plus||event.key===minus)){event.preventDefault();changeSize(kind,selectedSizes(kind,index),sizeOf(kind,index)+(event.key===plus?8:-8));}
  });
  return handle;
 }
 function selectedSizes(kind,index){
  if(!selection||selectionType!==kind)return [index];
  const b=selectionBounds(selection.anchor,selection.end),position=kind==='column'?columns.indexOf(index):index;
  if(kind==='column')return position>=b.left&&position<=b.right?columns.slice(b.left,b.right+1):[index];
  return position>=b.top&&position<=b.bottom?Array.from({length:b.bottom-b.top+1},(_,i)=>b.top+i):[index];
 }
 function sizeOf(kind,index){return kind==='column'?displayWidths[columns.indexOf(index)]:offsets[index+1]-offsets[index];}
 function changeSize(kind,indices,size){
  const min=kind==='column'?(window.innerWidth<=760?120:86):ROW_MIN,max=kind==='column'?COL_MAX:ROW_MAX;
  size=Math.round(clamp(size,min,max));const sizes=mutableSizes(kind);
  let changed=false;for(const index of indices){const key=kind==='column'?index:visible[index].rowId;if(sizeOf(kind,index)!==size){sizes.set(key,size);changed=true;}}
  if(!changed)return;
  if(kind==='column'){applyColumnWidths();syncSelection(true);}else{
   applyRowOffsets();for(const line of body.querySelectorAll('[data-table-row]')){const row=Number(line.dataset.tableRow);line.style.top=offsets[row]+'px';line.style.height=(offsets[row+1]-offsets[row])+'px';}
   drawWindow();syncSelection(true);
  }
 }
 function contentFit(kind,indices){
  const measure=document.createElement('canvas').getContext('2d'),font=window.getComputedStyle(panel).fontFamily;
  const cellFont='500 14px '+font,headFont='650 14px '+font;
  let best=kind==='column'?86:ROW;
  const maximum=kind==='column'?COL_MAX:ROW_MAX;
  if(kind==='column'){
   for(const col of indices){
    measure.font=headFont;best=Math.max(best,measure.measureText(model.headers[col]).width+(window.innerWidth<=760?96:75));
    measure.font=cellFont;
    for(const row of visible)if(cellAvailable(row,col)){
     for(const line of columnValue(row,col).split(/\r?\n/u)){best=Math.max(best,measure.measureText(line).width+22);if(best>=maximum)return maximum;}
    }
   }
  }else{
   measure.font=cellFont;
   for(const index of indices)for(const [position,col]of columns.entries())if(cellAvailable(visible[index],col)){
    const width=Math.max(1,displayWidths[position]-22);let lines=0;
    for(const line of columnValue(visible[index],col).split(/\r?\n/u))lines+=Math.max(1,Math.ceil(measure.measureText(line).width/width));
    best=Math.max(best,lines*20+12);if(best>=maximum)return maximum;
   }
  }
  return Math.ceil(best);
 }
 function autoFit(kind,index){if(model){const indices=selectedSizes(kind,index);changeSize(kind,indices,contentFit(kind,indices));}}
 function beginResize(event,kind,index){
  if(event.button!==0||resizeDrag)return;
  event.preventDefault();event.stopPropagation();
  const now=performance.now(),same=resizeTap?.kind===kind&&resizeTap.index===index&&now-resizeTap.at<400;
  if(same){resizeTap=null;autoFit(kind,index);return;}
  const captureNode=kind==='column'?head:viewport;
  resizeDrag={id:event.pointerId,kind,index,indices:selectedSizes(kind,index),start:kind==='column'?event.clientX:event.clientY,size:sizeOf(kind,index),moved:false};
  captureNode.setPointerCapture(event.pointerId);
 }
 function applyPendingSize(current){if(current.pending===undefined)return;const size=current.pending;current.pending=undefined;changeSize(current.kind,current.indices,size);}
 function finishResize(){const current=resizeDrag;if(!current)return;if(current.frame)window.cancelAnimationFrame(current.frame);applyPendingSize(current);resizeDrag=null;}
 for(const node of [head,viewport]){
  node.addEventListener('pointermove',event=>{
   if(!resizeDrag||event.pointerId!==resizeDrag.id)return;
   const delta=(resizeDrag.kind==='column'?event.clientX:event.clientY)-resizeDrag.start;
   if(Math.abs(delta)<3&&!resizeDrag.moved)return;
   const current=resizeDrag;current.moved=true;current.pending=current.size+delta;
   if(!current.frame)current.frame=window.requestAnimationFrame(()=>{current.frame=0;if(resizeDrag===current)applyPendingSize(current);});
  });
  node.addEventListener('pointerup',event=>{
   if(!resizeDrag||event.pointerId!==resizeDrag.id)return;
   const {kind,index,moved}=resizeDrag;finishResize();if(!moved)resizeTap={kind,index,at:performance.now()};else resizeTap=null;
  });
  node.addEventListener('pointercancel',()=>{finishResize();resizeTap=null;});
  node.addEventListener('lostpointercapture',finishResize);
 }
 function reorder(next,focusCol){
  if(!model||next.every((col,i)=>col===columns[i]))return;
  const hadSelection=!!selection;selection=remapTableSelection(selection,columns,next);if(!selection)selectionType=null;
  const priorVisible=new Set(columns),replacement=next.slice();fullOrder=fullOrder.map(col=>priorVisible.has(col)?replacement.shift():col);
  columns=next;orders.set(schema,fullOrder.slice());clearPicker(false);paint();
  if(hadSelection&&!selection)detail.textContent=l('열 순서가 바뀌어 흩어진 셀 선택을 해제했어요.','Selection cleared because the moved cells are no longer contiguous.');
  if(focusCol!==undefined)head.querySelector('[data-move-column="'+focusCol+'"]')?.focus({preventScroll:true});
 }
 resetColumns.onclick=()=>{
  const natural=model.headers.map((_,i)=>i),shown=new Set(columns),next=natural.filter(col=>shown.has(col));
  const hadSelection=!!selection;selection=remapTableSelection(selection,columns,next);if(!selection)selectionType=null;
  fullOrder=natural;columns=next;orders.set(schema,natural.slice());clearPicker(false);paint();
  if(hadSelection&&!selection)detail.textContent=l('열 순서가 바뀌어 흩어진 셀 선택을 해제했어요.','Selection cleared because the moved cells are no longer contiguous.');
 };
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
  columnDrag.moved=true;
  const viewportRect=viewport.getBoundingClientRect();
  if(event.clientX>viewportRect.right-28)viewport.scrollLeft+=32;
  else if(event.clientX<viewportRect.left+28)viewport.scrollLeft-=32;
  const coordinates=[...head.querySelectorAll('[data-source-column]')].map(node=>({node,rect:node.getBoundingClientRect()}));
  let index=coordinates.findIndex(({rect})=>event.clientX<rect.left+rect.width/2);
  if(index<0)index=coordinates.length;
  if(columnDrag.indicated&&columnDrag.insertion===index)return;
  clearColumnFeedback();columnDrag.insertion=index;columnDrag.indicated=true;
  head.querySelector('[data-source-column="'+columnDrag.col+'"]')?.setAttribute('data-column-drag','');
  if(index<coordinates.length)coordinates[index].node.dataset.insertBefore='';else if(index)coordinates[index-1].node.dataset.insertAfter='';
 });
 head.addEventListener('pointerup',event=>{
  if(!columnDrag||event.pointerId!==columnDrag.id)return;
  const {moved,col,insertion}=columnDrag;columnDrag=null;clearColumnFeedback();
  if(moved)reorder(moveTableColumn(columns,col,insertion),col);
 });
 for(const type of ['pointercancel','lostpointercapture'])head.addEventListener(type,()=>{columnDrag=null;clearColumnFeedback();});
 function changeVisibility(shown){
  const next=fullOrder.filter(col=>shown.has(col)),hadSelection=!!selection,removedFilters=[...filters.keys()].filter(col=>!shown.has(col)),removedSort=sort&&!shown.has(sort.col);
  selection=remapTableSelection(selection,columns,next);if(!selection)selectionType=null;
  for(const col of removedFilters)filters.delete(col);if(removedSort)sort=null;
  columnVisibility.set(schema,new Set(shown));columns=next;clearPicker(false);paint();
  const notices=[];if(removedFilters.length||removedSort)notices.push(l('숨긴 열의 필터 또는 정렬을 해제했어요.','Filters or sorting on hidden columns were cleared.'));
  if(hadSelection&&!selection)notices.push(l('숨긴 열이 포함된 셀 선택을 해제했어요.','Selection containing hidden columns was cleared.'));
  if(notices.length)detail.textContent=notices.join(' · ');
 }
 columnPicker.onclick=()=>{
  if(!model?.headers.length)return;if(pickerCol==='columns'&&!picker.hidden){clearPicker();return;}
  clearPicker(false);pickerCol='columns';picker.hidden=false;columnPicker.setAttribute('aria-expanded','true');
  picker.setAttribute('aria-label',l('표시할 원본 열','Visible source columns'));
  const title=make('div','inspection-filter-heading');title.append(make('strong','',l('열 표시','Show columns')));
  const x=button('×','inspection-filter-close');x.setAttribute('aria-label',l('닫기','Close'));x.onclick=()=>clearPicker();title.append(x);
  const selected=new Set(columns),actions=make('div','inspection-filter-actions'),defaults=button(l('중요한 열만','Important columns')),all=button(l('모든 열 표시','Show all columns'));
  const search=make('input','inspection-filter-search');search.type='search';search.placeholder=l('열 이름 검색','Find columns');search.setAttribute('aria-label',search.placeholder);
  const list=make('div','inspection-filter-values');list.style.maxHeight='230px';
  function draw(){
   const query=search.value.toLocaleLowerCase();list.replaceChildren();
   for(const col of fullOrder){const header=model.headers[col];if(!header.toLocaleLowerCase().includes(query))continue;
    const label=make('label'),check=make('input');check.type='checkbox';check.checked=selected.has(col);
    check.setAttribute('aria-label',(header||l('빈 제목','Blank header'))+' · '+(col+1));
    check.onchange=()=>{if(check.checked)selected.add(col);else selected.delete(col);};
    label.append(check,make('span','',header||l('(빈 제목)','(Blank header)')));list.append(label);
   }
  }
  defaults.onclick=()=>{selected.clear();model.defaultColumns.forEach(col=>selected.add(col));draw();};
  all.onclick=()=>{selected.clear();model.headers.forEach((_,col)=>selected.add(col));draw();};
  actions.append(defaults,all);search.oninput=draw;
  const apply=button(l('적용','Apply'),'inspection-filter-apply');apply.onclick=()=>{changeVisibility(selected);columnPicker.focus({preventScroll:true});};
  picker.append(title,actions,search,list,apply);draw();
  const p=panel.getBoundingClientRect(),a=columnPicker.getBoundingClientRect();
  picker.style.left=clamp(a.right-p.left-picker.offsetWidth,6,Math.max(6,p.width-picker.offsetWidth-6))+'px';
  picker.style.top=clamp(a.bottom-p.top+4,6,Math.max(6,p.height-picker.offsetHeight-6))+'px';search.focus({preventScroll:true});
 };
 function showPicker(col,anchor){
  if(!model)return;
  if(pickerCol===col&&!picker.hidden){clearPicker();return;}
  clearPicker(false);pickerCol=col;picker.hidden=false;anchor.setAttribute('aria-expanded','true');
  const heading=make('div','inspection-filter-heading');
  const title=make('strong','',model.headers[col]||l('빈 제목','Blank header'));
  const x=button('×','inspection-filter-close');x.setAttribute('aria-label',l('닫기','Close'));x.onclick=()=>clearPicker();
  heading.append(title,x);picker.setAttribute('aria-label',l('열 필터: ','Filter column: ')+title.textContent);
  const sortBar=make('div','inspection-filter-actions');
  const field=model.fields?.[col-model.entryStart];
  const kind=field?(['number','date'].includes(field.type)?field.type:'text'):columnType(model[mode],col);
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
   const query=search.value.toLocaleLowerCase();matching=values.filter(value=>(value||l('(빈 셀)','(Blank)')).toLocaleLowerCase().includes(query));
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
 document.addEventListener('pointerdown',e=>{if(opened&&!picker.hidden&&!picker.contains(e.target)&&!e.target.closest('[data-filter-col]')&&e.target!==columnPicker)clearPicker(false);},true);
 updateLabels();
 return {update,entering:()=>dock?.pending(),accepted:event=>dock?.accepted(event),close:()=>close({immediate:true}),isOpen:()=>opened};
}
