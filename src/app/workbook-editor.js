import {createWorkbookSource} from '../import/workbook.js';
import {lookupFields,linkedHeader} from '../import/linked-orders.js';
import {mergeEdits} from '../import/workbook-edits.js';
import {openWorkbookGrid} from './workbook-grid.js';
import {matchCartonHeaders,cartonMappingFor} from '../features/cartons/reference.js';
import {cartonCaptions} from '../features/cartons/reference-import.js';
import {fields,outboundOnlyFields} from '../domain/carton-verification.js';

export function createWorkbookEditor({
 $,document,l,getState,isBusy,currentReturnDecision,uiConfirm,MappingUI,MappingCore,PhoneOrderUI,
 readWorkbook,readSpreadsheet,prepareCartonReferences,cartonWorkspace,Engine,prepareReferencePhones,
 replaceData,updateDataRows,navigation,refreshPhysicalReference,beamRender,localizeError,showImportNotice,
}){
 let session,opened=false;
 function source(file,retry){
  return createWorkbookSource(file,retry&&session?.file===file?session.edits:undefined);
 }
 function connect({file,selected,inferred,cartons={results:{}},retained,retry,parsed,standalone=false}){
  const target=MappingUI.editorTarget();
  if(target?.file!==file)return;
  if(standalone)selected=new Map([['raw',target.profile.file.raw.sheetName]]);
  const modes=new Map();
  for(const [kind,result] of Object.entries(cartons.results))
   if(result.status==='ready'&&!retained.includes(kind))modes.set(kind,result.savedMapping);
  for(const kind of selected.keys())if(!parsed[kind]?.length)selected.delete(kind);
  session={file,selected,inferred,modes,standalone,lookupSource:PhoneOrderUI.referenceVersion(),demand:cartons.outboundDemand,demandSheet:cartons.demandSheet,profile:target.profile,data:getState().data,
   refs:cartonWorkspace.connectionContext(),edits:retry&&session?.file===file?session.edits:new Map()};
  target.connected();
  MappingUI.refresh();
 }
 const available=()=>$('rawImportMode').value==='replace'&&!!session&&MappingUI.editorTarget()?.file===session.file&&session.data===getState().data;
 async function open(){
  if(opened||isBusy()||!available()||$('rawImportMode').value==='append')return;
  const target=MappingUI.editorTarget(),base=session,workCurrent=currentReturnDecision();
  const {file,selected,modes,refs,profile}=base;
  let saved=target.profile;
  const current=()=>session===base&&workCurrent()&&target.current()&&!isBusy()&&$('rawImportMode').value==='replace';
  const stale=l('작업이나 연결이 바뀌었어요. 다시 열어 주세요.','Work or connection changed. Reopen the workbook.');
  function check(){if(!current())throw Error(stale);}
  function mapping(name,rows){
   const links=[];
   for(const [kind,tab] of selected){
    if(tab!==name)continue;
    const previous=saved.file[kind];
    const result=previous?.sheetName===name&&MappingCore.reconnectRows(previous,rows);
    if(!result?.ok)continue;
    links.push({kind,title:target.role(kind),...result.mapping,fields:MappingCore.fields(kind),
     revise:columns=>MappingCore.makeProfile(kind,name,rows,{...result.mapping,columns})});
   }
   for(const [kind,entry] of modes){
    if(entry.sheet!==name)continue;
    const previous=saved.cartonMappings?.[kind]??entry;
    const match=matchCartonHeaders(kind,rows,previous,true);
    if(!match)continue;
    const captions=cartonCaptions(kind,l);
    links.push({kind,title:kind==='inventory'?l('재고','Inventory'):l('출고','Outbound'),...match,
     fields:fields.filter(id=>kind==='outbound'||!outboundOnlyFields.includes(id)).map(id=>({id,label:captions[id],labelEn:captions[id]})),
     revise(columns){
      const next=cartonMappingFor(name,rows,{...match,columns},previous.separator);
      if(!matchCartonHeaders(kind,rows,next,true))throw Error(l('열 연결을 확인하세요.','Check column assignments.'));
      return next;
     }});
   }
   if(!links.length&&rows.length&&![...selected.values()].includes(name)&&
      ![...modes.values()].some(entry=>entry.sheet===name)){
    const entries=saved.orderLinks??[],entry=entries.find(item=>item.sheetName===name);
    const others=entries.filter(item=>item.sheetName!==name);
    let match;
    try{match=entry?linkedHeader(entry,rows):{headerRow:0,columns:{}};}
    catch{return links;}
    const fields=lookupFields.filter(({id})=>!entry?['id','receipt'].includes(id):
     entry.headerNames.id?id!=='receipt':['receipt','customerName','phone'].includes(id));
    links.push({kind:'orderLinks',title:entry?.headerNames.receipt?l('반품 연락처','Return contacts'):
     l('원주문 조회','Original order lookup'),...match,fields,
     revise(columns){
      if(!Object.keys(columns).length)return others;
      const headerNames=Object.fromEntries(Object.entries(columns).map(([id,col])=>[id,rows[match.headerRow][col]]));
      const next={sheetName:name,headerNames};
      if(linkedHeader(next,rows).headerRow!==match.headerRow)throw Error(stale);
      return [...others,next];
     }});
   }
   return links;
  }
  function save(link,columns){
   check();
   saved=target.save(link.kind,link.revise(columns));
  }
  async function apply(draft){
   check();
   const edits=mergeEdits(base.edits,draft);
   const workbookSource=reader.withEdits(edits);
   const affected=new Set([...selected].filter(([,name])=>draft.has(name)).map(([kind])=>kind));
   const lookup=affected.has('raw')||affected.has('phoneOrders')||draft.has(base.inferred)||
    !!profile.orderLinks?.some(entry=>draft.has(entry.sheetName));
   const required=[...selected].filter(([kind])=>affected.has(kind)||lookup&&['raw','phoneOrders'].includes(kind));
   const editModes=[...modes].filter(([,entry])=>draft.has(entry.sheet)||affected.has('sku')).map(([kind])=>kind);
   const parsed=required.length?await readWorkbook(file,null,null,{
    inferOriginalOrders:lookup&&!base.standalone,orderLinks:()=>profile.orderLinks,
    selectSheets:({sheets})=>required.map(([kind,name])=>({kind,sheetIndex:sheets.findIndex(s=>s.name===name)})),
    selectColumns({kind,rows,sheetName}){
     const entry=profile.file[kind];
     const result=entry?.sheetName===sheetName&&MappingCore.reconnectRows(entry,rows);
     if(!result?.ok)throw Error(l('연결한 제목 행을 확인하세요.','Check the connected headers.'));
     return result.mapping;
    },
    confirmLongNumericOrderIdentifiers:({count,first})=>uiConfirm(l(
     '긴 숫자 주문번호 '+count+'개 · '+first.sheet+' '+first.column+first.row+'부터 원본과 대조하세요. 사라진 자릿수는 복구할 수 없습니다.',
     'Verify '+count+' long numeric IDs starting at '+first.sheet+' '+first.column+first.row+'. Lost digits cannot be recovered.'),
     {title:l('긴 주문번호 확인','Verify long order IDs'),accept:l('원본 대조 완료 · 연결','Source verified · Connect')}),
   },workbookSource):{};
   if(parsed.linkWarning==='unavailable'||required.some(([kind])=>!parsed[kind]?.length)||lookup&&base.inferred&&!parsed.reverseOrders?.length)
    throw Error(l('연결된 데이터 행을 확인하세요.','Check the connected data rows.'));
   const prepared=lookup?await prepareReferencePhones(parsed):null;
   const next=Object.fromEntries([...affected].filter(k=>k!=='phoneOrders').map(k=>[k,parsed[k]]));
   const editDemand=base.demand?.length&&draft.has(base.demandSheet);
   const cartons=editModes.length||editDemand?await prepareCartonReferences(file,Object.fromEntries(modes),readSpreadsheet,{
    Engine,language:l('ko','en'),productCatalog:next.sku??base.data.sku,workbookSource,canonical:true,editModes,editDemand,
   }):null;
   if(editModes.includes('inventory'))await cartonWorkspace.flushInventoryReference();
   check();
   if(lookup&&base.lookupSource!==PhoneOrderUI.referenceVersion())throw Error(stale);
   if(editDemand&&(!cartons.outboundDemand?.length||!cartonWorkspace.canEditDemand(base.demand)))
    throw Error(l('출고 주문 자료를 다시 연결하세요.','Reconnect the outbound demand sheet.'));
   for(const kind of editModes){
    if(cartons.results[kind].status!=='ready'||!cartonWorkspace.canEditReference(kind,refs[kind==='outbound'?0:1]))
     throw Error(l('출고·재고 연결과 진행 중인 검수를 확인하세요.','Check carton mappings and active inspections.'));
   }
   // No asynchronous gap between the final authority check and owner commits.
   const result=Object.keys(next).length?replaceData(next,file.name):true;
   if(result===false)throw Error(stale);
   if(cartons)cartonWorkspace.applyCombined(cartons,refs);
   if(prepared)PhoneOrderUI.commitPrepared(prepared);
   if(next.raw?.phoneRecords)delete next.raw.phoneRecords;
   const state=getState(),raw=state.data.raw;
   const installed=cartonWorkspace.connectionContext();
   const nextRefs=refs.map((prior,i)=>editModes.includes(i===0?'outbound':'inventory')?installed[i]:prior);
   session={...base,lookupSource:lookup?PhoneOrderUI.referenceVersion():base.lookupSource,
    demand:editDemand?cartons.outboundDemand:base.demand,data:state.data,refs:nextRefs,edits};
   target.rebind(()=>getState()===state&&state.data.raw===raw,raw);
   updateDataRows();
   if(navigation.isPhysical())refreshPhysicalReference();
   beamRender();
   if(typeof result==='string')showImportNotice(result,'warning');
   else if(parsed.linkWarning)showImportNotice(l('연결 키가 없거나 충돌한 원주문은 조회에서 제외됐어요.','Orders with missing or conflicting keys were excluded.'),'warning');
   else if(!lookup&&!cartons&&!Object.keys(next).length)
    showImportNotice(l('연결되지 않은 시트는 이 창의 작업 사본에만 저장했어요.','Unconnected sheets were saved only in this window’s working copy.'),'info');
  }
  opened=true;
  const reader=source(file,true);
  try{
   await openWorkbookGrid({document,l,file,apply,mapping,save,check,localizeError,
    read:hooks=>readWorkbook(file,null,null,hooks,reader)});
  }finally{reader.dispose();opened=false;}
 }
 return {source,connect,open,available,keepManual:()=>!!getState().scans.length||!!$('paste').value};
}
