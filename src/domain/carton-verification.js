import {sourceFromRow,keepCartonSource} from './source-projection.js';
import { quantityOutcome } from './reconcile.js';
import { trackingKey } from './search-keys.js';
import { catalogBrandResolver, catalogProductBarcodes, mergeProductBrands } from './product-identity.js';
const LIMIT=200000;
export const fields=['receipt','id','external','store','country','barcode','sku','name','brand','qty','das','verificationUnit','unitsPerCase','caseBarcode','shippingMethod','trackingNo'];
export const outboundOnlyFields=['external','store','country','das','verificationUnit','unitsPerCase','caseBarcode','shippingMethod','trackingNo'];
export const aliases={
 receipt:['orderid','originalorderid','outboundorderid','location','주문번호','오더번호','로케이션'],
 id:['boxlabelid','cartonlabelid','cartonid','boxid','cartonlpn','박스라벨번호','박스번호'],
 external:['externalorderid','orderreference','외부주문번호'],
 store:['destinationstore','store','storename','shiptostore','도착매장','매장명'],
 country:['destinationcountry','country','shiptocountry','countrycode','도착국가','국가'],
 barcode:['scancode','barcode','productbarcode','상품바코드','바코드'],
 verificationUnit:['verificationunit','inspectionunit','검수단위'],
 unitsPerCase:['unitspercase','casepackquantity','박스입수'],
 caseBarcode:['casebarcode','productcasebarcode','제품박스바코드'],
 shippingMethod:['shippingmethod','shipmentmethod','dispatchmethod','deliverymethod','출고방식','배송방식','운송방식'],
 trackingNo:['trackingno','trackingnumber','outboundtracking','waybill','waybillno','송장번호','운송장번호'],
 das:['dasorderid','dasid','dasbatchid','dasassignmentid','das오더번호','das오더id','das할당번호','das식별자'],
 sku:['sku','상품코드'],brand:['brand','brandname','브랜드','브랜드명'],name:['productname','name','상품명','제품명'],qty:['expectedunits','plannedunits','onhand','quantity','qty','예정수량','수량']
};
export const pickedUnitsAliases=['pickedunits','pickedqty','pickedquantity','actualpickedunits','actualpickedquantity','피킹수량','실피킹수량'];
export const cartonHeaderKey=value=>codeKey(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
export function cartonQuantityAliases(mode,headers){
 return mode==='outbound'&&headers.some(v=>pickedUnitsAliases.includes(cartonHeaderKey(v)))?pickedUnitsAliases:aliases.qty;
}
export const codeKey=value=>String(value??'').trim();
const parcelMethods=new Set(['parcel','courier','택배','택배출고']);
const dedicatedMethods=new Set(['dedicated','dedicateddispatch','dedicatedvehicle','별도배차','배차','별도배차출고']);
function shippingMethod(value){
 const key=cartonHeaderKey(value);
 return !key?'':parcelMethods.has(key)?'parcel':dedicatedMethods.has(key)?'dedicated':'unknown';
}
function addShipmentInfo(group,line){
 if(!line.shippingMethod)return;
 group.shipments??=new Map();
 let shipment=group.shipments.get(line.box);
 if(!shipment){shipment={method:line.shippingMethod,tracking:new Map()};group.shipments.set(line.box,shipment);}
 if(shipment.method!==line.shippingMethod)shipment.method='unknown';
 if(shipment.method!=='parcel'||!line.trackingNo)return;
 const key=trackingKey(line.trackingNo)||line.trackingNo,known=shipment.tracking.get(key);
 if(!known||(!known.includes('-')&&line.trackingNo.includes('-')))shipment.tracking.set(key,line.trackingNo);
}
export function cartonShipmentInfo(group,box){
 const shipment=group?.shipments?.get(box);
 return shipment?.method==='parcel'?{method:'parcel',tracking:[...shipment.tracking.values()]}:
  shipment?.method==='dedicated'?{method:'dedicated',tracking:[]}:null;
}
export function cartonLocation(value,box,separator){
 const full=codeKey(value);
 if(box||!separator)return [full,box];
 const index=full.lastIndexOf(separator);
 if(index<0)return [full,''];
 const location=full.slice(0,index).trim(),carton=full.slice(index+separator.length).trim();
 if(!location||!carton)throw Error('Invalid Location / carton separator.');
 return [location,carton];
}
export function cartonCaseUnitCount(value){
 const text=codeKey(value),units=Number(text);
 return /^[0-9]+$/.test(text)&&Number.isSafeInteger(units)&&units>0?units:null;
}
function packSize(value){
 const units=cartonCaseUnitCount(value);
 return units>1?units:null;
}
export function catalogCasePacks(rows=[],readSize=cartonCaseUnitCount){
 const result=new Map();
 for(const row of rows){
  const sku=codeKey(row.sku),value=codeKey(row.unitsPerCase);
  if(!sku||!value)continue;
  const size=readSize(value);result.set(sku,!result.has(sku)||result.get(sku)===size?size:null);
 }
 return result;
}
// A Location counter is advisory. Accept explicit single-quantity labels only
// in the SKU master's units-per-case field, never as an Outbound scan multiplier.
export function inventoryCaseUnitCount(value){
 const text=codeKey(value);
 const match=/^(?:(?:A|IN)\s*-?\s*)?([0-9]+)(?:\s*(?:EA|개|입))?$/iu.exec(text);
 return match?cartonCaseUnitCount(match[1]):null;
}
export function cartonAdapter(mode,separator='',packs=new Map()){
 const inventory=mode==='inventory';
 const required=['receipt','qty','name',...(!inventory?['id']:[])];
 function validateColumns(_kind,headers,selected){
  const out={}, used=new Set();
  for(const name of fields){
   const n=selected[name];
   if(n===undefined)continue;
   if(!Number.isInteger(n)||n<0||n>=headers.length||!codeKey(headers[n])||used.has(n))throw Error('Select a separate column for each field.');
   out[name]=n;used.add(n);
  }
  if(required.some(f=>out[f]===undefined)||(out.barcode===undefined&&out.sku===undefined))throw Error('Connect the required columns and Barcode or SKU.');
  return out;
 }
 function table(_kind,rows,mapping){
  const read=(r,k)=>codeKey(r[mapping.columns[k]]);
  return rows.slice(1).map((r,i)=>{
   const external=read(r,'external'),sku=read(r,'sku'),barcode=read(r,'barcode'),name=read(r,'name'),brand=read(r,'brand'),store=inventory?'':read(r,'store'),country=inventory?'':read(r,'country');
   let group=read(r,'receipt'),box=read(r,'id');
   if(inventory)[group,box]=cartonLocation(group,box,mapping.columns.id===undefined?separator:'');
   const das=inventory?'':read(r,'das');
   const method=inventory?'':shippingMethod(read(r,'shippingMethod')),tracking=inventory?'':read(r,'trackingNo');
   const picked=read(r,'qty'),qty=Number(picked);
   // Exports can include unpicked request rows. They are not evidence of a carton.
   if(!inventory&&!box&&(!picked||qty===0))return null;
   if(!group||(!inventory&&!box)||!(sku||barcode)||!name||!Number.isSafeInteger(qty)||qty<0||!read(r,'qty')||[group,box,external,sku,barcode,das].some(v=>v.length>200)||name.length>1000||store.length>300||country.length>100)
    throw Error((i+2)+'행: Verify group, carton, item, and expected quantity.');
   const declared=inventory?'':cartonHeaderKey(read(r,'verificationUnit'));
   const pickedPack=read(r,'unitsPerCase'),master=packs.get(sku);
   const unitsPerCase=pickedPack?packSize(pickedPack):master;
   const verifiedPack=unitsPerCase>1&&(!packs.has(sku)||master===unitsPerCase);
   const caseCode=read(r,'caseBarcode'),caseBarcode=caseCode.length<=200?caseCode:'';
   const verification=declared==='each'?{unit:'each'}:declared==='case'&&verifiedPack&&qty%unitsPerCase===0?{unit:'case',unitsPerCase,...(caseBarcode?{caseBarcode}:{})}:undefined;
   const caseInput=declared==='case'&&caseBarcode?{code:caseBarcode,hint:cartonCaseUnitCount(pickedPack)||master||null}:null;
   return sourceFromRow(r,{group,box,external,sku,barcode,name,qty,...(caseInput?{caseInput}:{}),...(verification?{verification}:{}),...(das?{das}:{}),...(method?{shippingMethod:method}:{}),...(method==='parcel'&&tracking.length<=200&&tracking?{trackingNo:tracking}:{}),...(brand?{brand}:{}),...(store?{store}:{}),...(country?{country}:{})});
  }).filter(r=>r&&r.qty>0);
 }
 return {validateColumns,table};
}

export function createCartonIndex(lines,{productCatalog=[],inferBarcode=true,includeCatalogPacks=inferBarcode}={}){
 if(lines.length>LIMIT)throw Error('Use at most 200,000 inspection rows.');
 const groups=new Map(), boxes=new Map(), catalogPacks=catalogCasePacks(includeCatalogPacks?productCatalog:[]);
 // Inspect explicit SKU/barcode pairs across the entire reference before filling blanks.
 const barcodes=catalogProductBarcodes(productCatalog,lines),withBrand=catalogBrandResolver(productCatalog,lines,barcodes);
 for(const input of lines){
  const inferred=inferBarcode&&!input.barcode&&barcodes.get(input.sku);
  const identity=withBrand(inferred?{...input,barcode:inferred}:input);
  const catalogPack=catalogPacks.get(identity.sku);
  const line=catalogPack?{...identity,catalogPack}:identity;
  let group=groups.get(line.group);
  if(!group){group={id:line.group,external:line.external,boxes:new Map(),totals:new Map(),stores:new Set(),countries:new Set(),qty:0};groups.set(line.group,group);}
  if(line.external&&group.external&&line.external!==group.external)throw Error('Conflicting External order IDs: '+line.group);
  if(line.external)group.external=line.external;
  if(line.das){
   if(group.das&&group.das!==line.das)throw Error('한 주문의 DAS 식별자가 여러 개입니다. / Conflicting DAS IDs for order: '+line.group);
   group.das=line.das;
  }
  if(line.store)group.stores.add(line.store);
  if(line.country)group.countries.add(line.country);
  addShipmentInfo(group,line);
  if(!group.boxes.has(line.box))group.boxes.set(line.box,new Map());
  if(line.box){if(!boxes.has(line.box))boxes.set(line.box,new Set());boxes.get(line.box).add(line.group);}
  add(group.boxes.get(line.box),line);add(group.totals,line);
  group.qty+=line.qty;if(!Number.isSafeInteger(group.qty))throw Error('Expected quantity exceeds the limit.');
 }
 return keepCartonSource({groups,boxes},lines);
}
// Imported packaging describes the plan, never how the operator actually verified it.
const verificationPlans=new WeakMap();
export function cartonVerificationPlan(group,box){
 const rows=group.boxes.get(box);
 if(!rows)return {eachUnits:0,caseUnits:0,caseCount:0,unspecifiedUnits:0,skuCount:0};
 if(verificationPlans.has(rows))return verificationPlans.get(rows);
 const plan={eachUnits:0,caseUnits:0,caseCount:0,unspecifiedUnits:0,skuCount:rows.size};
 for(const row of rows.values()){
  if(row.verification?.unit==='each')plan.eachUnits+=row.expected;
  else if(row.verification?.unit==='case'){
   plan.caseUnits+=row.expected;plan.caseCount+=row.expected/row.verification.unitsPerCase;
  }else plan.unspecifiedUnits+=row.expected;
 }
 verificationPlans.set(rows,plan);
 return plan;
}
const itemKey=(r)=>JSON.stringify([r.sku,r.barcode]);
function add(items,row){
 const key=itemKey(row),old=items.get(key);
 if(old){if(old.name!==row.name)throw Error('Conflicting product names: '+(row.sku||row.barcode));old.expected+=row.qty;if(row.brand)old.brand=mergeProductBrands([old.brand,row.brand]);
  if(old.verification?.unit!==row.verification?.unit||old.verification?.unitsPerCase!==row.verification?.unitsPerCase||old.verification?.caseBarcode!==row.verification?.caseBarcode)delete old.verification;
  const oldCase=old.caseInput,newCase=row.caseInput;
  if(oldCase?.code!==newCase?.code)delete old.caseInput;
  else if(oldCase&&oldCase.hint!==newCase.hint)old.caseInput={code:oldCase.code,hint:null};
 }
 else items.set(key,{key,name:row.name,sku:row.sku,barcode:row.barcode,...(row.brand?{brand:row.brand}:{}),expected:row.qty,actual:0,...(row.verification?{verification:row.verification}:{}),...(row.caseInput?{caseInput:row.caseInput}:{}),...(row.catalogPack?{catalogPack:row.catalogPack}:{})});
}
const scopeIndexes = new WeakMap();
function scopeIndex(expected) {
 const existing = scopeIndexes.get(expected);
 if (existing) return existing;
 const barcodes = new Map(), skus = new Map(), cases=new Map();
 function index(map, value, row) {
  if (value) map.set(value, map.has(value) ? null : row);
 }
 for (const row of expected.values()) {
  index(barcodes, row.barcode, row);
  index(skus, row.sku, row);
  index(cases,row.caseInput?.code||row.verification?.caseBarcode,row);
 }
 const result = { barcodes, skus, cases };
 scopeIndexes.set(expected, result);
 return result;
}

export function cartonRows(group,box,{counts,unknown}={counts:new Map(),unknown:new Map()}){
 const expected=box===null?group.totals:group.boxes.get(box);
 if(!expected)return [];
 const {barcodes}=scopeIndex(expected);
 return [...[...expected.values()].map(r=>({...r,actual:counts.get(r.key)||0,conflict:barcodes.get(r.barcode)===null})),
  ...[...unknown].map(([barcode,actual])=>({key:'unknown:'+barcode,barcode,actual,expected:0,unregistered:true}))];
}
function usableCase(box,code,index){
 const row=index.cases.get(code);
 return row&&code!==box&&!index.barcodes.has(code)&&!index.skus.has(code)&&index.barcodes.get(row.barcode)!==null?row:null;
}
function verifiedProductCase(row,box,index){
 if(row?.verification?.unit!=='case'||index.barcodes.get(row.barcode)===null)return false;
 const label=row.caseInput?.code||row.verification.caseBarcode;
 return !label||usableCase(box,label,index)===row;
}
function productCaseQuantity(row,box,index){
 if(!row||index.barcodes.get(row.barcode)===null)return null;
 if(verifiedProductCase(row,box,index))return row.verification.unitsPerCase;
 return row.catalogPack||null;
}
export function cartonCaseOptions(group,box){
 const rows=group.boxes.get(box);
 if(!rows||!box)return {sizes:[],hints:[],needsSize:false,editable:false};
 const index=scopeIndex(rows),sizes=new Set(),hints=new Set();let needsSize=false;
 for(const code of index.cases.keys()){
  const row=usableCase(box,code,index);
  if(!row)continue;
  if(row.verification?.unit==='case')sizes.add(row.verification.unitsPerCase);
  else {needsSize=true;if(row.caseInput?.hint)hints.add(row.caseInput.hint);}
 }
 for(const row of rows.values()){
  const hasProductLabel=(row.barcode!==box&&index.barcodes.get(row.barcode)===row&&!index.cases.has(row.barcode))||
   (row.sku!==box&&!index.barcodes.has(row.sku)&&index.skus.get(row.sku)===row&&!index.cases.has(row.sku));
  const size=hasProductLabel&&productCaseQuantity(row,box,index);
  if(size)sizes.add(size);
 }
 return {sizes:[...sizes].sort((a,b)=>a-b),hints:[...hints].sort((a,b)=>a-b),needsSize,editable:needsSize||sizes.size>0};
}
export const cartonCaseSizes=(group,box)=>cartonCaseOptions(group,box).sizes;
// A replay uses the original product identity, not a possibly reassigned scan code.
export function matchCapturedCartonProduct(group,box,product,value,qty){
 const expected=group.boxes.get(box);
 if(!expected)return {status:'empty'};
 const {barcodes,skus}=scopeIndex(expected);
 const exact=expected.get(itemKey(product));
 const candidate=product.sku?skus.get(product.sku):barcodes.get(product.barcode);
 const compatible=candidate&&(!product.sku||candidate.sku===product.sku)&&
  (!product.barcode||!barcodes.has(product.barcode)||barcodes.get(product.barcode)===candidate);
 const row=product.known?(exact||(compatible?candidate:null)):null;
 if(!row)return {status:'unexpected',key:null,value,qty,...product,coverageEligible:false};
 return {status:'accepted',key:row.key,value,qty,name:row.name,sku:row.sku,barcode:row.barcode,brand:row.brand,
  expected:row.expected,coverageEligible:barcodes.get(row.barcode)!==null};
}

export function matchCartonScan(group,box,input,actual=0,unit='each',caseUnitsOverride){
 const value=codeKey(input),expected=box===null?group.totals:group.boxes.get(box);
 if(!value||!expected)return {status:'empty'};
 const index=scopeIndex(expected),{barcodes,skus,cases}=index;
 if(caseUnitsOverride!==undefined&&(unit!=='case'||!Number.isSafeInteger(caseUnitsOverride)||caseUnitsOverride<1))return {status:'case-size'};
 const product=barcodes.has(value)?barcodes.get(value):skus.get(value);
 if(unit==='case'&&value!==box&&barcodes.has(value)&&skus.has(value)&&product!==skus.get(value))return {status:'conflict'};
 // FULL permits a product label only with checked or verified case units, never an outer-carton ID.
 const productLabel=box!==null&&value!==box&&!cases.has(value);
 const productPack=unit==='case'&&productLabel?productCaseQuantity(product,box,index):null;
 const productCase=productLabel&&(caseUnitsOverride!==undefined||productPack);
 const r=unit==='case'?(usableCase(box,value,index)??(productCase?product:undefined)):product;
 if(unit==='case'&&r!==null&&(!r||barcodes.get(r.barcode)===null)||unit==='each'&&cases.has(value)&&!barcodes.has(value)&&!skus.has(value))return {status:'wrong-unit'};
 if(r===null)return {status:'conflict'};
 if(!r)return {status:'unexpected',key:null,value};
 const qty=unit==='case'?(caseUnitsOverride??productPack??r.verification?.unitsPerCase):1;
 const catalogDefault=caseUnitsOverride===undefined&&productPack&&!verifiedProductCase(r,box,index)?qty:null;
 if(!qty)return {status:'case-size'};
 return {status:quantityOutcome(actual,r.expected,qty),...(unit==='case'?{qty}:{}),...(catalogDefault?{catalogDefault}:{}),key:r.key,value,name:r.name,sku:r.sku,barcode:r.barcode,...(r.brand?{brand:r.brand}:{}),expected:r.expected,coverageEligible:barcodes.get(r.barcode)!==null};
}
// Inventory selects a location before it can select a carton. Keep keys as text
// and let exact keys win over prefixes without joining cartons across locations.
export function inventoryCandidates(index,locationQuery,boxQuery){
 const location=codeKey(locationQuery),box=codeKey(boxQuery);
 const includes=(key,value)=>key.toLowerCase().includes(value.toLowerCase());
 const exact=index.groups.get(location);
 const locations=exact?[exact]:location?[...index.groups.values()].filter(g=>includes(g.id,location)):null;
 const cartons=new Map(),groups=[];
 for(const group of locations??index.groups.values()){
  const labels=box?(group.boxes.has(box)?[box]:[...group.boxes.keys()].filter(key=>key&&includes(key,box))):[null];
  if(!labels.length)continue;
  cartons.set(group,labels);
  groups.push(group);
  if(groups.length===50)break;
 }
 const group=locations?.length===1?groups[0]:null;
 const selection=group&&(!box||cartons.get(group)[0]===box)?{group,box:box||null}:null;
 return {groups,cartons,selection};
}

// Quick navigation requires an exact scope, never a substring or an inferred carton.
export function exactInventoryScope(index,query,boxQuery){
 const key=codeKey(query).normalize('NFKC').toLowerCase();
 if(!key||!index)return {kind:'missing'};
 const normalized=value=>codeKey(value).normalize('NFKC').toLowerCase();
 const boxKey=normalized(boxQuery??'');
 if(boxKey){
  const locations=[...index.groups.values()].filter(group=>normalized(group.id)===key);
  if(locations.length!==1)return {kind:locations.length?'ambiguous':'missing'};
  const group=locations[0],labels=[...group.boxes.keys()].filter(label=>normalized(label)===boxKey);
  return labels.length===1?{kind:'match',group,box:labels[0]}:{kind:labels.length?'ambiguous':'missing'};
 }
 const exact=value=>value&&normalized(value)===key;
 let match;
 for(const group of index.groups.values()){
  if(exact(group.id)){
   if(match)return {kind:'ambiguous'};
   match={kind:'match',group,box:null};
  }
  for(const box of group.boxes.keys())if(exact(box)){
   if(match)return {kind:'ambiguous'};
   match={kind:'match',group,box};
  }
 }
 return match??{kind:'missing'};
}

export { cartonSearch, outboundCandidates } from './outbound-order-search.js';

export function outboundDispatch(group){
 return {orderId:group.id,externalId:group.external,stores:[...group.stores],countries:[...group.countries],cartons:[...group.boxes.keys()].filter(Boolean)};
}

export const dispatchFields=Object.freeze(['internalId','externalId','totalCartons','store','country','cartonLabels']);
export function validateDispatchProfile(value){
 if(value===undefined)return {fields:[...dispatchFields]};
 if(!value||typeof value!=='object'||!Array.isArray(value.fields)||!value.fields.length||
    value.fields.some(x=>!dispatchFields.includes(x))||new Set(value.fields).size!==value.fields.length)throw Error('Select at least one valid shipment summary field.');
 const result={fields:dispatchFields.filter(key=>value.fields.includes(key))};
 if(value.mapping!==undefined){
  const {sheet,headers}=value.mapping||{};
  if(typeof sheet!=='string'||!sheet||sheet.length>1024||!headers||typeof headers!=='object'||Array.isArray(headers)||
     Object.entries(headers).some(([key,name])=>!fields.includes(key)||typeof name!=='string'||!name||name.length>1024)||
     new Set(Object.values(headers)).size!==Object.keys(headers).length)throw Error('Invalid outbound column mapping.');
  result.mapping={sheet,headers:{...headers}};
 }
 return result;
}

// An unknown or ambiguous destination is not evidence that two orders share a store.
export function outboundFolders(groups){
 const folders=new Map();
 const fold=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
 for(const order of groups){
  const stores=[...order.stores],countries=[...order.countries];
  const key=stores.length===1&&countries.length<=1?JSON.stringify(['store',fold(stores[0]),fold(countries[0]||'')]):JSON.stringify(['order',order.id]);
  if(!folders.has(key))folders.set(key,{key,label:stores.join(' / '),orders:[]});
  folders.get(key).orders.push(order);
 }
 return [...folders.values()];
}
export function dasFolders(groups){
 const batches=new Map();
 for(const order of groups){
  if(!order.das)continue;
  if(!batches.has(order.das))batches.set(order.das,{key:JSON.stringify(['das',order.das]),label:order.das,orders:[]});
  batches.get(order.das).orders.push(order);
 }
 return [...batches.values()];
}
export function wrapOutboundIndex(index,step,count){return count?((index+step)%count+count)%count:0;}

export function pieceVerificationEvidence(group,box,events){
 const rows=group.boxes.get(box), seen=new Set();
 let pieceScans=0, repeatedSkuRuns=0, previous=null;
 for(const event of events){
  if(event.box!==box||event.result!=='accepted'||event.unit==='case'||!event.coverageEligible||rows?.get(event.key)?.verification?.unit!=='each')continue;
  pieceScans++;
  if(event.key!==previous&&seen.has(event.key))repeatedSkuRuns++;
  seen.add(event.key);previous=event.key;
 }
 return {pieceScans,distinctSku:seen.size,repeatedSkuRuns};
}
