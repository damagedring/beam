import {sourceRow,mappedRecoveryLabels} from '../../domain/source-projection.js';

// Each projected row remains a scan or an actual action, never a planned
// source row or aggregate. Raw cells are populated only on a unique join.
const key=(scope,kind,code)=>JSON.stringify([scope,kind,typeof code==='string'?code:'']);
const signature=values=>JSON.stringify(values);
const canonical=v=>v==null?'':String(v);
const EMPTY=Object.freeze([]);
export function inspectionTableProjection(history,records,recordScope,eventScope,{l=(ko,en)=>en}={}){
 const sources=new Map(),indices=new Map(),sourceMappings=new Map();
 let hasRecords=false,missing=false,omitted=false;
 for(const record of records){
  hasRecords=true;
  const raw=sourceRow(record);
  if(raw){
   const header=signature(raw.source.headers);
   sources.set(header,raw.source.headers);sourceMappings.set(raw.source,raw.source.roles??{});
   omitted||=raw.source.omitted;
  }else missing=true;
  for(const kind of ['barcode','sku']){
   if(!record[kind])continue;
   const k=key(recordScope(record),kind,record[kind]);
   let bucket=indices.get(k);if(!bucket)indices.set(k,bucket=[]);
   bucket.push(record);
  }
 }
 const schema=sources.size===1?[...sources.keys()][0]:null;
 let headers=sources.size===1?[...sources.values()][0].slice():[];
 const state=sources.size>1?'mixed':!headers.length?'missing':missing?'partial':'ready';
 const priorityRoles=['sku','barcode','name','brand','qty','receipt','id','external','loc','returnTracking','trackingNo','seller','store','company','storeCode','returnReasonCode','expectedInventoryStatus','returnReceiptStatus','grade','verificationUnit','unitsPerCase','caseBarcode'];
 const mappings=[...sourceMappings.values()];
 let defaultColumns=headers.map((_,i)=>i).filter(index=>priorityRoles.some(role=>mappings.length&&mappings.every(mapping=>mapping[role]===index)));

 const matchCache=new Map();
 function matchingRecords(event){
  if(event.action)return EMPTY;
  const scope=eventScope(event),barcode=event.barcode,sku=event.sku;
  let matches=barcode?indices.get(key(scope,'barcode',barcode))??EMPTY:EMPTY;
  if(matches.length&&sku)matches=matches.filter(record=>!record.sku||record.sku===sku);
  if(!matches.length&&sku)matches=(indices.get(key(scope,'sku',sku))??EMPTY).filter(record=>!barcode||!record.barcode||record.barcode===barcode);
  return matches;
 }
 function match(event){
  if(!schema||event.action)return {cells:EMPTY,join:'unavailable'};
  const scope=eventScope(event), barcode=event.barcode,sku=event.sku;
  const cacheKey=JSON.stringify([scope,barcode,sku]);
  if(matchCache.has(cacheKey))return matchCache.get(cacheKey);
  const matches=matchingRecords(event);
  let result={cells:EMPTY,join:matches.length?'unavailable':'unmatched'};
  if(matches.length){
   const values=matches.map(sourceRow);
   if(values.every(raw=>raw&&signature(raw.source.headers)===schema)){
    const first=values[0].cells;
    // Identical duplicate rows can reproduce the exact same literal cells,
    // but distinct duplicate rows cannot justify allocating the scan.
    if(values.length===1||values.every(raw=>signature(raw.cells)===signature(first)))result={cells:first,join:'matched',sourceRows:values.map(raw=>raw.number)};
    else result={cells:EMPTY,join:'ambiguous'};
   }
  }
  matchCache.set(cacheKey,result);return result;
 }
 const project=items=>items.map((item,i)=>{
  const joined=match(item);
  return {...item,...joined,rowId:JSON.stringify([item.id??'',item.sequence??'',i,item.status??'',item.action??''])};
 });
 const chron=items=>items.map((item,index)=>({item,index,at:typeof item.at==='number'?item.at:Date.parse(item.at)})).sort((a,b)=>(Number.isFinite(a.at)?a.at:Infinity)-(Number.isFinite(b.at)?b.at:Infinity)||a.index-b.index).map(x=>x.item);
 const accepted=chron(history.accepted),exceptions=chron([...history.exceptions,...history.audit]);
 if(!headers.length){
  const saved=mappedRecoveryLabels(records)??{},workflow=history.workflow??history.coverage;
  const fields=[['sku',saved.sku||l('상품 코드','SKU')],['barcode',saved.barcode||l('상품 바코드','Product barcode')],['name',saved.name||l('상품명','Product name')],['brand',saved.brand||l('브랜드','Brand')],
   ['quantity',l('기록 수량','Recorded quantity')],['expectedQuantity',saved.qty?`${saved.qty} · ${l('예정','Expected')}`:l('예정 수량','Expected quantity')],
   ['scope',workflow==='inventory'?l('로케이션','Location'):workflow==='physical'?l('반송장번호','Return waybill'):workflow==='outbound'?l('출고 주문','Outbound order'):l('ASN','ASN')],['carton',l('박스','Carton')],['tracking',l('반송장번호','Return tracking')],['sourceGrade',l('기준 등급','Source Grade')],['grade',l('등급','Grade')],['input',l('입력값','Scanned input')],['status',l('기록 상태','Recorded status')],['action',l('기록 동작','Recorded action')],['at',l('기록 시각','Recorded time')]];
  const present=value=>typeof value==='string'&&value.length>0||Number.isSafeInteger(value)&&value>=0;
  const shared=(rows,field)=>{const values=new Set(rows.map(row=>row[field]??null));return values.size===1?[...values][0]:null;};
  const recoveredDetails=new Map();
  function details(event){
   if(event.action)return {};
   const id=JSON.stringify([eventScope(event),event.sku,event.barcode]);
   if(!recoveredDetails.has(id)){const matches=matchingRecords(event);recoveredDetails.set(id,{name:shared(matches,'name'),brand:shared(matches,'brand'),tracking:shared(matches,'returnTracking')});}
   return recoveredDetails.get(id);
  }
  const captured=items=>items.map((event,i)=>{
   const identity=event.recordedIdentity??{},retained=details({...event,...identity}),values={...event,...identity,name:event.name||retained.name,brand:event.brand||retained.brand,tracking:retained.tracking};
   if(values.status)values.status=({accepted:l('정상','Accepted'),excess:l('초과','Excess'),unknown:l('미확인','Unknown'),held:l('보류','Held'),conflict:l('정보 충돌','Conflict'),unverified:l('미검증','Unverified'),canceled:l('취소','Canceled'),retained:l('잔존','Retained'),removed:l('제거','Removed')})[values.status]??values.status;
   if(typeof values.at==='number'&&Number.isFinite(values.at)&&Math.abs(values.at)<=8.64e15)values.at=new Date(values.at).toISOString();
   return {...event,values,rowId:JSON.stringify([event.id??'',event.sequence??'',i,event.status??'',event.action??''])};
  });
  const a=captured(accepted),b=captured(exceptions),all=[...a,...b];
  const available=fields.filter(([field])=>all.some(row=>present(row.values[field])));
  headers=available.map(([,label])=>label);
  defaultColumns=available.flatMap(([field],i)=>['sku','barcode','name','brand','quantity','expectedQuantity','scope','carton','tracking','sourceGrade','grade','status'].includes(field)?[i]:[]);
  if(!defaultColumns.length)defaultColumns=headers.map((_,i)=>i);
  const fill=items=>items.map(({values,...event})=>({...event,cells:available.map(([field])=>present(values[field])?canonical(values[field]):null),join:'recorded'}));
  return {exportData:history,recordedGrade:available.findIndex(([key])=>key==='grade'),headers,defaultColumns,state,recorded:true,omitted:false,hasRecords,coverage:history.coverage,accepted:fill(a),exceptions:fill(b)};
 }
 return {exportData:history,headers,defaultColumns,state,recorded:false,omitted,hasRecords,coverage:history.coverage,accepted:project(accepted),exceptions:project(exceptions)};
}
const numeric=value=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)&&Number.isFinite(Number(value))&&!/^[+-]?0\d/.test(value);
const date=value=>/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(Date.UTC(+value.slice(0,4),+value.slice(5,7)-1,+value.slice(8,10))).toISOString().slice(0,10)===value.slice(0,10);
const type=(values)=>{const nonempty=values.filter(Boolean);return nonempty.length&&nonempty.every(numeric)?'number':nonempty.length&&nonempty.every(date)?'date':'text';};
export const cellAvailable=(row,col)=>row.entryStart!==undefined&&col>=row.entryStart||(row.join==='matched'||row.join==='recorded')&&row.cells[col]!==null;
export const columnValue=(row,col)=>canonical(row.cells[col]);
export function columnType(rows,col){return type(rows.flatMap(row=>cellAvailable(row,col)?[columnValue(row,col)]:[]));}
function compareValue(a,b,kind){
 if(a===b)return 0;if(!a)return -1;if(!b)return 1;
 if(kind==='number'&&numeric(a)&&numeric(b))return Number(a)-Number(b);
 if(kind==='date'&&date(a)&&date(b))return Date.parse(a)-Date.parse(b);
 return a.localeCompare(b,undefined,{numeric:false,sensitivity:'base'});
}
export function applyTableFilters(rows,filters,sort){
 let visible=rows.filter(row=>[...filters].every(([col,f])=>{
  // Ambiguous/unavailable is distinct from a genuine blank source cell.
  if(!cellAvailable(row,col))return !f.values&&(!f.op||f.op==='unavailable');
  const v=columnValue(row,col);
  if(f.values&&!f.values.has(v))return false;
  switch(f.op){
   case 'blank':return v==='';
   case 'nonblank':return v!=='';
   case 'unavailable':return false;
   case 'contains':return v.toLocaleLowerCase().includes(f.term.toLocaleLowerCase());
   case 'notcontains':return !v.toLocaleLowerCase().includes(f.term.toLocaleLowerCase());
   case 'equals':return f.type!=='text'&&v!==''?compareValue(v,f.term,f.type)===0:v===f.term;
   case 'before':case 'lt':return v!==''&&compareValue(v,f.term,f.type)<0;
   case 'after':case 'gt':return v!==''&&compareValue(v,f.term,f.type)>0;
   case 'lte':return v!==''&&compareValue(v,f.term,f.type)<=0;
   case 'gte':return v!==''&&compareValue(v,f.term,f.type)>=0;
   default:return true;
  }
 }));
 if(sort)visible=visible.map((row,index)=>({row,index})).sort((a,b)=>{
  if(!cellAvailable(a.row,sort.col)||!cellAvailable(b.row,sort.col))return Number(!cellAvailable(a.row,sort.col))-Number(!cellAvailable(b.row,sort.col))||a.index-b.index;
  return compareValue(columnValue(a.row,sort.col),columnValue(b.row,sort.col),sort.type)*(sort.dir==='desc'?-1:1)||a.index-b.index;
 }).map(x=>x.row);
 return visible;
}
export function tableDistinct(rows,column){
 return [...new Set(rows.filter(row=>cellAvailable(row,column)).map(row=>columnValue(row,column)))].sort((a,b)=>compareValue(a,b,'text'));
}
export function selectionBounds(a,b=a){
 return {top:Math.min(a.row,b.row),bottom:Math.max(a.row,b.row),left:Math.min(a.col,b.col),right:Math.max(a.col,b.col)};
}
// Spreadsheet paste treats formula-like strings as literal, not executable.
// Quote tabs/newlines and embedded quotes without changing visible cells.
export function safeClipboardCell(value){
 let text=canonical(value);
 if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(text)||/^0\d+$/u.test(text))text="'"+text;
 return /[\t\r\n"]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}
export function tableSelectionTSV(rows,selection,columns=null,headers=[]){
 const b=selectionBounds(selection.anchor,selection.end),indices=Array.from({length:b.right-b.left+1},(_,i)=>columns?.[b.left+i]??b.left+i);
 const lines=b.top<0?[indices.map(col=>safeClipboardCell(headers[col])).join('\t')]:[];
 for(const row of rows.slice(Math.max(0,b.top),b.bottom+1))lines.push(indices.map(col=>safeClipboardCell(cellAvailable(row,col)?columnValue(row,col):'')).join('\t'));
 return lines.join('\n');
}
export function controlDown(rows,start){
 if(start.row>=rows.length-1)return start.row;
 const occupied=i=>rows[i]&&cellAvailable(rows[i],start.col)&&columnValue(rows[i],start.col)!=='';
 let at=start.row+1;
 if(occupied(start.row)&&occupied(at)){while(at+1<rows.length&&occupied(at+1))at++;return at;}
 while(at<rows.length-1&&!occupied(at))at++;
 return at;
}

export function moveTableColumn(columns,source,insertion){
 const start=columns.indexOf(source);if(start<0)return columns;
 const next=columns.slice();next.splice(start,1);next.splice(Math.max(0,Math.min(next.length,insertion-(start<insertion?1:0))),0,source);
 return next;
}
export function remapTableSelection(selection,before,after){
 if(!selection)return null;
 const bounds=selectionBounds(selection.anchor,selection.end),positions=before.slice(bounds.left,bounds.right+1).map(col=>after.indexOf(col)).sort((a,b)=>a-b);
 if(positions.some((position,i)=>position<0||i&&position!==positions[i-1]+1))return null;
 const left=positions[0],right=positions.at(-1),reversed=selection.anchor.col>selection.end.col;
 return {anchor:{...selection.anchor,col:reversed?right:left},end:{...selection.end,col:reversed?left:right}};
}

export function tableRowOffsets(rows,sizes,defaultHeight=34){
 const offsets=new Float64Array(rows.length+1);
 for(let i=0;i<rows.length;i++)offsets[i+1]=offsets[i]+(sizes.get(rows[i].rowId)??defaultHeight);
 return offsets;
}
export function tableRowAtOffset(offsets,position){
 if(offsets.length<2)return 0;
 let lo=0,hi=offsets.length-1;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(offsets[mid]<=position)lo=mid;else hi=mid;}
 return lo;
}

export function projectEntryFields(model,fields,editable,receipt){
 // Replace only the fallback physical column. Never remove a workbook column.
 const grade=model.recordedGrade;
 if(grade>=0&&fields.some(field=>field.id==='grade')){
  model.headers.splice(grade,1);
  model.defaultColumns=model.defaultColumns.filter(i=>i!==grade).map(i=>i>grade?i-1:i);
  for(const rows of [model.accepted,model.exceptions])for(const row of rows)row.cells.splice(grade,1);
 }
 const start=model.headers.length;
 model.entryStart=start;
 model.fields=fields;
 model.missingRequired=0;
 for(const field of fields){
  model.defaultColumns.push(model.headers.length);
  model.headers.push(field.name);
 }
 for(const rows of [model.accepted,model.exceptions])for(const row of rows){
  row.entryStart=start;
  row.editable=!row.action&&editable.has(row.id)&&(receipt===undefined||row.scope===receipt);
  const cells=Array(start).fill(null);
  row.cells.forEach((value,i)=>cells[i]=value);
  for(const field of fields){
   const value=field.id==='grade'?row.grade??'':row.entries?.[field.id]?.value??'';
   if(row.editable&&field.required&&!value.trim())model.missingRequired++;
   cells.push(value);
  }
  row.cells=cells;
 }
 return model;
}
