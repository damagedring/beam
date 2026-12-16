import {MappingCore} from './mapping/profiles.js';
import {createWorkbookSource} from './workbook-source.js';
import {legacyBuiltinNumberFormats,readCell} from './legacy-checked-workbook.js';
import {legacyReturnWorkbookRowLimit} from '../domain/legacy-return-limits.js';
import {workbookNodes as nodes,relationshipNamespaces,packageRelationshipNamespace} from './workbook-xml.js';

const names=[
 new Set(['매장','매장명','점포','점포명','store','storename']),
 new Set(['sku','상품코드','품목코드','productcode','itemcode']),
 new Set(['확인수량','검수수량','checkedqty','checkedquantity']),
 new Set(['바코드','상품바코드','barcode','ean','upc']),
 new Set(['상품명','제품명','품목명','productname','itemname']),
 new Set(['반품등급','상품등급','재등록등급','등급','grade']),
 new Set(['재등록오더번호','오더번호','orderid','ordernumber']),
];
const workbookLimitError=()=>Object.assign(Error('Too many legacy return rows.'),{name:'LegacyReturnWorkbookRowLimit'});
const rowProblem=(issue,row,role,details)=>Object.assign(Error('The comparison rows could not be verified.'),{name:'LegacyReturnRow',issue,row,role,...details});
const hasValue=cell=>!!(cell&&(cell.formula||cell.v?.value?.trim()||cell.ts?.some(t=>t.value.trim())));
function rowCell(cell,strings,formats,isQty,row,role,sheet){
 try{return readCell(cell,strings,formats,isQty,{numericBarcode:role==='barcode'});}
 catch(error){throw rowProblem(error?.legacyCellIssue??'invalid',row,role,{sheet,cell:cell?.r});}
}
const normalize=v=>v.normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'');
const profileKeys=['seller','sku','qty','barcode','name','grade','order'];
const headerText=(cell,strings,formats)=>cell&&!cell.formula&&['s','inlineStr','str'].includes(cell.type)
 ?readCell(cell,strings,formats,false):'';
function matchingColumns(labels,aliases,profile,label,preferChecked=false){
 const mapped=profile?.[label], comparable=MappingCore.comparableHeader;
 const byMapping=mapped?[...labels].filter(([,values])=>values.some(value=>comparable(value)===comparable(mapped))).map(([col])=>col):[];
 if(profile?.manual&&label)return byMapping;
 const byAlias=[...labels].filter(([,values])=>values.some(value=>aliases.has(normalize(value)))).map(([col])=>col);
 return preferChecked&&byAlias.length?byAlias:byMapping.length?byMapping:byAlias;
}
const coordinate=/^([A-Z]{1,3})([1-9]\d{0,6})$/;
const colNum=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
const pos=(v)=>{
 const m=coordinate.exec(v??'');
 if(!m||colNum(m[1])>16384||+m[2]>1048576)throw Error('셀 주소를 확인할 수 없어요.');
 return [colNum(m[1]),+m[2]];
};
const safe=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&s.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(s);
const summaryLabel=s=>/^(?:월별|매장별|전체|월간|검수|(?:\d{4}년)?\d{1,2}월)?(?:총합계|합계|요약|집계|소계|summary|totals?|subtotal)$/i.test(normalize(s));
const period=s=>{
 const m=s.match(/(?:^|[^\d])(?:(\d{4})[.\-년\s]+)?(1[0-2]|0?[1-9])월(?:[^\d]|$)/);
 return m ? [m[1]??'',+m[2]] : null;
};
function worksheetPart(sheet,rels,reader){
 const id=[...relationshipNamespaces].map(ns=>sheet.getAttributeNS(ns,'id')).find(Boolean);
 const matches=nodes(rels,'Relationship',new Set([packageRelationshipNamespace])).filter(r=>
  r.getAttribute('Id')===id&&r.getAttribute('TargetMode')!=='External'&&r.getAttribute('Type')?.endsWith('/worksheet'));
 if(matches.length!==1)throw Error('시트 연결을 확인할 수 없어요.');
 const path=matches[0].getAttribute('Target')?.replace(/^\//,'')??'';
 const part=path.startsWith('xl/')?path:'xl/'+path.replace(/^\.\//,'');
 if(!/^xl\/worksheets\/[\w.-]+\.xml$/.test(part)||!reader.has(part))throw Error('시트 경로를 확인할 수 없어요.');
 return part;
}
function styleFormats(doc){
 const codes=new Map(legacyBuiltinNumberFormats);
 for(const f of nodes(doc,'numFmt'))codes.set(Number(f.getAttribute('numFmtId')),f.getAttribute('formatCode'));
 const xf=nodes(nodes(doc,'cellXfs')[0],'xf').map(f=>codes.get(Number(f.getAttribute('numFmtId'))));
 return xf.length?xf:['General'];
}
async function readDetail(reader,part,sheet,strings,formats,profile,headerRow){
 const doc=await reader.xml(part), data=new Map(), seenRows=new Set(), merges=[];
 for(const merge of nodes(doc,'mergeCell')){
  const addresses=(merge.getAttribute('ref')??'').split(':');
  if(addresses.length!==2||merges.length>=1024)throw Error('병합 범위를 확인할 수 없어요.');
  const [[c1,r1],[c2,r2]]=addresses.map(pos);
  if(c2<c1||r2<r1||(r1===r2&&c1===c2)||merges.some(m=>m.c1<=c2&&m.c2>=c1&&m.r1<=r2&&m.r2>=r1))
   throw Error('겹치는 병합 범위가 있어요.');
  merges.push({c1,r1,c2,r2});
 }
 await reader.visit(part,'row',cells=>{
  const n=cells.rowNumber;
  if(!Number.isSafeInteger(n)||n<1||n>1048576||seenRows.has(n))throw Error('행 번호를 확인할 수 없어요.');
  seenRows.add(n);
  const columns=new Map();
  for(const c of cells){
   const [col,row]=pos(c.r);
   if(n!==row||columns.has(col))throw Error('중복되거나 잘못된 셀 주소가 있어요.');
   columns.set(col,c);
  }
  if(cells.some(hasValue)||merges.some(m=>m.r1<=n&&m.r2>=n)){
   if(data.size>=legacyReturnWorkbookRowLimit+30)throw workbookLimitError();
   data.set(n,columns);
  }
 },sheet);
 const direct=(c,r)=>data.get(r)?.get(c);
 const get=(c,r)=>{
  const own=direct(c,r);
  if(own&&(own.formula||own.v?.value||own.ts?.some(t=>t.value)))return own;
  const m=merges.find(x=>x.c1<=c&&x.c2>=c&&x.r1<=r&&x.r2>=r);
  return m&&direct(m.c1,m.r1);
 };
 const candidates=[];
 const earlyRows=headerRow==null?[...data].sort(([a],[b])=>a-b).slice(0,24):[[headerRow,data.get(headerRow)??new Map()]];
 for(const [n,cols] of earlyRows){
  const options=new Set([...cols.keys(),...(headerRow==null?(data.get(n-1)?.keys()??[]):[])]);
  for(const m of merges)if(m.r1<=n&&m.r2>=n&&m.c2-m.c1<20)for(let c=m.c1;c<=m.c2;c++)options.add(c);
  const labels=new Map([...options].map(col=>[col,(headerRow==null?[direct(col,n),get(col,n),direct(col,n-1)]:[direct(col,n)])
   .map(cell=>headerText(cell,strings,formats)).filter(Boolean)]));
  const found=names.map((set,i)=>matchingColumns(labels,set,profile,profileKeys[i],i===2));
  // Without an order heading, an Excel grade is still opt-in as a comparison attribute.
  if(!profile?.manual){
   if(!found[5].length)found[6]=[];
   if(!profile?.grade&&!found[6].length)found[5]=[];
  }
  const own=new Map([...cols].map(([col,cell])=>[col,[headerText(cell,strings,formats)].filter(Boolean)]));
  const directHeader=names.some((set,i)=>matchingColumns(own,set,profile,profileKeys[i],i===2).length);
  if(directHeader&&found.slice(0,3).every(x=>x.length>0)){
   const hit=found.flat();
   if(found.some(x=>x.length>1)||new Set(hit).size!==hit.length)throw Error('매장·SKU·수량 열이 겹쳐요.');
   candidates.push({n,cols:found.map(x=>x[0]??null)});
  }
 }
 if(!candidates.length)throw Error(sheet+' 시트에서 매장·SKU·확인수량을 찾지 못했어요.');
 const header=candidates[0];
 if(candidates.some(({n,cols})=>n>header.n+1||cols.join()!==header.cols.join()))
  throw Error(sheet+' 시트에 여러 표가 있어 대조 범위를 확인할 수 없어요.');
 const [storeCol,skuCol,qtyCol,barcodeCol,nameCol,gradeCol,orderCol]=header.cols;
 if(orderCol&&!gradeCol)throw rowProblem('order-grade',header.n,'grade',{sheet});
 const start=Math.max(...candidates.map(x=>x.n),...merges.filter(m=>m.r1<=header.n&&m.r2>=header.n&&
  header.cols.some(c=>m.c1<=c&&c<=m.c2)).map(m=>m.r2));
 const output=[];
 for(const [n,row] of [...data].sort(([a],[b])=>a-b)){
  if(n<=start){
   // A chosen header can bypass a title or annotation, not silently hide
   // a prior detail row with a store, SKU and quantity (or invalid quantity).
   if(headerRow!=null&&n<headerRow&&hasValue(row.get(storeCol))&&hasValue(row.get(skuCol))&&hasValue(row.get(qtyCol)))
    throw rowProblem('earlier',n);
   continue;
  }
  const sku=rowCell(row.get(skuCol),strings,formats,false,n,'sku',sheet);
  const rawStore=rowCell(row.get(storeCol),strings,formats,false,n,'store',sheet);
  if(summaryLabel(sku)||summaryLabel(rawStore))continue;
  const barcode=barcodeCol?rowCell(row.get(barcodeCol),strings,formats,false,n,'barcode',sheet):'';
  const name=nameCol?rowCell(row.get(nameCol),strings,formats,false,n,'name',sheet):'';
  const value=rowCell(row.get(qtyCol),strings,formats,true,n,'qty',sheet);
  const qtyMerge=merges.find(m=>m.c1<=qtyCol&&qtyCol<=m.c2&&m.r1<=n&&n<=m.r2);
  if(qtyMerge)throw rowProblem('merged',n,'qty');
  if(!sku&&!rawStore&&!barcode&&value==='')continue;
  const grade=gradeCol?rowCell(row.get(gradeCol),strings,formats,false,n,'grade',sheet):'';
  if(grade&&!safe(grade,120))throw rowProblem('invalid',n,'grade');
  const orderId=orderCol?rowCell(row.get(orderCol),strings,formats,false,n,'order',sheet):'';
  if(orderCol&&!safe(orderId,120))throw rowProblem(orderId?'invalid':'missing',n,'order',{sheet,cell:row.get(orderCol)?.r});
  if(orderCol&&!grade)throw rowProblem('missing',n,'grade',{sheet,cell:row.get(gradeCol)?.r});
  const store=rawStore||rowCell(get(storeCol,n),strings,formats,false,n,'store',sheet);
  if(!safe(sku,160))throw rowProblem(sku?'invalid':'missing',n,'sku');
  if(!safe(store,512))throw rowProblem(store?'invalid':'missing',n,'store');
  if(barcode&&!safe(barcode,160))throw rowProblem('invalid',n,'barcode');
  if(name&&!safe(name,512))throw rowProblem('invalid',n,'name');
  if(output.length>=legacyReturnWorkbookRowLimit)throw workbookLimitError();
  output.push({store,sku,barcode,name,...(gradeCol?{grade:grade||null}:{}),checked:value===''?null:value,n,orderId,identityCells:[get(storeCol,n)?.r,row.get(skuCol)?.r],source:sheet+'!'+(row.get(qtyCol)?.r??'행'+n)});
 }
 if(!output.length)throw Error(sheet+' 시트에 대조할 품목이 없어요.');
 return output;
}

const linkedFields={
 store:names[0],sku:names[1],barcode:names[3],name:names[4],
 order:new Set(['오더','오더id','오더번호','재등록오더','재등록오더번호','외부식별자','order','orderid','ordernumber']),
 grade:new Set(['등급','상품등급','제품등급','등급코드','내부등급','grade','productgrade']),
 qty:new Set([...names[2],'예정수량','반품예정수량','수량','plannedqty','plannedquantity','quantity']),
};
const linkedError=()=>Object.assign(Error('오더 요약 링크와 매장별 상세를 일치시킬 수 없어요. 연결된 시트의 오더·매장·등급을 확인해 주세요.'),{name:'LinkedOrderMismatch'});
const linkedProfileKeys={store:'seller',sku:'sku',qty:'qty',barcode:'barcode',name:'name'};
const headerFields=(row,value,required,profile)=>{
 const labels=new Map([...row??[]].filter(([,cell])=>!cell.formula&&['s','inlineStr','str'].includes(cell.type))
  .map(([col,cell])=>[col,[value(cell)]]));
 const found=new Map();
 for(const [key,aliases] of Object.entries(linkedFields)){
  const hits=key==='qty'?matchingColumns(labels,names[2],null,key):[];
  const columns=hits.length?hits:matchingColumns(labels,aliases,profile,linkedProfileKeys[key]);
  if(columns.length>1)return null;
  if(columns.length===1)found.set(key,columns[0]);
 }
 return required.every(n=>found.has(n))&&new Set(found.values()).size===found.size?found:null;
};
async function linkedRows(reader,part,sheet){
 const rows=new Map();
 await reader.visit(part,'row',cells=>{
  const n=cells.rowNumber;
  if(rows.size>=legacyReturnWorkbookRowLimit+32)throw workbookLimitError();
  if(!Number.isSafeInteger(n)||n<1||rows.has(n))throw linkedError();
  const row=new Map();
  for(const cell of cells){
   const [col,r]=pos(cell.r);
   if(r!==n||row.has(col))throw linkedError();
   row.set(col,cell);
  }
  rows.set(n,row);
 },sheet);
 return rows;
}
function localLink(link){
 const location=link.getAttribute('location')??'';
 if([...relationshipNamespaces].some(ns=>link.getAttributeNS(ns,'id')))throw linkedError();
 // Accept only unambiguous same-workbook absolute or relative cells, not names, ranges or URI targets.
 const m=location.match(/^('(?:[^']|'')+'|[^'![\]#]+)!\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/);
 if(!m)throw linkedError();
 const sheet=m[1].startsWith("'")?m[1].slice(1,-1).replace(/''/g,"'"):m[1];
 if(!safe(sheet,60)||/[\[\]#]/.test(sheet))throw linkedError();
 const [column,row]=pos(m[2]+m[3]);
 return {sheet,column,row};
}
async function readLinkedOrders(reader,sheets,strings,formats,file,profile){
 const value=(cell,qty=false)=>readCell(cell,strings,formats,qty);
 const linked=sheets.filter(entry=>entry.links.length);
 if(!linked.length)return null;
 if(profile?.manual)throw linkedError();
 const valueHeaders=(rows)=>[...rows].filter(([r])=>r<=35).map(([r,cells])=>[r,headerFields(cells,value,required,profile)]).filter(([,h])=>h&&!h.has('sku'));
 const required=['order','store','grade'], candidates=[];
 for(const entry of linked){
  const rows=await linkedRows(reader,entry.part,entry.sheet), headers=valueHeaders(rows);
  if(headers.length>1)throw linkedError();
  if(headers.length)candidates.push({entry,rows,header:headers[0]});
 }
 if(candidates.length!==1)throw linkedError();
 const {entry:summary,rows,header:[headerRow,fields]}=candidates[0];
 const details=new Map(sheets.map(e=>[e.sheet,e])), cache=new Map();
 const sources=new Map(), ids=new Set(), anchors=new Set(), used=new Set(), result=[];
 for(const node of summary.links){
  const [,row]=pos(node.getAttribute('ref'));
  if(row<=headerRow||sources.has(row))throw linkedError();
  sources.set(row,localLink(node));
 }
 let outputRows=0;
 for(const [n,row] of [...rows].sort(([a],[b])=>a-b)){
  if(n<=headerRow)continue;
  const [orderId,store,grade]=required.map(key=>value(row.get(fields.get(key))));
  if(!orderId&&(summaryLabel(store)||summaryLabel(grade)))continue;
  if(!orderId&&!store&&!grade)continue;
  if(![orderId,store,grade].every((s,i)=>safe(s,[120,512,120][i]))||ids.has(orderId)||!sources.has(n))throw linkedError();
  ids.add(orderId);
  const target=sources.get(n), detail=details.get(target.sheet), anchor=JSON.stringify([target.sheet,target.row]);
  if(!detail||detail===summary||anchors.has(anchor))throw linkedError();
  anchors.add(anchor);
  if(!cache.has(detail.sheet))cache.set(detail.sheet,await linkedRows(reader,detail.part,detail.sheet));
  const detailRows=cache.get(detail.sheet);
  const keyFields=[...required,'sku','qty'];
  // The link must land on the first data row of the order or its own column header.
  const atHeader=headerFields(detailRows.get(target.row),value,keyFields,profile);
  const priorHeaders=[...detailRows].filter(([r])=>r<target.row).sort(([a],[b])=>b-a)
   .map(([r,cells])=>[r,headerFields(cells,value,keyFields,profile)]).filter(([,h])=>h);
  const schema=atHeader??priorHeaders[0]?.[1], first=target.row+(atHeader?1:0);
  if(!schema||!detailRows.has(first))throw linkedError();
  const all=[], skus=new Set(), codes=new Map();
  let knownTotal=0;
  for(let r=first;detailRows.has(r);r++){
   const cells=detailRows.get(r);
   const identity=required.map(key=>value(cells.get(schema.get(key))));
   if(identity[0]!==orderId){
    if(r===first)throw linkedError();
    break;
   }
   if(identity[1]!==store||identity[2]!==grade||used.has(JSON.stringify([target.sheet,r])))throw linkedError();
   if(++outputRows>legacyReturnWorkbookRowLimit)throw workbookLimitError();
   used.add(JSON.stringify([target.sheet,r]));
   const sku=value(cells.get(schema.get('sku'))),qtyCell=cells.get(schema.get('qty')), checked=rowCell(qtyCell,strings,formats,true,r,'qty');
   const barcode=schema.has('barcode')?value(cells.get(schema.get('barcode'))):'';
   if(!safe(sku,160)||skus.has(sku)||barcode&&(!safe(barcode,160)||codes.has(barcode)&&codes.get(barcode)!==sku))throw linkedError();
   if(all.length>=1000||(checked!==''&&!Number.isSafeInteger(knownTotal+=checked)))throw linkedError();
   skus.add(sku);if(barcode)codes.set(barcode,sku);
   const name=schema.has('name')?value(cells.get(schema.get('name'))):'';
   if(name&&!safe(name,512))throw linkedError();
   all.push({sku,...(name?{name}:{}),checked:checked===''?null:checked,source:target.sheet+'!'+(qtyCell?.r??'행'+r)});
  }
  // Do not silently omit rows from a link pointing into the middle, a gap, or repeated sections.
  if([...detailRows].some(([r,cells])=>value(cells.get(schema.get('order')))===orderId&&!used.has(JSON.stringify([target.sheet,r]))))throw linkedError();
  if(!all.some(row=>row.checked!==null)||[...codes].some(([code,sku])=>code!==sku&&skus.has(code)))throw linkedError();
  result.push({store,orderId,grade,reference:{file,rows:all},...(codes.size?{codes:[...codes]}:{})});
 }
 if(!result.length||result.length!==sources.size)throw linkedError();
 return result;
}

// Offer heading names only, never a data-range selector. Every detail sheet is still validated on apply.
export async function legacyReturnHeaderChoices(file,MetadataParser=globalThis.DOMParser){
 const source=createWorkbookSource(file);
 try{
  const reader=await source.openRead({language:'ko',MetadataParser});
  const wb=await reader.xml('xl/workbook.xml'),rels=await reader.xml('xl/_rels/workbook.xml.rels');
  const sheet=nodes(wb,'sheet').find(e=>!['hidden','veryHidden'].includes(e.getAttribute('state'))&&!summaryLabel(e.getAttribute('name')??''));
  if(!sheet||!rels)throw Error('No detail sheet.');
  const part=worksheetPart(sheet,rels,reader);
  if(nodes(await reader.xml(part),'hyperlink').length)throw linkedError();
  const strings=await reader.strings(),formats=styleFormats(await reader.xml('xl/styles.xml'));
  const choices=[],seen=new Set();
  await reader.visit(part,'row',cells=>{
   if(cells.rowNumber>24||choices.length>=12||cells.length>256)return;
   const names=cells.map(c=>headerText(c,strings,formats)).filter(value=>safe(value,160));
   const unique=names.filter(name=>names.filter(v=>MappingCore.comparableHeader(v)===MappingCore.comparableHeader(name)).length===1);
   const key=JSON.stringify(unique);
   if(unique.length>=3&&!seen.has(key)){seen.add(key);choices.push({sheet:sheet.getAttribute('name'),row:cells.rowNumber,names:unique});}
  },sheet.getAttribute('name'));
  return choices;
 }finally{source.dispose();}
}

export async function readLegacyReturnStores(file,MetadataParser=globalThis.DOMParser,profile,selection){
 if(!safe(file?.name,255))throw Error('파일 이름을 확인할 수 없어요.');
 const source=createWorkbookSource(file), stores=new Map(), parts=new Set();
 let observed=0;
 try{
  const reader=await source.openRead({language:'ko',MetadataParser});
  const wb=await reader.xml('xl/workbook.xml'), rels=await reader.xml('xl/_rels/workbook.xml.rels');
  if(!wb||!rels)throw Error('엑셀 시트를 확인할 수 없어요.');
  const visible=nodes(wb,'sheet').filter(e=>!['hidden','veryHidden'].includes(e.getAttribute('state')));
  if(!visible.length||visible.length>64)throw Error('대조할 시트가 없거나 너무 많아요.');
  const sheets=[];
  for(const element of visible){
   const sheet=element.getAttribute('name'), part=worksheetPart(element,rels,reader);
   if(!safe(sheet,60)||parts.has(part)||sheets.some(e=>e.sheet.toLowerCase()===sheet.toLowerCase()))throw linkedError();
   parts.add(part);
   sheets.push({sheet,part,links:nodes(await reader.xml(part),'hyperlink')});
  }
  const strings=await reader.strings(),formats=styleFormats(await reader.xml('xl/styles.xml'));
  const linked=await readLinkedOrders(reader,sheets,strings,formats,file.name,profile);
  if(linked)return linked;
  const details=sheets.filter(e=>!summaryLabel(e.sheet));
  if(!details.length||details.length>32)throw Error('대조할 상세 시트가 없거나 너무 많아요.');
  for(const {sheet,part} of details){
   const date=period(sheet);
   for(const entry of await readDetail(reader,part,sheet,strings,formats,profile,selection?.sheet===sheet&&profile?.manual?selection.row:undefined)){
    if(++observed>legacyReturnWorkbookRowLimit)throw workbookLimitError();
    const {store,sku,barcode,name,grade,orderId,checked,n,identityCells,source:location}=entry;
    const scope=JSON.stringify([store,orderId]);
    const bucket=stores.get(scope)??{store,orderId,grade,items:new Map(),aliases:new Map()};
    if(orderId&&bucket.grade!==grade)throw rowProblem('order-grade-mismatch',n,'grade',{sheet});
    if(barcode){
     if(bucket.aliases.has(barcode)&&bucket.aliases.get(barcode)!==sku)
      throw Error('같은 바코드를 여러 SKU에 연결했어요.');
     bucket.aliases.set(barcode,sku);
    }
    const group=bucket.items;
    const row=group.get(sku)??{cells:[],sheets:new Map(),names:new Set()};
    const sameSheet=row.sheets.get(sheet),gradeKey=grade?.normalize('NFKC').toLowerCase()||'';
    if(sameSheet){
     if(!gradeKey||sameSheet.grades.has('')||sameSheet.grades.has(gradeKey)){
      const prior=sameSheet.grades.get(gradeKey)||sameSheet.grades.get('')||sameSheet.grades.values().next().value;
      throw rowProblem('duplicate',n,orderId?'order':grade!==undefined?'grade':undefined,{sheet,identityCells,prior});
     }
     sameSheet.grades.set(gradeKey,{n,identityCells});
    }else{
     if(row.sheets.size&&(orderId||!date||[...row.sheets.values()].some(({date:d})=>!d||d[0]!==date[0]||d[1]===date[1])))
      throw Error('같은 매장·SKU를 합산할 시기를 확인할 수 없어요: '+sku);
     row.sheets.set(sheet,{date,grades:new Map([[gradeKey,{n,identityCells}]])});
    }
    row.cells.push({checked,location,grade});
    if(name)row.names.add(name);
    group.set(sku,row);stores.set(scope,bucket);
   }
  }
  const scoped=new Map();
  for(const {store,orderId} of stores.values()){
   if(scoped.has(store)&&scoped.get(store)!==!!orderId)throw Error('오더가 있는 표와 없는 표를 같은 매장에 연결할 수 없어요.');
   scoped.set(store,!!orderId);
  }
  return [...stores.values()].map(({store,orderId,grade,items:group,aliases})=>{
   const rows=[...group].map(([sku,{cells,names}])=>{
    const source=cells.map(c=>c.location).join(' · ');
    const checked=cells.some(c=>c.checked===null)?null:cells.reduce((sum,c)=>sum+c.checked,0);
    if(source.length>80||checked!==null&&!Number.isSafeInteger(checked))throw Error('확인수량 또는 출처의 저장 범위를 넘었어요.');
    const gradeRows=cells.some(c=>c.grade)?cells.map(c=>({grade:c.grade??null,checked:c.checked,source:c.location})):undefined;
    return {sku,...(names.size===1?{name:[...names][0]}:{}),checked,source,...(gradeRows?{gradeRows}:{})};
   });
   if(!rows.some(r=>r.checked!==null))throw Error(store+' 매장에 확인된 수량이 없어요.');
   if(aliases.size&&[...aliases].some(([key,sku])=>key!==sku&&group.has(key)))throw Error(store+' 매장에서 바코드와 SKU가 서로 충돌해요.');
   return {store,...(orderId?{orderId,grade}:{}),reference:{file:file.name,rows},...(aliases.size?{codes:[...aliases]}:{})};
  });
 }finally{source.dispose();}
}
