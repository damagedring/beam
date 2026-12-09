import { returnChannelKey } from './profiles.js';

// Match complete, role-specific labels. Do not infer customer data, stock
// status, pack sizes, or identifier semantics from example cell values.
const key = value => String(value ?? '').normalize('NFKC').toLowerCase().trim()
 .replace(/[\s\u200b\ufeff_.-]+/gu,'');
const product = {
 sku:['SKU','SKU Code','Item Code','Product Code','상품 코드','제품 코드','품목 코드'],
 barcode:['Barcode','Item Barcode','Product Barcode','상품 바코드','제품 바코드'],
 name:['Item Name','Product Name','상품명','제품명','품목명'],
};
const packHeadings=['Units per Case','Case Pack','Case Pack Quantity','Pack Size','박스 입수','박스당 수량','입수 단위'];
const roles = {
 raw:{...product,
  receipt:['Return Order ID','Return ASN ID','ASN ID','Return ASN Number','반품 주문 ID','반품 주문번호','반품 ASN 번호','내부 ASN 번호'],
  external:['External Return Order ID','외부 반품 주문번호','외부 ASN 번호'],
  qty:['Expected Units','Expected Quantity','Planned Return Quantity','예정 수량','입고 예정 수량','반품 예정 수량'],
  returnTracking:['Return Tracking','Return Tracking Number','Return Waybill','반송장 번호','반품 운송장번호'],
  seller:['Store Name','매장명'],
  returnChannel:['B2B/B2C','Return Channel','Return Channel Code','반품 채널','반품 구분','B2B/B2C 구분'],
 },
 sku:{...product,unitsPerCase:packHeadings},
 loc:{...product,loc:['Location','Location ID','Location Code','로케이션','로케이션 코드','창고 위치','적치 위치']},
};
const tables=Object.fromEntries(Object.entries(roles).map(([kind, fields])=>
 [kind,Object.fromEntries(Object.entries(fields).map(([role, labels])=>[role,new Set(labels.map(key))]))]));

export function recognizedColumns(kind, header, known = null, saved = {}) {
 const table=tables[kind];
 if(!table)return {...saved};
 const candidates=[];
 for(const [role, labels] of Object.entries(table)){
  if(Object.hasOwn(saved,role))continue;
  // An older profile's custom heading may deliberately select a different column.
  if(known&&!labels.has(key(known.headerNames[role])))continue;
  const hits=[];
  for(const [i,value] of header.entries())if(labels.has(key(value)))hits.push(i);
  if(hits.length===1)candidates.push([role,hits[0]]);
 }
 const used=new Set(Object.values(saved));
 return {...saved,...Object.fromEntries(candidates.filter(([,col])=>!used.has(col)&&candidates.filter(([,other])=>other===col).length===1))};
}

export function recognizeHeader(kind, rows, known, core) {
 if(!tables[kind])return null;
 const candidates=[];
 for(const [headerRow,header] of rows.entries()){
  const saved=known?core.knownColumns(known,header).columns:{};
  const columns=recognizedColumns(kind,header,known,saved);
  const matches=Object.keys(columns);
  const geometry=kind==='raw'?(columns.receipt!==undefined&&columns.qty!==undefined):
   kind==='loc'?columns.loc!==undefined:true;
  const product=columns.barcode!==undefined||columns.sku!==undefined;
  let complete=false;
  try{
   core.validateColumns(kind,header,columns);
   complete=(!known||Object.keys(known.headerNames).every(role=>Object.hasOwn(columns,role)))&&geometry&&product;
  }catch{/* Incomplete or ambiguous: prefill only when the header is unique. */}
  if(matches.length>=2||complete)candidates.push({headerRow,columns,complete});
 }
 const all=candidates.filter(x=>x.complete);
 return all.length===1?all[0]:all.length===0&&candidates.length===1?candidates[0]:null;
}

export function hasStandardReturnChannels(rows, headerRow, column) {
 if(column===undefined)return false;
 const values=rows.slice(headerRow+1).filter(row=>row.some(value=>String(value??'').trim())).map(row=>returnChannelKey(row[column]));
 return values.length>0&&values.every(value=>['B2B','B2C'].includes(value));
}

const reviewOnly = {
 raw:['Expected Inventory Status','Inventory Status','Return Condition','Return Reason','Return Reason Code','Return Code','Intake Item Type','Store Code','Internal Store Code','입고 예정 상태','가용 여부','반품 사유','반품 사유 코드','입고 구분','매장 코드'],
 sku:[...packHeadings,'Intake Item Type','입고 구분'],
 loc:['Location Type','Location Category','Warehouse','Zone','Putaway Zone','위치 유형','로케이션 유형','창고','구역','적치 구역'],
};
const reviewKeys=Object.fromEntries(Object.entries(reviewOnly).map(([kind,headings])=>[kind,new Set(headings.map(key))]));

export function planColumnRecognition(kind, rows, known, core) {
 const inferred=recognizeHeader(kind,rows,known,core);
 if(!inferred?.complete)return {inferred,canApply:false};
 // Don't silently discard operationally significant optional fields on a new layout.
 const used=new Set(Object.values(inferred.columns));
 if(rows[inferred.headerRow].some((value,i)=>!used.has(i)&&reviewKeys[kind]?.has(key(value))))
  return {inferred,canApply:false};
 // Prefill the unique pack heading, but retain review for a new operational mapping.
 if(kind==='sku'&&inferred.columns.unitsPerCase!==undefined&&
    (!known||core.knownColumns(known,rows[inferred.headerRow]).columns.unitsPerCase!==inferred.columns.unitsPerCase))
  return {inferred,canApply:false};
 if(kind!=='raw')return {inferred,canApply:true};
 const channel=inferred.columns.returnChannel;
 const savedChannel=known?.returnChannelReviewed===true&&(
  !known.headerNames.returnChannel||
  channel!==undefined&&core.knownColumns(known,rows[inferred.headerRow]).columns.returnChannel===channel
 );
 const newStandardChannel=!known?.returnChannelValues&&hasStandardReturnChannels(rows,inferred.headerRow,channel);
 return {inferred,canApply:savedChannel||newStandardChannel};
}
