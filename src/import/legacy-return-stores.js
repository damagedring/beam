import {createWorkbookSource} from './workbook-source.js';
import {readCell,legacyRowLimit} from './legacy-checked-workbook.js';
import {workbookNodes as nodes,relationshipNamespaces,packageRelationshipNamespace} from './workbook-xml.js';

const names=[
 new Set(['매장','매장명','점포','점포명','store','storename']),
 new Set(['sku','상품코드','품목코드','productcode','itemcode']),
 new Set(['확인수량','검수수량','checkedqty','checkedquantity']),
 new Set(['바코드','상품바코드','barcode','ean','upc']),
];
const normalize=v=>v.normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'');
const coordinate=/^([A-Z]{1,3})([1-9]\d{0,6})$/;
const colNum=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
const pos=(v)=>{
 const m=coordinate.exec(v??'');
 if(!m||colNum(m[1])>16384||+m[2]>1048576)throw Error('셀 주소를 확인할 수 없어요.');
 return [colNum(m[1]),+m[2]];
};
const safe=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&s.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(s);
const summary=s=>/^(?:월별|매장별|전체|월간|검수|(?:\d{4}년)?\d{1,2}월)?(?:총합계|합계|요약|집계|소계|summary|totals?|subtotal)$/i.test(normalize(s));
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
 const codes=new Map([[0,'General'],[1,'0'],[3,'#,##0']]);
 for(const f of nodes(doc,'numFmt'))codes.set(Number(f.getAttribute('numFmtId')),f.getAttribute('formatCode'));
 const xf=nodes(nodes(doc,'cellXfs')[0],'xf').map(f=>codes.get(Number(f.getAttribute('numFmtId'))));
 return xf.length?xf:['General'];
}
async function readDetail(reader,part,sheet,strings,formats){
 const doc=await reader.xml(part), data=new Map(), merges=[];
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
  if(!Number.isSafeInteger(n)||n<1||n>1048576||data.has(n)||data.size>=legacyRowLimit+30)
   throw Error('행 번호가 없거나 매장 대조 행이 너무 많아요.');
  const columns=new Map();
  for(const c of cells){
   const [col,row]=pos(c.r);
   if(n!==row||columns.has(col))throw Error('중복되거나 잘못된 셀 주소가 있어요.');
   columns.set(col,c);
  }
  data.set(n,columns);
 },sheet);
 const direct=(c,r)=>data.get(r)?.get(c);
 const get=(c,r)=>{
  const own=direct(c,r);
  if(own&&(own.formula||own.v?.value||own.ts?.some(t=>t.value)))return own;
  const m=merges.find(x=>x.c1<=c&&x.c2>=c&&x.r1<=r&&x.r2>=r);
  return m&&direct(m.c1,m.r1);
 };
 const candidates=[];
 for(const [n,cols] of [...data].sort(([a],[b])=>a-b).slice(0,24)){
  const found=names.map(()=>[]);
  const options=new Set([...cols.keys(),...(data.get(n-1)?.keys()??[])]);
  for(const m of merges)if(m.r1<=n&&m.r2>=n&&m.c2-m.c1<20)for(let c=m.c1;c<=m.c2;c++)options.add(c);
  for(const col of options){
   const own=direct(col,n), upper=direct(col,n-1), inherited=get(col,n);
   const variants=new Set([own,inherited,upper].filter(c=>c&&!c.formula&&['s','inlineStr','str'].includes(c.type))
    .map(c=>normalize(readCell(c,strings,formats,false))));
   // The preceding row may supply a field only if this row is a genuine second header tier.
   for(let i=0;i<names.length;i++)if([...variants].some(x=>names[i].has(x)))found[i].push(col);
  }
  const directCount=[...cols.values()].filter(c=>!c.formula&&['s','inlineStr','str'].includes(c.type)&&
   names.some(set=>set.has(normalize(readCell(c,strings,formats,false))))).length;
  if(directCount&&found.slice(0,3).every(x=>x.length>0)){
   if(!found.slice(0,3).every(x=>x.length===1)||found[3].length>1||new Set(found.flat()).size!==found.flat().length)throw Error('매장·SKU·확인수량 열이 겹쳐요.');
   candidates.push({n,cols:found.flat()});
  }
 }
 if(!candidates.length)throw Error(sheet+' 시트에서 매장·SKU·확인수량을 찾지 못했어요.');
 const header=candidates[0];
 if(candidates.some(({n,cols})=>n>header.n+1||cols.join()!==header.cols.join()))
  throw Error(sheet+' 시트에 여러 표가 있어 대조 범위를 확인할 수 없어요.');
 const [storeCol,skuCol,qtyCol,barcodeCol]=header.cols;
 const start=Math.max(...candidates.map(x=>x.n),...merges.filter(m=>m.r1<=header.n&&m.r2>=header.n&&
  header.cols.some(c=>m.c1<=c&&c<=m.c2)).map(m=>m.r2));
 const output=[];
 for(const [n,row] of data){
  if(n<=start)continue;
  const sku=readCell(row.get(skuCol),strings,formats,false);
  const rawStore=readCell(row.get(storeCol),strings,formats,false);
  if(summary(sku)||summary(rawStore))continue;
  const barcode=barcodeCol?readCell(row.get(barcodeCol),strings,formats,false):'';
  if(!sku&&!rawStore&&!barcode&&!row.has(qtyCol))continue;
  const store=rawStore||readCell(get(storeCol,n),strings,formats,false);
  const qtyMerge=merges.find(m=>m.c1<=qtyCol&&qtyCol<=m.c2&&m.r1<=n&&n<=m.r2);
  if(qtyMerge||!safe(sku,160)||!safe(store,512))throw Error(sheet+'!'+n+' 행의 매장·SKU·확인수량을 확인할 수 없어요.');
  const value=readCell(row.get(qtyCol),strings,formats,true);
  if(barcode&&!safe(barcode,160))throw Error(sheet+'!'+n+' 행의 바코드를 확인할 수 없어요.');
  output.push({store,sku,barcode,checked:value===''?null:value,source:sheet+'!'+(row.get(qtyCol)?.r??'행'+n)});
 }
 if(!output.length)throw Error(sheet+' 시트에 대조할 품목이 없어요.');
 return output;
}

export async function readLegacyReturnStores(file,MetadataParser=globalThis.DOMParser){
 if(!safe(file?.name,255))throw Error('파일 이름을 확인할 수 없어요.');
 const source=createWorkbookSource(file), stores=new Map(), parts=new Set(),codes=new Map();
 let observed=0;
 try{
  const reader=await source.openRead({language:'ko',MetadataParser});
  const wb=await reader.xml('xl/workbook.xml'), rels=await reader.xml('xl/_rels/workbook.xml.rels');
  if(!wb||!rels)throw Error('엑셀 시트를 확인할 수 없어요.');
  const sheets=nodes(wb,'sheet').filter(e=>!['hidden','veryHidden'].includes(e.getAttribute('state'))&&!summary(e.getAttribute('name')??''));
  if(!sheets.length||sheets.length>32)throw Error('대조할 상세 시트가 없거나 너무 많아요.');
  const strings=await reader.strings(),formats=styleFormats(await reader.xml('xl/styles.xml'));
  for(const element of sheets){
   const sheet=element.getAttribute('name'), date=period(sheet??''), part=worksheetPart(element,rels,reader);
   if(!safe(sheet,60)||parts.has(part))throw Error('시트 이름 또는 연결이 중복됐어요.');
   parts.add(part);
   for(const entry of await readDetail(reader,part,sheet,strings,formats)){
    if(++observed>legacyRowLimit)throw Error('매장 대조 행이 너무 많아요.');
    const {store,sku,barcode,checked,source:location}=entry;
    if(barcode){
     const aliases=codes.get(store)??new Map();
     if(aliases.has(barcode)&&aliases.get(barcode)!==sku)throw Error(store+' 매장에서 같은 바코드를 여러 SKU에 연결했어요.');
     aliases.set(barcode,sku);codes.set(store,aliases);
    }
    const group=stores.get(store)??new Map();
    const row=group.get(sku)??{cells:[],sheets:new Map()};
    if(row.sheets.has(sheet))throw Error(sheet+' 시트에서 같은 매장·SKU가 중복됐어요: '+sku);
    if(row.sheets.size&&(!date||[...row.sheets.values()].some(d=>!d||d[0]!==date[0]||d[1]===date[1])))
     throw Error('같은 매장·SKU를 합산할 시기를 확인할 수 없어요: '+sku);
    row.sheets.set(sheet,date);
    row.cells.push({checked,location});
    group.set(sku,row);stores.set(store,group);
   }
  }
  return [...stores].map(([store,group])=>{
   const rows=[...group].map(([sku,{cells}])=>{
    const source=cells.map(c=>c.location).join(' · ');
    const checked=cells.some(c=>c.checked===null)?null:cells.reduce((sum,c)=>sum+c.checked,0);
    if(source.length>80||checked!==null&&!Number.isSafeInteger(checked))throw Error('확인수량 또는 출처의 저장 범위를 넘었어요.');
    return {sku,checked,source};
   });
   if(!rows.some(r=>r.checked!==null))throw Error(store+' 매장에 확인된 수량이 없어요.');
   const aliases=codes.get(store);
   if(aliases&&[...aliases].some(([key,sku])=>key!==sku&&group.has(key)))throw Error(store+' 매장에서 바코드와 SKU가 서로 충돌해요.');
   return {store,reference:{file:file.name,rows},...(aliases?{codes:[...aliases]}:{})};
  });
 }finally{source.dispose();}
}
