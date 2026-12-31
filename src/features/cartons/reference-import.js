import { aliases, cartonAdapter, cartonHeaderKey as clean, cartonQuantityAliases, catalogCasePacks, codeKey, fields, outboundOnlyFields } from '../../domain/carton-verification.js';
import { createWorkbookSource } from '../../import/workbook.js';
import { cartonSheetChoice, inspectCartonColumns, populatedBarcodes, liveCartonIndex, cartonMappingFor, readOutboundDemand } from './reference.js';

export const cartonCaptions=(mode,l)=>({
  receipt:mode==='inventory'?l('Location','Location'):l('주문 ID','Order ID'),
  id:l('박스 라벨번호','Carton label ID'),external:l('외부 주문 ID','External order ID'),
  store:l('도착 매장 (선택)','Destination store (optional)'),country:l('도착 국가 (선택)','Destination country (optional)'),
  verificationUnit:l('검수 단위 (선택)','Verification unit (optional)'),unitsPerCase:l('박스 입수 (선택)','Units per case (optional)'),
  caseBarcode:l('제품 박스 바코드 (선택)','Product case barcode (optional)'),
  das:l('DAS 주문 식별자 (선택)','DAS order ID (optional)'),
  shippingMethod:l('출고 방식 (선택)','Shipping method (optional)'),trackingNo:l('택배 송장번호 (선택)','Parcel tracking number (optional)'),
  qty:mode==='inventory'?l('예정 수량','Expected quantity'):l('피킹 수량','Picked quantity'),name:l('제품명','Product name'),brand:l('브랜드 (선택)','Brand (optional)'),sku:'SKU',barcode:l('상품 바코드','Product barcode')
 });

export function createCartonReferenceImporter({ $, l, make, readWorkbook, engine, isEnglish, localizeError=value=>value }) {
 function chooseSheet(title,build,signal){
  return new Promise((resolve,reject)=>{
   if(signal.aborted){reject(signal.reason);return;}
   const dialog=$('cartonImportDialog'),body=$('cartonImportFields'),err=$('cartonImportError');
   $('cartonImportTitle').textContent=title;body.replaceChildren();err.textContent='';
   const read=build(body);let selected;
   // Wait for this dialog's close event before the next mapping step can reopen it.
   const abort=()=>dialog.close();
   signal.addEventListener('abort',abort,{once:true});
   dialog.onclose=()=>{
    signal.removeEventListener('abort',abort);
    dialog.onclose=null;body.replaceChildren();
    if(selected)resolve(selected);else reject(new DOMException('Cancelled','AbortError'));
   };
   $('cartonImportApply').onclick=()=>{try{selected=read();dialog.close();}catch(e){err.textContent=localizeError(e.message);}};
   $('cartonImportCancel').onclick=()=>dialog.close();
   dialog.showModal();
  });
 }
 const captions=mode=>cartonCaptions(mode,l);

 async function read(file,{target,rememberedMapping,productCatalog,packs,includeDemand,onProgress,signal,canonical=false,review=false,readRecoveryCatalog}){
  const workbookSource=createWorkbookSource(file);
  const dispose=()=>workbookSource.dispose();
  signal.addEventListener('abort',dispose,{once:true});
  let separator='',savedMapping=null,chosen=null;
  try {
   if(readRecoveryCatalog){
    productCatalog=await readRecoveryCatalog((hooks,MappingCore)=>readWorkbook(file,'sku',null,hooks,
     {Engine:engine,MappingCore,language:isEnglish()?'en':'ko',workbookSource}),productCatalog);
    signal.throwIfAborted();
    packs=catalogCasePacks(productCatalog);
   }
   const adapter=cartonAdapter(target);
   const incompatible=()=>Error(l('조직 프로필과 자료 열이 일치하지 않아요.','The workbook columns do not match the organization profile.'));
   const {cartonLines}=await readWorkbook(file,'cartonLines',onProgress,{
    cartonAdapter:{validateColumns:adapter.validateColumns,table:(...args)=>cartonAdapter(target,separator,packs).table(...args)},
    selectSheets:({sheets})=>{
     const resolved=cartonSheetChoice(target,sheets,rememberedMapping,canonical);
     if(resolved.sheet&&(resolved.saved||(!review&&!rememberedMapping))){
      chosen=resolved;
      return [{kind:'cartonLines',sheetIndex:chosen.sheet.index}];
     }
     if(canonical)throw incompatible();
     return chooseSheet(target==='outbound'?l('피킹 결과 시트 연결','Connect picking results sheet'):l('검수 대상 시트 연결','Connect inspection sheet'),body=>{
     const sel=make('select',null);
     sel.replaceChildren(...sheets.map(x=>new Option(x.name,String(x.index))));
     const words=target==='outbound'?/picking.*(result|export)|picked.*carton|피킹.*(결과|실적|내역)|shipment.*carton|outbound.*carton|출고.*박스/i:/inventory.*carton|location.*carton|재고.*박스/i;
     const match=sheets.find(x=>x.name===rememberedMapping?.sheet)||sheets.find(x=>words.test(x.name));if(match)sel.value=String(match.index);
     const label=make('label',l('시트','Sheet'));label.append(sel);body.append(label);
     return ()=>[{kind:'cartonLines',sheetIndex:Number(sel.value)}];
    },signal);
    },
    selectColumns:async info=>{
     const {rows,rowNumbers,sheetName}=info;
     const {resolved,later}=await inspectCartonColumns(target,info,chosen,canonical);
     const prior=chosen?.saved??(rememberedMapping?.sheet===sheetName?rememberedMapping:null);
     if(resolved){
      separator=resolved.separator;
      if(!canonical)savedMapping=cartonMappingFor(sheetName,rows,resolved.mapping,separator);
      return resolved.mapping;
     }
     if(canonical)throw incompatible();
     return chooseSheet(sheetName,body=>{
     const map=make('div',null,{className:'mapping-fields'}),header=make('select',null),readHeader=()=>Number(header.value);
     const headLabel=make('label',l('제목 행','Header row'));headLabel.append(header);body.append(headLabel,map);
     rows.forEach((r,i)=>header.append(new Option(l('행 ','Row ')+rowNumbers[i]+' · '+r.filter(Boolean).slice(0,3).join(' / '),String(i))));
     const saved=prior;
     const remembered=saved?.headers??null;
     const byHeader=(head,name)=>head.flatMap((c,i)=>codeKey(c)===name?[i]:[]);
     const previous=remembered?rows.findIndex(r=>Object.values(remembered).every(name=>byHeader(r,name).length===1)):-1;
     const detected=previous>=0?previous:rows.findIndex(r=>r.some(c=>aliases.receipt.includes(clean(c)))&&r.some(c=>cartonQuantityAliases(target,r).includes(clean(c))));if(detected>=0)header.value=String(detected);
     const controls=new Map();
     const sep=make('input',null,{type:'text',maxLength:6,placeholder:' /  |  #'}),sepLabel=make('label',l('Location과 박스 사이 구분자 (박스 열이 없을 때)','Separator between location and carton (without a carton column)'));sepLabel.append(sep);sep.value=saved?.separator||'';
     function draw(){
      map.replaceChildren();controls.clear();
      const head=rows[readHeader()],quantityAliases=cartonQuantityAliases(target,head);
      for(const field of fields){
       if(target==='inventory'&&outboundOnlyFields.includes(field))continue;
       const label=make('label',captions(target)[field]),select=make('select',null);
       select.append(new Option(l('연결 안 함','Not mapped'),''));
       head.forEach((c,i)=>{if(codeKey(c))select.append(new Option(codeKey(c),String(i)));});
       const matches=remembered&&Object.hasOwn(remembered,field)?byHeader(head,remembered[field]):
        field==='barcode'&&previous>=0&&!populatedBarcodes(rows,readHeader(),later).length?[]:
        previous>=0&&!['barcode','brand','das','verificationUnit','unitsPerCase','caseBarcode','shippingMethod','trackingNo'].includes(field)?[]:
        head.flatMap((c,i)=>(field==='qty'?quantityAliases:aliases[field]).includes(clean(c))?[i]:[]);
       if(matches.length===1)select.value=String(matches[0]);
       label.append(select);map.append(label);controls.set(field,select);
      }
      const sync=()=>{sepLabel.hidden=target!=='inventory'||controls.get('id').value!=='';};
      controls.get('id').onchange=sync;sync();
     }
     header.onchange=draw;draw();body.append(sepLabel);
     return ()=>{
      const columns=Object.fromEntries([...controls].filter(([,el])=>el.value!=='').map(([k,el])=>[k,Number(el.value)]));
      separator=target==='inventory'&&columns.id===undefined?sep.value.trim():'';
      adapter.validateColumns('cartonLines',rows[readHeader()],columns);
      const populated=populatedBarcodes(rows,readHeader(),later);
      const priorBarcode=remembered?.barcode?byHeader(rows[readHeader()],remembered.barcode):[];
      const existing=priorBarcode.length===1&&priorBarcode[0]===columns.barcode;
      if(populated.length&&!existing&&!populated.includes(columns.barcode))
       throw Error(l('값이 있는 상품 바코드 열을 연결하세요.','Map the populated product barcode column.'));
      {
       const head=rows[readHeader()],headers=Object.fromEntries(Object.entries(columns).filter(([,i])=>byHeader(head,codeKey(head[i])).length===1).map(([key,i])=>[key,codeKey(head[i])]));
       // A duplicate label cannot reproduce the operator's choice by name on reconnect.
       if(Object.keys(headers).length===Object.keys(columns).length)
        savedMapping={sheet:sheetName,headers,...(separator?{separator}:{})};
      }
      return {headerRow:readHeader(),columns};
     };
    },signal);
    }
   },{Engine:engine,language:isEnglish()?'en':'ko',workbookSource});
   const index=liveCartonIndex(target,cartonLines,productCatalog);
   const demand=target==='outbound'&&includeDemand?await readOutboundDemand(file,readWorkbook,{Engine:engine,language:isEnglish()?'en':'ko',workbookSource}):[];

   signal.throwIfAborted();
   return {index,demand,savedMapping};
  } finally {
   signal.removeEventListener('abort',dispose);
   dispose();
  }
 }
 return {read};
}
