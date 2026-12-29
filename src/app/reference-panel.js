import { MappingCore } from '../import/mapping/profiles.js';
import { protectReturnRefresh } from '../features/returns/recovery.js';

export const dataDefinitions={raw:{title:'반품 예정 자료',button:'addRaw'},sku:{title:'상품 자료',button:'addSku'},loc:{title:'위치 자료',button:'addLoc'},phoneOrders:{title:'원주문 조회 자료',button:'addPhoneOrders'}};

export const referenceConnected = isEnglish => isEnglish ? 'Reference data connected' : '기준 데이터 연결 완료';

export function createReferenceDataApplier({
 $,getState,getIndex,isEnglish,uiIndex,notice,validateSession,reconcileView,rawRows,audit,
 rememberLatest,lastKey,changed,draw,
}){
function prepareOrderAddition(next,state){
 if(!next.raw||$('rawImportMode').value!=='append')return next;
 if(!next.raw.length)throw Error(isEnglish()?'No order rows to add.':'추가할 예정 자료 행이 없습니다.');
 const canonical=new Map();for(const row of next.raw){const original=String(row.receipt),key=original.normalize('NFC').trim();if(canonical.has(key)&&canonical.get(key)!==original)throw Error(isEnglish()?'Ambiguous normalized order keys. Nothing was added.':'정규화 후 겹치는 오더 키가 있습니다. 추가하지 않았습니다.');canonical.set(key,original);}
 const existing=new Set(state.data.raw.map(r=>String(r.receipt).normalize('NFC').trim()));
 const conflicts=new Set(next.raw.map(r=>String(r.receipt).normalize('NFC').trim()).filter(id=>existing.has(id)));
 if(conflicts.size)throw Error(isEnglish()?'Existing order keys overlap. Nothing was added; use Replace only if intended.':'기존 오더 키가 겹칩니다. 추가하지 않았습니다. 교체가 필요한 경우 적용 방식을 확인하세요.');
 const names=MappingCore.checkedCustomerNames(next.raw.customerNames,next.raw),oldNames=MappingCore.checkedCustomerNames(state.customerNames,state.data.raw),merged=[...state.data.raw,...next.raw],combined=Object.assign(Object.create(null),oldNames,names);
 const layout=next.raw.returnOrderLayout;
 if(layout&&JSON.stringify(state.data.raw.returnOrderLayout)===JSON.stringify(layout))Object.defineProperty(merged,'returnOrderLayout',{value:layout});
 Object.defineProperty(merged,'customerNames',{value:combined,enumerable:false,configurable:true});return {...next,raw:merged};
}
function replaceData(next,source){
 const state=getState(),addingOrders=!!next.raw&&$('rawImportMode').value==='append';
 try{next=prepareOrderAddition(next,state);}
 catch(error){notice(error.message,'error');return false;}
 if(Object.values(next).some(rows=>!rows.length)){
  notice('실제 데이터 행이 없습니다. 기존 기준 데이터와 검수 기록은 유지했습니다.','warning');
  return false;
 }
 const locStats=next.loc?.importSummary;
 const getRawIndex=data=>getIndex(data).rawByReceipt;
 let updated={...state.data,...next};
 if(next.raw){
  updated=protectReturnRefresh(state,updated,isEnglish(),getRawIndex);
  if(updated.raw!==next.raw&&next.raw.returnOrderLayout)Object.defineProperty(updated.raw,'returnOrderLayout',{value:next.raw.returnOrderLayout});
 }
 const names=Object.hasOwn(next,'raw')?next.raw.customerNames:state.customerNames;
 const customerNames=MappingCore.checkedCustomerNames(names,updated.raw);
 validateSession({...state,data:updated,customerNames});
 for(const id of new Set([...updated.raw.map(row=>row.receipt),...state.scans.map(event=>event.receipt)])){
  reconcileView(updated,id,state.scans);
 }
 if(next.raw&&Object.getOwnPropertyDescriptor(next.raw,'customerNames')?.configurable)delete next.raw.customerNames;
 state.data=updated;
 state.customerNames=customerNames;
 state.sources??={};
 for(const key of Object.keys(next)){
  const prior=state.sources[key];
  state.sources[key]=key==='raw'&&addingOrders&&prior?[...new Set([prior,source])].join(' + '):source;
 }
 audit('기준 데이터 갱신',[],state.receipt,Object.keys(next).join(', '));
 const latest=state.scans.filter(event=>event.receipt===state.receipt).at(-1);
 rememberLatest(latest?lastKey(latest):'');
 changed();
 draw();
 if(state.data.raw.length)$('dataPanel').open=false;
 const l=(ko,en)=>isEnglish()?en:ko;
 // Row totals remain in Reference Data; only actionable exceptions interrupt success.
 if(state.receipt&&!rawRows(state.receipt).length)return l('선택한 ASN이 새 기준 데이터에 없어요. 검수 입력은 유지했어요.','The selected ASN is not in the new reference data. Inspection entries were kept.');
 if(next.raw?.some(row=>!row.barcode&&!row.sku))return l('식별자가 없는 반품 상품을 확인해 주세요.','Check return items without an identifier.');
 if(next.raw){
  const ix=uiIndex();
  if(ix.core.hasReturnChannel&&ix.ids.length>ix.modeIds.b2b.length+ix.modeIds.b2c.length)return l('반품 유형이 확인되지 않은 오더는 검색에서 제외됐어요.','Orders with an unknown return type were excluded from search.');
 }
 if(locStats&&(locStats.missingIdentifier||locStats.missingLocation))return l('위치 자료에서 식별자나 위치가 없는 행은 제외했어요.','Location rows without an identifier or location were skipped.');
 return true;
}
 return replaceData;
}

export function attachReferencePanel({ $,getState,isBusy,mappingBusy,isEnglish,tr,showImportNotice,countOriginalOrders }){
 const dataDrafts={raw:'',sku:'',loc:''};
function updateDataRows(){const state=getState();$('openWorkbook').disabled=isBusy();for(const [kind,def]of Object.entries(dataDefinitions)){
 $(kind+'DataCount').textContent=(kind==='phoneOrders'?countOriginalOrders():state.data[kind].length).toLocaleString()+' '+tr('행')+(state.sources?.[kind]?' · '+state.sources[kind]:'');
 $(def.button).disabled=isBusy();
}}
function chooseData(kind){
 if(isBusy()||!dataDefinitions[kind])return false;
 const prev=$('kind').value;if(dataDefinitions[prev])dataDrafts[prev]=$('paste').value;
 $('kind').value=kind;$('paste').value=dataDrafts[kind]||'';
 $('dataEditorTitle').textContent=tr(dataDefinitions[kind].title);
 $('dataFileNote').textContent=isEnglish()?'XLSX / XLSM · Reuses the active profile.':'XLSX / XLSM · 현재 프로필의 연결을 재사용합니다.';
 $('dataEditor').classList.remove('hidden');
 for(const [k,def]of Object.entries(dataDefinitions))$(def.button).setAttribute('aria-expanded',String(k===kind));
 updateDataApply();$('paste').setAttribute('aria-invalid','false');$('open').focus();return true;
}
function closeDataEditor(){
 const kind=$('kind').value;if(dataDefinitions[kind])dataDrafts[kind]=$('paste').value;
 $('dataEditor').classList.add('hidden');
 for(const def of Object.values(dataDefinitions))$(def.button).setAttribute('aria-expanded','false');
 if($('dataDialog').open)$(dataDefinitions[kind]?.button||'addRaw').focus();
}
for(const [kind,def]of Object.entries(dataDefinitions))$(def.button).onclick=()=>chooseData(kind);
$('dataEditorClose').onclick=()=>{if(!isBusy())closeDataEditor();};
function updateDataApply(){
 const ready=!!$('paste').value.trim();$('apply').disabled=isBusy()||!ready;
 $('apply').setAttribute('data-ready',String(ready&&!isBusy()));
 $('dataEditorFeedback').textContent=tr(ready?'붙여넣은 데이터를 확인하고 적용하세요.':'데이터를 붙여넣으면 적용할 수 있습니다.');
}
$('paste').oninput=()=>{dataDrafts[$('kind').value]=$('paste').value;$('paste').setAttribute('aria-invalid','false');updateDataApply();};
function finishDataImport(kind,clearDraft=true){
 if(clearDraft){dataDrafts[kind]='';$('paste').value='';}closeDataEditor();updateDataApply();
 const order=Object.keys(dataDefinitions),next=order[Math.min(order.indexOf(kind)+1,order.length-1)];
 if($('dataDialog').open)$(dataDefinitions[next].button).focus();
}
function dataImportError(message,pasted=false){
 showImportNotice(message,'error');
 if(pasted)$('paste').setAttribute('aria-invalid','true');
}
 $('openWorkbook').onclick=()=>{if(!isBusy()&&!mappingBusy())$('workbookFile').click();};
 $('open').onclick=()=>{if(!isBusy()&&!mappingBusy()&&dataDefinitions[$('kind').value])$('file').click();};
 return {updateDataRows,updateDataApply,finishDataImport,dataImportError};
}
