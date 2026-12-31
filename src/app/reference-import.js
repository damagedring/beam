import {createWorkbookEditor} from './workbook-editor.js';
import {sourceFromRow} from '../domain/source-projection.js';
import { bindOrderConflicts, createOriginalOrderReturnSearch } from '../domain/original-order-return-candidates.js';
import { referenceConnected } from './reference-panel.js';
import { createWorkbookSource } from '../import/workbook.js';

export function createCombinedImportProgress({ $, isEnglish, noticeStrips, clock = () => performance.now() }) {
let beamRawProgressAt=-Infinity;
function beamRawStatus(phase,message='',showProgress=true,tone){
 const l=(ko,en)=>isEnglish()?en:ko, box=$('beamRawStatus'),p=$('beamRawProgress');
 beamRawProgressAt=-Infinity;box.hidden=!showProgress;box.dataset.phase=phase;
 $('beamRawMessage').textContent=message;$('beamRawCount').textContent='';
 p.setAttribute('aria-label',l('통합 RAW 불러오기','Import combined workbook'));
 p.hidden=!showProgress;
 p.removeAttribute('value');
 const announce=$('beamRawAnnounce');if(announce)announce.textContent=phase==='done'?message:'';
 if(phase==='done'){p.hidden=true;box.hidden=true;}
 if(message)noticeStrips.show(message,{key:'reference-import',scope:'ui',tone:tone??(phase==='error'?'error':phase==='cancelled'?'warning':'info'),announce:phase!=='done'});
}
function beamRawProgress(info){
 const now=clock();if($('beamRawStatus').dataset.phase!=='read'||now-beamRawProgressAt<140&&info.phase!=='sheet-complete')return;
 beamRawProgressAt=now;
 $('beamRawCount').textContent=Number(info.rowsProcessed||0).toLocaleString()+(isEnglish()?' rows read in current part':'행 읽음 · 현재 시트 기준');
}
 return { status:beamRawStatus, progress:beamRawProgress };
}

export function createReferenceFileRouter({ isBusy, isEnglish, importProfile, importWorkbook, notice, onOrigin=()=>{}, captureWork=()=>null, currentWork=()=>true }) {
return async (selection,{origin}={})=>{
 if(isBusy())return;
 const files=Array.from(selection??[]);
 if(!files.length)return;
 const profiles=files.filter(file=>/\.json$/iu.test(file.name));
 const workbooks=files.filter(file=>/\.xls[xm]$/iu.test(file.name));
 if(profiles.length+workbooks.length!==files.length){
  notice(isEnglish()?'Select a RAW workbook (.xlsx, .xlsm) or a profile (.json).':'RAW 엑셀(.xlsx, .xlsm)이나 프로필(.json)을 선택하세요.','warning');return;
 }
 if(profiles.length>1||workbooks.length>1){
  notice(isEnglish()?'Select up to one RAW workbook and one profile.':'RAW와 프로필은 각각 하나씩 선택해 주세요.','warning');return;
 }
 for(const file of files)onOrigin(file,origin);
 const [profile]=profiles,[workbook]=workbooks;
 if(!profile)return importWorkbook(workbook);
 if(!workbook)return importProfile(profile);
 const destination=captureWork(),pairedProfile=await importProfile(profile,{withWorkbook:true,workbookName:workbook.name});
 if(!pairedProfile)return;
 if(!currentWork(destination)){
  notice(isEnglish()?'Work changed. Select the files again.':'작업이 변경됐어요. 파일을 다시 선택해 주세요.','warning');return;
 }
 return importWorkbook(workbook,{pairedProfile});
};
}

export function attachReferenceImport({
 $,document,isEnglish,getState,isBusy,setBusy,currentReturnDecision,uiConfirm,closeSettings,Engine,MappingUI,MappingCore,PhoneOrderCore,PhoneOrderUI,
 readWorkbook,readSpreadsheet,prepareCartonReferences,cartonWorkspace,noticeStrips,notice,showImportNotice,localizeError=(value)=>value,
 closeReceiptList,closeStoreList,changed,draw,replaceData,updateDataRows,updateDataApply,finishDataImport,dataImportError,
 beamResetSelection,beamView,beamRender,openUtilityDialog,navigation,focusBeamInput,dataDefinitions,showImportProgress,refreshPhysicalReference,onWorkbookSettled=()=>{},
}){
 const l=(ko,en)=>isEnglish()?en:ko;
 function showAppliedWorkbook(file,mixed){
  const state=getState(),raw=state.data.raw;
  MappingUI.setActiveWorkbook(mixed?state.sources.raw:file.name,mixed?'mixed':MappingUI.referenceFileOrigin(file),()=>getState()===state&&state.data.raw===raw,mixed?null:file);
 }
 const captureWork=()=>({data:getState().data,batch:getState().currentBatch});
 const currentWork=destination=>getState().data===destination.data&&getState().currentBatch===destination.batch;
 function assertCurrent(destination){
  if(!currentWork(destination))throw Error(l('작업이 변경되었습니다. 다시 연결하세요.','Work changed. Connect the source again.'));
 }
 const {status:beamRawStatus,progress:beamRawProgress}=createCombinedImportProgress({$,isEnglish,noticeStrips});

// Reclassify only a positively identified live source; never replace an appended set or alter scan entries.
async function applyLiveChannelProfile(source,profile){
 const state=getState(),original=source.activeRaw;
 if(!original||state.data.raw!==original)return false;
 const getMapping=rows=>{const result=MappingCore.reconnectRows(profile,rows.slice(0,100));if(!result.ok)throw Error(result.reason);return result.mapping;};
 let parsed;
 if(source.file){
  parsed=(await readWorkbook(source.file,'raw',null,{
   selectSheets({sheets}){const matches=sheets.filter(x=>x.name===profile.sheetName);if(matches.length!==1)throw Error('저장한 Return ASN 시트를 찾지 못했어요.');return [{kind:'raw',sheetIndex:matches[0].index}];},
   selectColumns({rows}){return getMapping(rows);},
   // This is the same currently connected file; every normalized field
   // except returnChannel is compared before mutating the live source.
   confirmLongNumericOrderIdentifiers:()=>getState()===state&&state.data.raw===original
  })).raw;
 }else{
  const rows=Engine.parseDelimited(source.text);parsed=Engine.table('raw',rows,getMapping(rows));
 }
 if(getState()!==state||state.data.raw!==original)return false;
 // A pending edit to another field, or a changed workbook, may not piggyback on channel edits.
 if(parsed.length!==original.length||!original.every((row,i)=>{
  const previous=Object.keys(row).filter(k=>k!=='returnChannel'),next=Object.keys(parsed[i]).filter(k=>k!=='returnChannel');
  return previous.length===next.length&&previous.every(k=>Object.hasOwn(parsed[i],k)&&row[k]===parsed[i][k]);
 }))return false;
 const raw=original.map((row,i)=>{
  const next=parsed[i];if(Object.hasOwn(next,'returnChannel'))return sourceFromRow(next,row.returnChannel===next.returnChannel?row:{...row,returnChannel:next.returnChannel});
  if(!Object.hasOwn(row,'returnChannel'))return sourceFromRow(next,row);
  const {returnChannel,...rest}=row;return sourceFromRow(next,rest);
 });
 if(!raw.every((row,i)=>row===original[i])){
  const data={...state.data,raw};Engine.validateSession({...state,data});
  state.data=data;source.activeRaw=raw;PhoneOrderUI.rebindCategoryOnly(original);closeReceiptList();closeStoreList();changed();draw();
 }
 source.isCurrent=()=>getState()===state&&state.data.raw===source.activeRaw;
 return true;
}
async function prepareReferencePhones(parsed){
 const prepared={};
 if(parsed.raw?.phoneRecords?.length)prepared.returns=await PhoneOrderCore.build('returns',parsed.raw.phoneRecords,new Set(parsed.raw.map(r=>r.receipt)));
 const explicit=parsed.linkedOrders??parsed.phoneOrders;
 if(explicit){
  prepared.orders=await PhoneOrderCore.build('orders',explicit);
  if(parsed.orderConflicts)bindOrderConflicts(prepared.orders,parsed.orderConflicts);
 }
 const contacts=parsed.reverseContacts?.length?parsed.reverseContacts:parsed.raw?.phoneRecords;
 const orderRecords=parsed.linkedOrders??parsed.phoneOrders??parsed.reverseOrders;
 if(contacts?.length){
  const returns=contacts===parsed.raw.phoneRecords?prepared.returns:
   await PhoneOrderCore.build('returns',contacts,new Set(parsed.raw.map(r=>r.receipt)));
  const orders=prepared.orders??(orderRecords?.length?await PhoneOrderCore.build('orders',orderRecords):null);
  const search=createOriginalOrderReturnSearch(returns,orders,contacts,orderRecords);
  prepared.returns??=returns;
  if(orders)prepared.orders=orders;
  prepared.reverse={...search,phoneSearchToken:PhoneOrderCore.phoneSearchToken};
 }
 return prepared;
}
async function applyMappedResult(parsed,source,headerOnlyKinds=[],tx){
 const destination=captureWork();
 const prepared=await prepareReferencePhones(parsed);
 assertCurrent(destination);
 tx?.assertAuthority();
 if(tx?.admission&&parsed.raw?.length&&$('rawImportMode').value==='append'&&destination.data.raw.length){
  const previous=MappingUI.referenceAdmission(destination.data.raw);
  if(previous?.destination!==tx.admission.destination||previous?.identity?.revision!==tx.admission.identity.revision)
   throw Error(l('같은 조직 프로필 버전의 기준 자료만 추가할 수 있어요.','Append requires reference data from the same organization profile revision.'));
 }
 const next={};let count=0;
 for(const k of ['raw','sku','loc'])if(Object.hasOwn(parsed,k)){
  count++;if(parsed[k].length)next[k]=parsed[k];else if(!headerOnlyKinds.includes(k))throw Error(isEnglish()?'No usable data rows. Existing data and profiles retained.':'사용할 데이터 행이 없습니다. 기존 데이터와 프로필을 유지합니다.');
 }
 if(parsed.phoneOrders?.length)count++;if(!count)throw Error(isEnglish()?'No mapped data.':'연결한 데이터가 없습니다.');
 const result=Object.keys(next).length?replaceData(next,source):true;
 if(result!==false&&next.raw)MappingUI.admitReference(getState().data.raw,tx?.admission);
 if(result===false)throw Error(isEnglish()?'Data not applied. Profiles retained.':'데이터를 적용하지 않았습니다. 기존 프로필을 유지합니다.');
 if(Object.keys(prepared).length)PhoneOrderUI.commitPrepared(prepared);
 if(parsed.raw?.phoneRecords)delete parsed.raw.phoneRecords;
 updateDataRows();
 if(Object.keys(next).length&&navigation.isPhysical())refreshPhysicalReference();
 const applied=Object.keys(next).length>0||!!parsed.phoneOrders?.length;
 const precisionWarning=parsed.orderIdentifierRisk?l('긴 주문번호 확인 완료 · RAW 저장값 그대로 연결','Long order IDs verified · Stored RAW values connected'):'';
 const linkWarning=parsed.linkWarning?l('원주문 시트 연결을 확인하세요. 키가 없거나 값이 충돌하는 항목은 조회할 수 없습니다.','Check original order sheet links. Missing or conflicting keys cannot be matched.'):'';
 const warning=[linkWarning,typeof result==='string'?result:'',precisionWarning].filter(Boolean).join(' · ');
 return {applied,warning};
}
const headersOnly=()=>l('열 연결 저장 완료 · 기존 데이터 유지','Column mappings saved · Existing data kept');
function reportApplied({applied,warning}){
 showImportNotice(warning||(applied?referenceConnected(isEnglish()):headersOnly()),warning?'warning':'info');
}
function mappingBusyUI(value){setBusy(value);for(const id of ['paste','open','apply','dataEditorClose'])$(id).disabled=value;updateDataRows();updateDataApply();}
$('apply').onclick=async()=>{
 if(isBusy()||!$('paste').value.trim())return;const kind=$('kind').value,destination=captureWork();let tx;
 mappingBusyUI(true);
 try{
  const sourceText=$('paste').value,rows=Engine.parseDelimited(sourceText),preview=rows.slice(0,100);
  tx=await MappingUI.begin(kind,'paste');
  const mapping=await tx.hooks.selectColumns({kind,sheetName:'',rows:preview,rowNumbers:preview.map((_,i)=>i+1)});
  const records=Engine.table(kind,rows,mapping),headerOnly=!rows.slice(mapping.headerRow+1).some(r=>r.some(v=>String(v??'').trim()!==''));
  assertCurrent(destination);
  const result=await applyMappedResult({[kind]:records},isEnglish()?'Paste':'붙여넣기',headerOnly?[kind]:[],tx);tx.commit({text:sourceText,activeRaw:getState().data.raw===records?records:null});finishDataImport(kind);reportApplied(result);
 }catch(e){tx?.abort();dataImportError(e.message,true);}finally{mappingBusyUI(false);}
};
const editor=createWorkbookEditor({
 $,document,l,getState,isBusy,currentReturnDecision,uiConfirm,MappingUI,MappingCore,PhoneOrderUI,
 readWorkbook,readSpreadsheet,prepareCartonReferences,cartonWorkspace,Engine,prepareReferencePhones,
 replaceData,updateDataRows,navigation,refreshPhysicalReference,beamRender,localizeError,showImportNotice,
});
MappingUI.bindWorkbookEditor(editor);
let combinedWorkbookRequest=0;
async function runCombinedWorkbook(file,{retry=false,pairedProfile=null}={}){
 if(!file||isBusy())return;
 const request=++combinedWorkbookRequest,destination=captureWork();
 if(!await MappingUI.waitForProfileImport()){if(request===combinedWorkbookRequest)notice(l('프로필이 적용되지 않았어요. 프로필 확인 후 RAW를 다시 선택해 주세요.','The profile was not applied. Confirm it, then select the workbook again.'),'warning');return;}
 if(request!==combinedWorkbookRequest||isBusy()||!currentWork(destination))return;
 const reusable=$('rawImportMode').value!=='append';
 if(!reusable&&!MappingUI.organizationMode()&&destination.data.raw.length&&(pairedProfile||MappingUI.activeWorkbookUsesOtherProfile())){
  showImportNotice(l('현재 RAW와 다른 프로필로 오더를 추가할 수 없어요. 원래 프로필을 선택하거나 RAW 교체를 사용하세요.','Cannot append orders with a different profile. Choose the original profile or use Replace RAW.'),'warning');
  return;
 }
 if(retry&&!reusable){notice(l('오더 추가 모드에서는 파일을 다시 선택해 주세요.','In append mode, select the workbook again.'),'warning');return;}
 if(!pairedProfile)MappingUI.rememberWorkbook(file,reusable);
 let tx,workbookSource,phase='read',changeProfile=false,reviewConflict=false,connected=false;
 const keepPhysicalCount=navigation.isPhysical();
 mappingBusyUI(true);
 try{
  closeSettings();
  beamRawStatus('read',l('통합 RAW 읽는 중…','Reading combined workbook…'));
  // Give the main screen a paint opportunity before decompression or indexing.
  await new Promise(resolve=>setTimeout(resolve,0));
  tx=await MappingUI.begin(null,'file',{canChangeProfile:reusable&&!pairedProfile,autoProfile:true,pairedProfile,workbookFile:retry?null:file,onReview:(kind,waiting)=>{
   if(waiting)beamRawStatus('review',kind==='profile'?l('RAW에 사용할 프로필 선택 대기 중','Waiting for the workbook profile'):kind==='sheet'?l('시트 연결 확인 대기 중','Waiting for worksheet mapping'):kind==='precision'?l('긴 주문번호 원본 확인 대기 중','Waiting for order ID verification'):l('열 연결 확인 대기 중','Waiting for column mapping'),false);
   else beamRawStatus('read',l('통합 RAW 읽는 중…','Reading combined workbook…'));
  }});
  const reuseEdits=retry&&!tx.admission;
  workbookSource=editor.source(file,reuseEdits);
  const selected=new Map();
  let inferred;
  const parsed=await readWorkbook(file,null,beamRawProgress,{
   ...tx.hooks,
   async selectSheets(info){
    const choices=await tx.hooks.selectSheets(info);
    for(const {kind,sheetIndex} of choices)selected.set(kind,info.sheets[sheetIndex].name);
    return choices;
   },
   onInferredSheet:name=>{inferred=name;},
   inferOriginalOrders:!tx.admission&&reusable,
  },workbookSource);
  assertCurrent(destination);
  phase='apply';
  tx.prepareProfile(file,!!parsed.raw?.length);
  beamRawStatus('apply',l('기준 자료 적용 중…','Applying reference data…'));
  await new Promise(resolve=>setTimeout(resolve,0));
  assertCurrent(destination);
  const {applied,warning}=await applyMappedResult(parsed,file.name,parsed.headerOnlyKinds||[],tx);
  tx.commit({file,activeRaw:getState().data.raw===parsed.raw?parsed.raw:null});
  const rawChanged=destination.data.raw!==getState().data.raw;
  const mixed=!reusable&&rawChanged&&destination.data.raw.length>0;
  if(rawChanged)showAppliedWorkbook(file,mixed);
  if(pairedProfile)MappingUI.rememberWorkbook(file,reusable);
  const cartonContext=cartonWorkspace.connectionContext(),cartonDestination=captureWork();
  const canonical=tx.admission;
  const cartonProfile=MappingUI.cartonProfile();
  const cartons=await prepareCartonReferences(file,canonical?tx.cartonMappings:cartonProfile.mappings,readSpreadsheet,{
   Engine,language:isEnglish()?'en':'ko',productCatalog:cartonDestination.data.sku,assignedSheets:new Set([...selected.values(),inferred]),workbookSource,canonical:!!canonical,
  });
  if(cartons.results.inventory?.status==='ready')await cartonWorkspace.flushInventoryReference();
  tx.assertAuthority();
  const profileChanged=!canonical&&!cartonProfile.current();
  const current=!profileChanged&&currentWork(cartonDestination);
  const retained=current?cartonWorkspace.applyCombined({...cartons,admission:canonical},cartonContext):Object.keys(cartons.results);
  if(!canonical&&current){
   for(const [kind,result] of Object.entries(cartons.results)){
    if(result.status==='ready'&&!retained.includes(kind)&&result.savedMapping)
     MappingUI.saveCartonMapping(cartonProfile.id,kind,result.savedMapping);
   }
  }
  if(profileChanged||retained.includes('outbound')&&cartons.results.outbound?.status==='ready'){MappingUI.offerWorkbookRetry();MappingUI.refresh();}
  const retainedNames=retained.map(kind=>kind==='outbound'?l('출고','Outbound'):l('재고','Inventory')).join(' / ');
  const partial=retainedNames?l(retainedNames+'는 이전 기준 데이터를 사용해요.',retainedNames+' still uses its previous reference data.'):'';
  const detail=profileChanged?l('출고·재고 연결이 변경됐어요. RAW를 다시 연결하세요.','Carton mappings changed. Reconnect the workbook.'):partial||warning;
  connected=applied||Object.entries(cartons.results).some(([kind,result])=>result.status==='ready'&&!retained.includes(kind));
  if(connected&&!rawChanged&&!retained.length&&!getState().data.raw.length)showAppliedWorkbook(file,false);
  if(connected&&reusable&&!canonical&&current&&rawChanged&&parsed.raw?.length)
   editor.connect({file,selected,inferred,cartons,retained,retry:reuseEdits,parsed});
  if(connected&&!keepPhysicalCount){
   if($('beamFindFold'))beamResetSelection();
   beamView(true,false);
  }
  beamRawStatus('done',detail||(connected?referenceConnected(isEnglish()):headersOnly()),false,detail?'warning':'info');
 }catch(error){
  tx?.abort();
  changeProfile=error.changeProfile===true;
  if(changeProfile){MappingUI.offerWorkbookRetry();beamRawStatus('done');return;}
  reviewConflict=error.code==='RETURN-REFERENCE-CONFLICT'&&!MappingUI.organizationMode();
  if(reviewConflict)MappingUI.reportReferenceConflict(file,tx.profileName(),reusable&&!pairedProfile);
  const cancelled=error.name==='AbortError';
  const code=cancelled?'MAP-CANCEL':phase==='apply'?'RAW-APPLY':'RAW-READ';
  const detail=reviewConflict?l(' · 작업 기록은 지우지 말고 이 RAW와 프로필 조합을 확인해 주세요.',' Keep your work records and check the RAW and profile pairing.'):'';
  beamRawStatus(cancelled?'cancelled':'error','['+code+'] '+localizeError(error.message,[file.name])+detail,false);
 }finally{
  workbookSource?.dispose();
  mappingBusyUI(false);beamRender();
  if(changeProfile||reviewConflict){
   $('dataProfileDetails').open=true;openUtilityDialog('dataDialog','dataLauncher','openWorkbook');
   await onWorkbookSettled(false);return;
  }
  await onWorkbookSettled(connected);
  const focused=document.activeElement;
  if(!focused||focused===document.body||focused===$('dataLauncher')||focused===$('fileMenuButton')){
   if(keepPhysicalCount&&navigation.isPhysical()&&!$('physicalScan').disabled)focusBeamInput('physicalScan');
   else if(!navigation.isPhysical()&&!navigation.isInspection())focusBeamInput('beamQuery');
  }
 }
}
const importReferenceFiles=createReferenceFileRouter({
 isBusy:()=>isBusy()||MappingUI.isBusy(),isEnglish,notice,onOrigin:MappingUI.rememberFileOrigin,captureWork,currentWork,importProfile:MappingUI.importProfile,importWorkbook:runCombinedWorkbook,
});
$('workbookFile').onchange=e=>{
 const files=Array.from(e.target.files);e.target.value='';return importReferenceFiles(files);
};
$('file').onchange=async e=>{
 const file=e.target.files[0],kind=$('kind').value;if(!file||isBusy()||!dataDefinitions[kind])return;const destination=captureWork();let tx;mappingBusyUI(true);
 try{tx=await MappingUI.begin(kind,'file',{autoProfile:kind==='raw'});const parsed=await readWorkbook(file,kind,showImportProgress,tx.hooks);assertCurrent(destination);tx.prepareProfile(file,!!parsed.raw?.length);const result=await applyMappedResult(parsed,file.name,parsed.headerOnlyKinds||[],tx);tx.commit({file,activeRaw:getState().data.raw===parsed.raw?parsed.raw:null});if(kind==='raw'&&destination.data.raw!==getState().data.raw){
   const replace=$('rawImportMode').value==='replace';
   showAppliedWorkbook(file,!replace&&destination.data.raw.length>0);
   if(replace&&!tx.admission&&parsed.raw.length){
    MappingUI.rememberWorkbook(file,true);
    editor.connect({file,parsed,standalone:true});
   }
  }
  finishDataImport(kind,false);reportApplied(result);}
 catch(error){tx?.abort();dataImportError(error.message);}finally{e.target.value='';mappingBusyUI(false);}
};
 return {applyLiveChannelProfile,prepareReferencePhones,runCombinedWorkbook,importReferenceFiles};
}
