import {legacyReturnWorkbookRowLimit} from '../../domain/legacy-return-limits.js';
import {legacyReturnProfileMaxBytes,readLegacyReturnProfile,writeLegacyReturnProfile} from '../../import/legacy-return-profile.js';
import {MappingCore} from '../../import/mapping/profiles.js';
import {createIndexedRecoveryStore} from '../../platform/indexed-recovery.js';
import {referenceGradesText,validLegacyReference} from './physical-legacy-comparison.js';
import {legacyReturnHeaderChoices,readLegacyReturnStores} from '../../import/legacy-return-stores.js';

export function bindPhysicalStoreGate({$,l,node,notices,changed,allowAnonymous,getReferenceHeaders,live}){
 const file=$('physicalSetupReference'),worker=$('physicalSetupWorker'),overview=$('physicalSetupPlanned');
 const orderSelect=$('physicalSetupOrder'),orderLabel=$('physicalSetupOrderLabel');
 let choiceStore='',chosenOrder='',previousOptions='';
 const cache=createIndexedRecoveryStore(undefined,'beam-blind-reference-catalog');
 let mode=false, version=0, admission=0, stores=[], key=null, keyScope=null, pending=false, failure=false, continuedFolder=null;
 const norm=s=>s.normalize('NFKC').trim().toLocaleLowerCase('ko');
 const matches=name=>stores.filter(item=>item.store===name);
 const record=name=>matches(name).find(item=>!item.orderId||item.orderId===chosenOrder);
 const names=()=>[...new Set(stores.map(item=>item.store))];
 const selectedReference=item=>item?.orderId?{...item.reference,order:{id:item.orderId,grade:item.grade}}:item?.reference;
 function resetOrder(){choiceStore='';chosenOrder='';previousOptions='';orderSelect.replaceChildren();}
 orderSelect.onchange=()=>{chosenOrder=orderSelect.value;++admission;changed();};
 function showOrders(name){
  if(choiceStore!==name){choiceStore=name;chosenOrder='';}
  const options=matches(name).filter(item=>item.orderId);
  orderLabel.hidden=!options.length;
  const signature=JSON.stringify(options.map(({orderId,grade})=>[orderId,grade]));
  if(previousOptions!==signature){
   const placeholder=node('option',l('등급 오더 선택','Choose a grade order'));placeholder.value='';
   orderSelect.replaceChildren(placeholder,...options.map(({orderId,grade})=>{
    const option=node('option',grade+' · '+orderId);option.value=orderId;return option;
   }));
   previousOptions=signature;
  }
  if(!options.some(item=>item.orderId===chosenOrder))chosenOrder=options.length===1?options[0].orderId:'';
  orderSelect.value=chosenOrder;
 }
 const manual=$('physicalSetupManual'),headerOptions=$('physicalSetupHeaderOptions'),applyMapping=$('physicalSetupApplyMapping');
 const fields=$('physicalSetupManualFields'),mapStatus=$('physicalSetupMapStatus');
 const mappings=Object.fromEntries(['seller','sku','qty','name','barcode','grade','order'].map(key=>[key,$('physicalSetupMap'+key[0].toUpperCase()+key.slice(1))]));
 const profileFile=$('physicalSetupProfileFile'), profileExport=$('physicalSetupProfileExport');
 const profileStatus=$('physicalSetupProfileStatus'), profilePanel=$('physicalSetupProfile');
 let headerChoices=[],inspectedFile=null,mapGeneration=0,profileGeneration=0,exportedMapping=null;
 const clearProfileExport=()=>{exportedMapping=null;profileExport.disabled=true;};
 const profileMessage=(ko,en)=>{profileStatus.textContent=l(ko,en);};
 profileExport.onclick=()=>{
  if(!exportedMapping||failure||pending)return;
  const url=URL.createObjectURL(new Blob([exportedMapping],{type:'application/json'}));
  const link=node('a');link.href=url;link.download='Beam-Blind-Columns.beam-profile.json';
  profilePanel.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 };
 profileFile.onchange=async()=>{
  const selected=profileFile.files[0], source=file.files[0], token=++profileGeneration;
  profileFile.value='';
  if(!selected||!source)return;
  profileMessage('프로필을 확인하고 있어요…','Checking the profile…');
  let headers=null;
  try{if(selected.size<=legacyReturnProfileMaxBytes)headers=readLegacyReturnProfile(await selected.text());}catch{/* Read failure leaves the current workbook untouched. */}
  if(token!==profileGeneration||file.files[0]!==source||!mode||!live())return;
  if(!headers){profileMessage('블라인드 검수용 열 연결 프로필을 선택해 주세요.','Choose a Blind inspection column profile.');return;}
  const display=Object.values(headers).map(MappingCore.comparableHeader);
  if(!headerChoices.some(({names})=>display.every(title=>names.some(value=>MappingCore.comparableHeader(value)===title)))){
   profileMessage('이 엑셀에 프로필의 열 제목이 모두 있지 않아요. 엑셀이나 열 연결을 확인해 주세요.','This workbook does not have every column in the profile. Check the workbook or map its columns.');return;
  }
  profileMessage('프로필의 열 연결을 적용하고 있어요…','Applying the profile’s column mapping…');
  const selectedHeader=headerChoices.findIndex(({names})=>display.every(title=>names.some(value=>MappingCore.comparableHeader(value)===title)));
  headerOptions.value=String(selectedHeader);showMapping();
  for(const [role,select] of Object.entries(mappings)){
   select.value=Array.from(select.options).find(({value})=>headers[role]&&MappingCore.comparableHeader(value)===MappingCore.comparableHeader(headers[role]))?.value??'';
  }
  await applyColumns();
 };
 function fieldValues(){return Object.fromEntries(Object.entries(mappings).map(([key,select])=>[key,select.value]));}
 function validateMapping(){
  const {seller,sku,qty,...optional}=fieldValues(),values=[seller,sku,qty,...Object.values(optional).filter(Boolean)];
  applyMapping.disabled=pending||!seller||!sku||!qty||new Set(values).size!==values.length;
 }
 function resetMapping(){
  ++mapGeneration;++profileGeneration;inspectedFile=null;headerChoices=[];manual.open=false;
  profilePanel.open=false;profileFile.value='';profileFile.disabled=false;profileStatus.textContent='';clearProfileExport();
  fields.hidden=true;headerOptions.replaceChildren();applyMapping.disabled=true;mapStatus.textContent='';
 }
 function showMapping(){
  const row=headerChoices[Number(headerOptions.value)];
  const profile=getReferenceHeaders();
  for(const [key,select] of Object.entries(mappings)){
   const empty=node('option',l('선택 안 함','Not mapped'));empty.value='';
   select.replaceChildren(empty,...(row?.names??[]).map(value=>{const item=node('option',value);item.value=value;return item;}));
   if(row?.names.includes(profile?.[key]))select.value=profile[key];
  }
  validateMapping();
 }
 function flagMappingChanges(){
  ++profileGeneration;clearProfileExport();profileStatus.textContent='';
 }
 headerOptions.onchange=()=>{flagMappingChanges();showMapping();};
 for(const select of Object.values(mappings))select.onchange=()=>{flagMappingChanges();validateMapping();};
 manual.ontoggle=async()=>{
  const source=file.files[0];
  if(!manual.open||!source||source===inspectedFile)return;
  const token=++mapGeneration;
  fields.hidden=true;applyMapping.disabled=true;
  mapStatus.textContent=l('열 제목을 읽고 있어요…','Reading column headings…');
  try{
   const list=await legacyReturnHeaderChoices(source);
   if(token!==mapGeneration||source!==file.files[0]||!live())return;
   if(!list.length)throw Error('No headings.');
   inspectedFile=source;headerChoices=list;
   headerOptions.replaceChildren(...list.map(({row,names},i)=>{
    const option=node('option',row+l('행 · ',' · ')+names.slice(0,4).join(' / '));option.value=String(i);return option;
   }));
   fields.hidden=false;mapStatus.textContent='';showMapping();
  }catch(problem){
   if(token!==mapGeneration||source!==file.files[0]||!live())return;
   mapStatus.textContent=problem?.name==='LinkedOrderMismatch'
    ?l('요약 링크가 있는 파일은 오더와 상세 열을 먼저 자동으로 확인해요.','Linked orders must use the automatic detail check.')
    :l('선택할 수 있는 열 제목을 찾지 못했어요.','Could not find column headings to choose from.');
  }
 };
 function applyColumns(){
  validateMapping();if(applyMapping.disabled)return;
  const {sheet,row}=headerChoices[Number(headerOptions.value)]??{};
  if(!sheet||!Number.isSafeInteger(row))return;
  ++profileGeneration;return loadReference({manual:true,...fieldValues()},{sheet,row});
 }
 applyMapping.onclick=()=>{profileStatus.textContent='';void applyColumns();};
 function render(name){
  $('physicalNewSetup').hidden=!mode;
  if(!mode)return;
  const identity=$('physicalSetupIdentity'),workerName=worker.value.trim();
  $('physicalReturnsTitle').textContent=l('어느 매장을 검수할까요?','Which store are you inspecting?');
  identity.hidden=!workerName;
  identity.textContent=workerName?l('작업자 ','Operator: ')+workerName+l(' · ASN 없는 반품',' · Returns without ASN'):'';
  worker.closest('label').hidden=allowAnonymous();
  const waiting=!allowAnonymous()&&!worker.value.trim();
  file.closest('label').hidden=waiting;
  $('physicalSetupClearReference').hidden=waiting||!file.files[0];
  manual.hidden=waiting||!file.files[0];
  showOrders(waiting?'':name);
  const ref=record(name)?.reference;
  overview.replaceChildren();
  if(ref){
   const all=ref.rows.every(row=>row.checked!==null);
   const sum=ref.rows.reduce((n,row)=>n+(row.checked??0),0);
   const head=node('div'),total=node('strong',sum.toLocaleString()+' EA');
   head.className='physical-plan-title';
   head.append(node('b',name+' '+l('예정수량','expected units')),total);overview.append(head);
   if(!all)overview.append(node('small',l('확인된 수량만 합산 · 일부 확인 불가','Only known quantities counted; some are unavailable')));
   if(ref.rows.some(row=>row.gradeRows))overview.append(node('small',l('엑셀 등급은 대조용이에요. 실물 등급은 검수에서 선택해 주세요.','Excel grades are reference only. Choose physical grades during inspection.')));
   const dl=node('dl');
   for(const row of ref.rows.slice(0,8)){
    const line=node('div');
    const item=node('dt');
    if(row.name)item.append(node('span',row.name),node('small',row.sku));else item.textContent=row.sku;
    if(row.gradeRows)item.append(node('small',referenceGradesText(row.gradeRows,l)));
    line.append(item,node('dd',row.checked===null?l('확인 불가','Unknown'):row.checked+' EA'));dl.append(line);
   }
   overview.append(dl);
   if(ref.rows.length>8)overview.append(node('small',l('외 ','Plus ')+(ref.rows.length-8)+l('개 SKU',' SKUs')));
   const tracking=$('physicalWaybill');
   tracking.required=false;
  }
  overview.hidden=!ref;
  $('physicalWaybill').required=false;
  $('physicalStart').disabled=pending||failure||(!allowAnonymous()&&!worker.value.trim())||(!!name&&stores.length>0&&!ref);
 }
 function enable(on,{keep=false,folder=null}={}){
  ++admission;resetOrder();resetMapping();
  if(!keep){++version;stores=[];key=null;keyScope=null;pending=false;failure=false;file.value='';worker.value='';}
  mode=on;continuedFolder=folder;
  $('physicalReturns').toggleAttribute('data-field-setup',on);
  $('physicalReturnsTitle').textContent=on?l('어느 매장을 검수할까요?','Which store are you inspecting?'):l('실물 기준 반품 검수','Physical return count');
  $('physicalOptionalWaybillLabel').hidden=!on;
  $('physicalOptionalWaybill').checked=false;
  $('physicalWaybill').closest('.physical-waybill-field').hidden=on;
  $('physicalWaybill').required=!on;
  $('physicalStart').disabled=false;
  $('physicalSetupStatus').textContent='';
 }
 worker.oninput=()=>{++admission;changed();};
 file.onchange=()=>{resetMapping();return loadReference();};
 function rowIssue({issue,row,role,sheet,cell,identityCells,prior}){
  const labels={store:l('매장','Store'),sku:'SKU',qty:l('확인수량','Checked quantity'),barcode:l('바코드','Barcode'),name:l('제품명','Product name'),grade:l('엑셀 등급','Excel grade'),order:l('오더 번호','Order number')};
  const context=l('엑셀 '+row+'행: ','Excel row '+row+': ');
  if(issue==='earlier')return context+l('선택한 제목 위에도 매장·SKU·수량이 있어요. 실제 열 제목 행을 선택해 주세요.','There are store, SKU and quantity cells above the selected heading. Choose the actual header row.');
  const address=sheet&&cell?' ('+sheet+'!'+cell+')':'';
  const pair=([store,sku]=[])=>[store,sku].filter(Boolean).join(' / ');
  const comparison=sheet&&prior?l(' '+sheet+' 시트의 '+pair(identityCells)+' ↔ '+pair(prior.identityCells)+' ('+prior.n+'행).',' '+sheet+': '+pair(identityCells)+' ↔ '+pair(prior.identityCells)+' (row '+prior.n+').'):'';
  if(issue==='order-grade')return context+l('오더 번호와 엑셀 등급 열을 둘 다 연결해 주세요.','Map both the order number and Excel grade columns.');
  if(issue==='order-grade-mismatch')return context+l('같은 매장·오더 번호에 서로 다른 등급이 있어요.','This store and order number have conflicting grades.');
  if(issue==='duplicate'&&role==='order')return context+l('같은 매장·오더에 동일한 SKU가 두 번 있어요.','The same SKU appears twice in this store and order.')+comparison;
  if(issue==='duplicate'&&role==='grade')return context+l('같은 매장·SKU의 등급이 비었거나 앞선 행과 같아요. 원본에서 등급을 확인해 주세요.','The grade is blank or repeats for this store and SKU. Check the source grades.')+comparison;
  if(issue==='duplicate')return context+l('앞선 행과 매장·SKU가 같아요. 빔이 읽은 열을 확인해 주세요.','This store and SKU repeat an earlier row. Check which columns Beam read.')+comparison;
  if(issue==='missing')return context+l(labels[role]+' 값이 비어 있어요.',labels[role]+' is blank.')+address;
  if(issue==='merged')return context+l('병합된 확인수량 셀은 대조할 수 없어요.','Merged checked quantity cells cannot be compared.');
  if(issue==='formula')return context+l(labels[role]+' 셀에 수식이 있어요. 값으로 바꿔 연결해 주세요.','The '+labels[role]+' cell contains a formula. Paste its value, then reconnect.')+address;
  if(role==='qty'&&issue==='number-format')return context+l('확인수량의 표시 형식을 읽을 수 없어요. 이 열이 수량 열인지 확인해 주세요.','The checked quantity uses an unsupported display format. Confirm that this is the quantity column.')+address;
  if(role==='qty'&&issue==='cell-type')return context+l('확인수량 셀을 숫자로 읽을 수 없어요. 날짜나 오류값이 들어 있는지 확인해 주세요.','The checked quantity cell is not a numeric value. Check for dates or cell errors.')+address;
  if(issue==='number-format')return context+l(labels[role]+'의 표시 형식을 읽을 수 없어요.',labels[role]+' uses an unsupported display format.')+address;
  if(issue==='cell-type')return context+l(labels[role]+' 셀의 값 유형을 읽을 수 없어요.',labels[role]+' uses an unsupported cell type.')+address;
  if(role==='qty')return context+l('확인수량 값 자체를 0 이상의 정수로 읽을 수 없어요.','The checked quantity value is not a non-negative whole number.')+address;
  return context+l(labels[role]+' 값을 읽을 수 없어요. 연결한 열과 셀 값을 확인해 주세요.',labels[role]+' could not be read. Check the mapped column and the cell value.')+address;
 }
 async function loadReference(override,selection){
  const token=++version;++admission;
  stores=[];key=null;keyScope=null;failure=false;resetOrder();clearProfileExport();
  const chosen=file.files[0];pending=!!chosen;profileFile.disabled=pending;validateMapping();
  const status=$('physicalSetupStatus');
  status.textContent=chosen?l('엑셀에서 매장별 예정수량을 읽고 있어요…','Reading planned units by store…'):'';
  changed(true);
  if(!chosen)return;
  try{
   const profile=override??getReferenceHeaders();
   const parsed=await readLegacyReturnStores(chosen,undefined,profile,selection);
   if(!override&&profile!==getReferenceHeaders())throw Error('Active profile changed.');
   if(token!==version||!mode||!live())return;
   stores=parsed;
   if(override){
    const {manual:_manual,...mapped}=override;
    exportedMapping=writeLegacyReturnProfile(mapped);profileExport.disabled=!exportedMapping;
    profileMessage('열 연결이 적용됐어요. 프로필에는 엑셀 데이터가 들어가지 않아요.','Mapping applied. The profile does not include workbook data.');
   }
   status.textContent=l('기준 엑셀 연결됨 · 매장 ','Reference workbook attached · Stores: ')+names().length;
  }catch(problem){
   if(token!==version||!mode||!live())return;
   failure=true;
   if(override)profileMessage('이 엑셀에 열 연결을 적용하지 못했어요.','Could not apply the column mapping to this workbook.');
   const max=legacyReturnWorkbookRowLimit.toLocaleString('en-US');
   status.textContent=problem?.name==='LegacyReturnWorkbookRowLimit'
    ?l('기준 엑셀은 품목 '+max+'행까지 연결할 수 있어요. 매장 단위로 자료를 나눠 주세요.','The reference workbook supports up to '+max+' item rows. Split the workbook by store.')
    :problem?.name==='LinkedOrderMismatch'
    ?l('요약의 오더·매장·등급이 연결된 상세와 맞지 않아요. 기준 엑셀을 확인해 주세요.','The summary order, store or grade does not match its linked detail. Check the workbook.')
    :problem?.name==='LegacyReturnRow'
    ?rowIssue(problem)
    :override
    ?l('직접 연결한 열을 적용하지 못했어요. 선택한 제목 행 또는 엑셀 형식을 확인해 주세요.','Could not apply the mapped columns. Check the selected heading row or workbook format.')
    :l('엑셀에서 매장·SKU·확인수량을 확실히 읽지 못했어요. 엑셀 열을 직접 연결하거나 다른 파일을 선택해 주세요.','Could not identify stores, SKUs and checked quantities. Map the columns or choose another workbook.');
  }finally{
   if(token===version&&mode&&live()){pending=false;profileFile.disabled=false;validateMapping();changed(true);}
  }
 }
 $('physicalOptionalWaybill').onchange=()=>{
  const tracking=$('physicalWaybill'),enabled=$('physicalOptionalWaybill').checked;
  tracking.closest('.physical-waybill-field').hidden=!enabled;
  if(enabled)tracking.focus({preventScroll:true});else tracking.value='';
 };
 $('physicalSetupClearReference').onclick=()=>{file.value='';void file.onchange();};
 return {
  enable,render,record,generation:()=>admission,isNew:()=>mode,needsWorker:()=>mode&&!allowAnonymous()&&!worker.value.trim(),folder:()=>continuedFolder,hasReference:()=>stores.length>0,
  known:names,
  select(query){const key=norm(query);return names().filter(name=>norm(name).includes(key));},
  async retain(scope) {
   if(!stores.length)return null;
   if(key)return keyScope===scope?key:null;
   const captured=stores,token=version,next=globalThis.crypto.randomUUID();
   const result=await cache.write({key:next,revision:1,scope,stores:captured},null);
   if(!result||version!==token||stores!==captured)return null;
   key=next;keyScope=scope;
   return key;
  },
  async recover(record,scope,current=()=>true) {
   const prior=record.referenceKey?await cache.read(record.referenceKey):null;
   if(!current())return false;
   enable(true);
   worker.value=record.operatorName??'';
   if(!record.referenceKey)return true;
   const saved=Array.isArray(prior?.stores)?prior.stores.find(item=>item?.store===record.store&&item.orderId===record.legacyReference?.order?.id):null;
   if(prior?.scope!==scope||!Array.isArray(prior.stores)||prior.stores.length>legacyReturnWorkbookRowLimit||
     !prior.stores.every(item=>item&&typeof item.store==='string'&&item.store.length>0&&validLegacyReference(selectedReference(item)))||
     JSON.stringify(selectedReference(saved))!==JSON.stringify(record.legacyReference))return false;
   key=record.referenceKey;keyScope=scope;stores=prior.stores;
   $('physicalSetupStatus').textContent=l('저장된 엑셀 기준 · 매장 ','Saved workbook reference · Stores: ')+names().length;
   return true;
  },
  admit(store){
   const name=worker.value.trim();
   if(pending){notices(l('기준 엑셀을 읽고 있어요. 잠시 기다려 주세요.','Reading the workbook. Wait a moment.'));return null;}
   if(failure){notices(l('기준 엑셀 연결을 먼저 확인해 주세요.','Check the reference workbook first.'));return null;}
   if(!store||stores.length&&!record(store)){
    notices(!orderLabel.hidden?l('검수할 등급 오더를 선택해 주세요.','Choose the grade order to inspect.'):
      l('기준이 연결된 매장을 선택해 주세요.','Choose a store with reference data.'));
    if(!orderLabel.hidden)orderSelect.focus();
    return null;
   }
   if(!allowAnonymous()&&!name){notices(l('작업자 이름을 입력해 주세요.','Enter your name.'));worker.focus();return null;}
   if((name&&!name.isWellFormed())||/[\u0000-\u001f\u007f]/u.test(name)){
    notices(l('작업자 이름에 읽을 수 없는 문자가 있어요. 이름을 다시 입력해 주세요.','Re-enter the operator name without unsupported control characters.'));
    worker.focus();return null;
   }
   const selected=record(store);
   return {...(name?{operatorName:name}:{}),...(selected?{legacyReference:selectedReference(selected),...(selected.codes?.length?{legacyCodes:selected.codes}:{})}:{})};
  }
 };
}
