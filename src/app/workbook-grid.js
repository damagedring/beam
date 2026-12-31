import {guardFocusedAction} from '../ui/action-confirmation.js';
import {selectionBounds,safeClipboardCell} from '../components/inspection-console/inspection-table-model.js';
import {columnLetter,editRange} from '../import/workbook-edits.js';

export async function openWorkbookGrid({document,l,file,apply,mapping,save,check,localizeError,read}){
 function node(tag,parent,cls,text){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!==undefined)el.textContent=text;
  parent.append(el);
  return el;
 }
 function button(parent,cls,label,action,glyph){
  const el=node('button',parent,cls,glyph?undefined:label);
  if(!glyph&&['raw-apply','raw-save'].includes(cls)){el.textContent='';node('span',el,'',label);}
  el.type='button';el.onclick=action;
  if(['raw-apply','raw-save'].includes(cls))guardFocusedAction(el);
  el.ariaLabel=label;
  if(glyph){
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','beam-ui-icon');
   use.setAttribute('href','#beam-glyph-'+glyph);svg.append(use);el.append(svg);
  }
  return el;
 }
 const dialog=node('dialog',document.body,'raw-editor'),head=node('header',dialog);
 dialog.id='rawWorkbookEditor';
 dialog.ariaLabel=l('RAW 수정','Edit RAW');
 const close=()=>{if(!applying)dialog.close();};
 button(head,'',l('뒤로','Back'),close,'chevron-left');
 const title=node('div',head);
 node('h2',title,'',dialog.ariaLabel);node('small',title,'',file.name);
 button(head,'',l('취소','Cancel'),close,'close');
 const tools=node('div',dialog,'raw-tools');
 const paste=button(tools,'',l('붙여넣기','Paste'),async()=>{
  const from=anchor,tab=name;
  try{
   const text=await navigator.clipboard.readText();
   if(dialog.open&&tab===name&&from===anchor&&ready&&!applying)write(text);
  }catch{status.textContent=l('셀을 선택하고 Ctrl+V 또는 ⌘V로 붙여넣으세요.','Select a cell and press Ctrl+V or ⌘V.');}
 });
 const status=node('span',tools);status.setAttribute('role','status');
 const viewport=node('div',dialog,'raw-scroll'),canvas=node('div',viewport,'raw-canvas');
 viewport.tabIndex=0;viewport.setAttribute('role','grid');
 const tabs=node('div',dialog,'raw-tabs');
 const footer=node('footer',dialog);
 node('span',footer,'',l('원본 파일 유지 · 이 창의 기준 데이터에 반영','Original file unchanged · Applies in this window'));
 const commit=button(footer,'raw-apply',l('RAW 변경 사항 적용','Apply RAW changes'),async()=>{
  if(!ready||applying||!draft.size)return;
  applying=true;dialog.inert=true;
  try{await apply(draft);dialog.close();}
  catch(error){report(error);}
  finally{applying=false;dialog.inert=false;}
 });
 const popup=node('div',dialog,'raw-link-panel');popup.hidden=true;
 const selections=new Map(),draft=new Map(),widths=new Map(),height=40,gutter=58;
 let lastRow=0,totalCols=0;
 let sheets=[],name='',rows,preview,numbers,links,maxRow,maxCol,anchor,end,ready=false,applying=false,drag,editor;
 const report=error=>{status.textContent=error instanceof RangeError?l('시트 또는 편집 범위가 너무 큽니다.','Sheet or edit exceeds limits.'):localizeError(error.message,[file.name]);};
 const original=(row,col)=>rows.get(row)?.[col]??'';
 const value=(row,col)=>draft.get(name)?.get(row)?.get(col)??original(row,col);
 const label=field=>l(field.label,field.labelEn).replace(/ ?\((선택|optional)\)$/u,'');
 const width=col=>widths.get(name)?.get(col)??(col===2?280:210);
 const range=()=>selectionBounds(anchor,end);
 function controls(){
  paste.disabled=!ready;commit.disabled=!ready||!draft.size;
  status.textContent=draft.size?l('변경 사항 있음','Unsaved changes'):l('시트 '+sheets.length+'개',sheets.length+' sheets');
  for(const tab of tabs.children){
   tab.classList.toggle('changed',draft.has(tab.textContent));
   if(!tab.querySelector('i'))node('i',tab);
   tab.setAttribute('aria-pressed',String(tab.textContent===name));
  }
 }
 async function load(index){
  if(applying)return;
  if(ready)selections.set(name,{anchor,end,x:viewport.scrollLeft,y:viewport.scrollTop});
  loading=true;ready=false;popup.hidden=true;canvas.replaceChildren();controls();
  status.textContent=l('읽는 중…','Reading…');
  rows=new Map();preview=[];numbers=[];maxRow=0;maxCol=0;
  let units=0,count=0;
  try{
   await read({
    selectSheets(info){
     sheets=info.sheets;
     name=sheets[index].name;
     if(!tabs.childElementCount)for(const sheet of sheets)
      button(tabs,'',sheet.name,()=>{if(!loading)void load(sheet.index);});
     return [{kind:'raw',sheetIndex:index}];
    },
    selectColumns(){throw Error('Unexpected projection');},
    gridRow({number,values,cells}){
     if(number<=maxRow||number>750000||rows.size>=250000||(count+=cells.length)>1200000)throw RangeError();
     const seen=new Set();
     for(const cell of cells){
      if(seen.has(cell.col)||(units+=cell.value.length)>32000000)throw RangeError();
      seen.add(cell.col);
     }
     if(preview.length<100){preview.push(values);numbers.push(number);}
     rows.set(number,values);maxRow=number;maxCol=Math.max(maxCol,values.length);
    },
   });
   check();
   links=mapping(name,preview);
   const prior=selections.get(name);
   anchor=prior?.anchor??{row:1,col:0};end=prior?.end??anchor;
   ready=true;measure();controls();render();
   viewport.scrollTo(prior?.x??0,prior?.y??0);viewport.focus();
  }catch(error){report(error);}
  finally{loading=false;}
 }
 function choose(point,extend=false){
  if(!extend)anchor=point;
  end=point;
  const b=range();
  for(const cell of canvas.querySelectorAll('[data-row]')){
   const {row,col}=cell.dataset;
   const selected=row>=b.top&&row<=b.bottom&&col>=b.left&&col<=b.right;
   cell.ariaSelected=String(selected);
   cell.style.setProperty('--raw-edges',selected?[+row===b.top,+col===b.right,+row===b.bottom,+col===b.left].map(edge=>edge?'2px':'0').join(' '):'0');
  }
  viewport.setAttribute('aria-label',columnLetter(point.col)+point.row);
 }
 function write(input){
  if(!ready||applying)return;
  try{
   check();
   const last=editRange(draft,name,anchor.row,anchor.col,input,original);
   if(!last)return;
   end=last;measure();controls();render();
  }catch(error){report(error);}
 }
 function edit(cell,initial){
  if(!cell||editor)return;
  const input=node('textarea',cell);editor=input;
  const initialValue=value(anchor.row,anchor.col);
  input.value=initial??initialValue;
  input.ariaLabel=columnLetter(anchor.col)+anchor.row;
  input.onblur=()=>{
   if(editor!==input)return;
   editor=null;input.remove();
   if(input.value!==initialValue)write([[input.value]]);
   else render();
  };
  input.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){e.preventDefault();editor=null;input.remove();viewport.focus();}
   if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();viewport.focus();}
  };
  input.focus();if(initial===undefined)input.select();
 }
 function showLinks(trigger,col,index=0){
  popup.replaceChildren();popup.hidden=false;
  const link=links[index],header=numbers[link?.headerRow??0];
  const source=original(header,col);
  node('strong',popup,'',columnLetter(col)+' · '+source);
  node('small',popup,'',name+' · '+(links.map(item=>item.title).join(' / ')||l('미연결','Not connected')));
  if(links.length>1){
   const roles=node('select',popup);roles.ariaLabel=l('시트 역할','Worksheet role');
   for(const item of links)node('option',roles,'',item.title);
   roles.selectedIndex=index;roles.onchange=()=>showLinks(trigger,col,roles.selectedIndex);
  }
  if(link&&source.trim()){
   const current=link.fields.find(field=>link.columns[field.id]===col)?.id??'';
   let selected=current;
   const choices=node('div',popup,'raw-options');
   const submit=button(popup,'raw-save',l('연결 저장','Save connection'),()=>{
    try{
     if(draft.get(name)?.has(header))throw Error(l('제목 행 변경을 먼저 적용하거나 취소하세요.','Apply or discard staged header changes first.'));
     const columns={...link.columns};delete columns[current];if(selected)columns[selected]=col;
     save(link,columns);links=mapping(name,preview);
     popup.hidden=true;render();viewport.focus();
     status.textContent=l('열 연결 저장됨 · 다시 연결하면 반영','Connection saved · Reconnect to use it');
    }catch(error){report(error);}
   });
   submit.disabled=true;
   for(const field of [{id:'',label:'미연결',labelEn:'Not linked'},...link.fields]){
    const assigned=link.columns[field.id];
    const option=button(choices,'',label(field),()=>{
     selected=field.id;submit.disabled=selected===current;
     for(const item of choices.children)item.ariaPressed=String(item===option);
    });
    option.dataset.field=field.id;option.ariaPressed=String(field.id===current);
    option.disabled=assigned!==undefined&&assigned!==col||field.id==='returnChannel'&&field.id!==current;
    if(assigned!==undefined)node('span',option,'',columnLetter(assigned));
   }
  }else node('p',popup,'',l('시트와 제목 행 연결을 확인하세요.','Check the sheet and header connection.'));
  const r=trigger.getBoundingClientRect();
  popup.style.left=Math.max(8,Math.min(innerWidth-popup.offsetWidth-8,r.right-popup.offsetWidth))+'px';
  popup.style.top=Math.max(8,Math.min(innerHeight-popup.offsetHeight-8,r.bottom+4))+'px';
  popup.querySelector('button:not(:disabled)')?.focus();
 }
 function measure(){
  let limit=maxRow;
  for(const number of draft.get(name)?.keys()??[])limit=Math.max(limit,number);
  lastRow=Math.min(750000,limit+25);
  totalCols=Math.max(4,maxCol);
  for(const cells of draft.get(name)?.values()??[])for(const col of cells.keys())totalCols=Math.max(totalCols,col+1);
 }
 function render(){
  if(!ready||editor)return;
  const start=Math.max(1,Math.floor(viewport.scrollTop/height)),stop=Math.min(lastRow,start+Math.ceil(viewport.clientHeight/height)+2);
  const columns=[];
  let x=gutter;
  for(let col=0;col<totalCols;col++){
   const w=width(col);
   if(x+w>=viewport.scrollLeft&&x<=viewport.scrollLeft+viewport.clientWidth)columns.push({col,x,w});
   x+=w;
  }
  canvas.style.width=x+'px';canvas.style.height=(lastRow+1)*height+'px';
  const fragment=document.createDocumentFragment();
  function box(cls,text,left,top,w){
   const el=node('div',fragment,cls,text);
   Object.assign(el.style,{left:left+'px',top:top+'px',width:w+'px'});
   return el;
  }
  for(let row=start;row<=stop;row++){
   box('raw-number',row,viewport.scrollLeft,row*height,gutter);
   for(const {col,x,w} of columns){
    const cell=box('raw-cell',value(row,col),x,row*height,w);
    cell.dataset.row=row;cell.dataset.col=col;cell.setAttribute('role','gridcell');
    if(row===numbers[links[0]?.headerRow??0])cell.classList.add('raw-heading');
   }
  }
  for(const {col,x,w} of columns){
   const th=box('raw-letter','',x,viewport.scrollTop,w);
   button(th,'raw-select',columnLetter(col),()=>{
    choose({row:1,col});choose({row:Math.max(1,maxRow),col},true);viewport.focus();
   });
   const link=links[0],field=link?.fields.find(f=>link.columns[f.id]===col);
   const text=field?label(field):l('미연결','Not linked');
   const chain=button(th,'raw-chain',columnLetter(col)+' · '+text,()=>showLinks(chain,col),'reference-link');
   node('span',chain,'',text);chain.classList.toggle('linked',!!field);
   const grip=node('span',th,'raw-grip');
   grip.onpointerdown=e=>{
    e.preventDefault();
    const origin=e.clientX;
    if(!widths.has(name))widths.set(name,new Map());
    const resize=event=>{widths.get(name).set(col,Math.max(120,Math.min(640,w+event.clientX-origin)));render();};
    const done=()=>{for(const type of ['pointerup','pointercancel'])document.removeEventListener(type,done);document.removeEventListener('pointermove',resize);};
    document.addEventListener('pointermove',resize);
    for(const type of ['pointerup','pointercancel'])document.addEventListener(type,done);
   };
  }
  box('raw-letter','',viewport.scrollLeft,viewport.scrollTop,gutter).style.zIndex=4;
  canvas.replaceChildren(fragment);choose(end,true);
 }
 const point=cell=>({row:+cell.dataset.row,col:+cell.dataset.col});
 viewport.onpointerdown=e=>{
  const cell=e.target.closest('[data-row]');
  if(!cell||e.target===editor||e.button!==0)return;
  if(editor)editor.blur();
  if(e.pointerType!=='touch'){e.preventDefault();drag=e.pointerId;}
  choose(point(cell),e.shiftKey);viewport.focus();
 };
 viewport.onpointermove=e=>{
  const cell=e.target.closest('[data-row]');
  if(drag===e.pointerId&&e.buttons&&cell)choose(point(cell),true);
 };
 viewport.onpointerup=viewport.onpointercancel=()=>{drag=null;};
 viewport.ondblclick=e=>{const cell=e.target.closest('[data-row]');if(cell)edit(cell);};
 viewport.onpaste=e=>{if(!editor){e.preventDefault();write(e.clipboardData.getData('text/plain'));}};
 viewport.oncopy=e=>{
  if(editor||!ready)return;
  e.preventDefault();
  const b=range(),lines=[];
  if((b.bottom-b.top+1)*(b.right-b.left+1)>100000)return report(new RangeError());
  for(let row=b.top;row<=b.bottom;row++){
   const line=[];
   for(let col=b.left;col<=b.right;col++)line.push(safeClipboardCell(value(row,col)));
   lines.push(line.join('\t'));
  }
  e.clipboardData.setData('text/plain',lines.join('\n'));
 };
 viewport.onkeydown=e=>{
  if(editor||!ready||e.target!==viewport||e.metaKey||e.ctrlKey||e.altKey)return;
  const move={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowDown:[1,0],ArrowUp:[-1,0]}[e.key];
  if(move){
   e.preventDefault();
   const row=Math.min(parseInt(canvas.style.height)/height-1,Math.max(1,end.row+move[0]));
   const col=Math.max(0,Math.min(totalCols-1,end.col+move[1]));
   choose({row,col},e.shiftKey);
   let x=gutter;for(let c=0;c<col;c++)x+=width(c);
   viewport.scrollLeft=Math.max(x+width(col)-viewport.clientWidth,Math.min(viewport.scrollLeft,x-gutter));
   viewport.scrollTop=Math.max((row+1)*height-viewport.clientHeight,Math.min(viewport.scrollTop,(row-1)*height));
  }else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();write([['']]);}
  else if(e.key==='Enter'||e.key==='F2'||e.key.length===1){
   e.preventDefault();edit(canvas.querySelector('[data-row="'+anchor.row+'"][data-col="'+anchor.col+'"]'),e.key.length===1?e.key:undefined);
  }
 };
 dialog.onpointerdown=e=>{if(!popup.contains(e.target))popup.hidden=true;};
 dialog.oncancel=e=>{if(!popup.hidden||applying){e.preventDefault();popup.hidden=true;viewport.focus();}};
 viewport.onscroll=()=>{popup.hidden=true;render();};
 const protectDraft=event=>{
  if(draft.size||editor){event.preventDefault();event.returnValue='';}
 };
 window.addEventListener('beforeunload',protectDraft);
 const observer=new ResizeObserver(render);observer.observe(viewport);
 const closed=new Promise(resolve=>{dialog.onclose=resolve;});
 dialog.showModal();
 let loading=true;
 await load(0);
 await closed;
 window.removeEventListener('beforeunload',protectDraft);
 observer.disconnect();dialog.remove();
}
