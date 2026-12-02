import { attachProfileShelf } from './profile-shelf.js';

export function createMappingUI({
 document, storage, performance, isEnglish, isImportBusy,
 MappingCore, returnChannelExact, returnChannelKey, returnChannelValues,
 returnChannelFormText, returnChannelFormValues, returnChannelInputLimit,
 defaultInspectionWorkspace, cartonProfiles, validateCartonMappings,
 returnReportFields, validateReturnReportProfile, dispatchFields,
 validateDispatchProfile, validateLabelPapers, locationTypeKey,
 Engine, readWorkbook, applyLiveChannelProfile, runCombinedWorkbook,
 uiConfirm, download, draw, readRawSource=()=>null,
}) {
 const KEY='logistics-local-mapping-v1',kinds=['raw','sku','loc','phoneOrders'];
 // Mapping profiles are local operator inputs, not bundled warehouse presets.
 function validateLocationRules(r){
  if(r===undefined)return {eligibleTypes:[],zoneSeparator:''};
  if(!r||typeof r!=='object'||!Array.isArray(r.eligibleTypes)||r.eligibleTypes.length>100||
   r.eligibleTypes.some(v=>typeof v!=='string'||!v.trim()||v.length>128||/[\r\n]/u.test(v))||
   typeof r.zoneSeparator!=='string'||(r.zoneSeparator&&!/^[-/._:]$/.test(r.zoneSeparator)))throw Error('Invalid location rules');
  return {eligibleTypes:[...new Set(r.eligibleTypes.map(locationTypeKey))],zoneSeparator:r.zoneSeparator};
 }
 function locationRules(){return db.profiles[db.active]?.locationRules||{eligibleTypes:[],zoneSeparator:''};}
 async function editLocationRules(){
  if(busy)return;
  const active=db.active,before=locationRules();
  try{
   const value=await modal(t('위치 표시 규칙','Location display rules'),body=>{
    const typeLabel=node('label',t('피킹에 사용할 위치 유형 (한 줄에 하나)','Eligible picking location types (one per line)'));
    const input=node('textarea',undefined,{value:before.eligibleTypes.join('\n'),rows:4});typeLabel.append(input);
    const zoneLabel=node('label',t('Zone 열이 없을 때의 구분자 (선택)','Optional separator if no zone is mapped'));
    const sep=node('select');for(const v of ['','-','/','.','_',':'])option(sep,v,v||t('사용 안 함','None'));sep.value=before.zoneSeparator;zoneLabel.append(sep);
    body.append(typeLabel,zoneLabel,node('p',t('지정한 유형만 표시합니다. 비워두면 피킹 위치를 표시하지 않습니다. Zone 열이 연결되어 있으면 그 값을 우선합니다.','Only explicitly selected types are shown. Leave blank to hide picking locations. A mapped zone takes priority.'),{className:'small'}));
    return ()=>validateLocationRules({eligibleTypes:input.value.split(/\r?\n/u).map(v=>v.trim()).filter(Boolean),zoneSeparator:sep.value});
   },t('저장','Save'));
   if(db.active!==active)return;
   const next=copy(db);next.profiles[active].locationRules=value;persist(next);draw();
  }catch(e){if(e.name!=='AbortError'){storageNote=e.message;refresh();}}
 }
 function labelPapers(){return db.profiles[db.active]?.labelPapers||[];}
 async function editLabelPapers(){
  if(busy)return;
  const active=db.active;
  try{
   const papers=await modal(t('라벨 용지','Label paper'),body=>{
    body.append(node('p',t('A4는 항상 쓸 수 있어요. 라벨지 한 장의 가로·세로를 mm로 등록하세요.','A4 is always available. Add the width and height of one label in mm.'),{className:'small'}));
    const list=node('div'),add=node('button',t('+ 용지 추가','+ Add paper'),{type:'button'});
    const append=(paper={})=>{
     if(list.childElementCount>=12)return;
     const row=node('div',undefined,{className:'product-label-paper-row'});
     const field=(caption,config)=>{const holder=node('label',caption),input=node('input',undefined,config);holder.append(input);row.append(holder);return input;};
     const n=field(t('이름','Name'),{value:paper.name||'',maxLength:48});
     field(t('가로 mm','Width mm'),{type:'number',min:25,max:500,step:0.1,value:paper.width||''});
     field(t('세로 mm','Height mm'),{type:'number',min:25,max:500,step:0.1,value:paper.height||''});
     const del=node('button',t('삭제','Remove'),{type:'button'});del.onclick=()=>{row.remove();add.disabled=false;add.focus();};
     row.append(del);list.append(row);add.disabled=list.childElementCount>=12;return n;
    };
    labelPapers().forEach(append);add.onclick=()=>append()?.focus();body.append(list,add);
    return ()=>validateLabelPapers([...list.children].map(row=>{const [name,width,height]=row.querySelectorAll('input');return {name:name.value,width:Number(width.value),height:Number(height.value)};}));
   },t('저장','Save'));
   if(db.active!==active)return;
   const next=copy(db);next.profiles[active].labelPapers=papers;persist(next);refresh();
  }catch(e){if(e.name!=='AbortError'){storageNote=e.message;refresh();}}
 }
 function returnReportProfile(){return validateReturnReportProfile(db.profiles[db.active]?.returnReport);}
 async function editReturnReportProfile(){
  if(busy)return;
  const active=db.active,previous=returnReportProfile();
  try{
   const value=await modal(t('반품 보고 메시지','Return report message'),body=>{
    const labels={orderIds:t('내부·외부 주문 ID','Internal and external order IDs'),sku:'SKU',brand:t('브랜드','Brand')};
    const options=node('div',undefined,{className:'dispatch-profile-options'});
    const controls=returnReportFields.map(field=>{
     const label=node('label'),input=node('input',undefined,{type:'checkbox',checked:previous.fields.includes(field)});
     label.append(input,node('span',labels[field]));options.append(label);return [field,input];
    });
    body.append(node('p',t('복사할 보고 메시지에 추가할 항목을 고르세요.','Choose which details to add to the copied message.'),{className:'small'}),options);
    return ()=>validateReturnReportProfile({fields:controls.filter(([,input])=>input.checked).map(([field])=>field)});
   },t('저장','Save'));
   if(db.active!==active)return;
   const next=copy(db);next.profiles[active].returnReport=value;persist(next);
  }catch(e){if(e.name!=='AbortError'){storageNote=e.message;refresh();}}
 }
 function dispatchProfile(){return {id:db.active,...validateDispatchProfile(db.profiles[db.active]?.dispatchProfile)};}
 function cartonProfile(workspaceId=defaultInspectionWorkspace){
  if(workspaceId!==defaultInspectionWorkspace)return {id:db.active,mappings:cartonProfiles.mappings(workspaceId,db.active)};
  const current=db.profiles[db.active];
  const legacy=dispatchProfile().mapping;
  return {id:db.active,mappings:{...(legacy?{outbound:legacy}:{}),...current?.cartonMappings}};
 }
 function saveCartonMapping(active,mode,mapping,workspaceId=defaultInspectionWorkspace){
  if(db.active!==active||busy)return;
  if(workspaceId!==defaultInspectionWorkspace){cartonProfiles.save(workspaceId,active,mode,mapping);return;}
  const next=copy(db),profile=next.profiles[active];
  profile.cartonMappings=validateCartonMappings({...profile.cartonMappings,[mode]:mapping});
  if(mode==='outbound')profile.dispatchProfile=validateDispatchProfile({fields:dispatchProfile().fields,mapping:{sheet:mapping.sheet,headers:mapping.headers}});
  persist(next);
 }
 async function editDispatchProfile(){
  if(busy)return;
  const previous=dispatchProfile();
  try{
   const value=await modal(t('출고 명세서','Shipment summary'),body=>{
    const labels={internalId:t('내부 주문 식별자 · 바코드','Internal order ID and barcode'),externalId:t('외부 주문 식별자','External order ID'),
      totalCartons:t('전체 박스 수','Total cartons'),store:t('도착 매장','Destination store'),
      country:t('도착 국가','Destination country'),cartonLabels:t('박스 라벨 목록','Carton label list')};
    const options=node('div',undefined,{className:'dispatch-profile-options'});
    const controls=new Map(dispatchFields.map(key=>{
     const label=node('label'),check=node('input',undefined,{type:'checkbox',checked:previous.fields.includes(key)});
     label.append(check,node('span',labels[key]));options.append(label);return [key,check];
    }));
    body.append(options,node('p',t('목적지 열은 출고 기준 파일을 연결할 때 선택하면 이 프로필에 저장돼요.','Destination columns are saved in this profile when you connect the outbound workbook.'),{className:'small'}));
    return ()=>validateDispatchProfile({fields:[...controls].filter(([,check])=>check.checked).map(([key])=>key),mapping:previous.mapping});
   },t('저장','Save'));
   if(db.active!==previous.id)return;
   const next=copy(db);next.profiles[previous.id].dispatchProfile=value;persist(next);
  }catch(e){if(e.name!=='AbortError'){storageNote=e.message;refresh();}}
 }
 const copy=x=>JSON.parse(JSON.stringify(x));
 const blank=()=>({version:1,active:'default',profiles:{default:{name:t('기본 프로필','Default profile'),file:{},paste:{}}}});
 const en=()=>isEnglish();
 const t=(ko,english)=>en()?english:ko;
 const roles={raw:'Return ASN',sku:'SKU Master',loc:'Inventory Locations',phoneOrders:'Original Outbound Orders'};
 const role=k=>roles[k];
 function resolveSavedSheets(sheets,selectedKinds,profiles){
  const byName=new Map();
  for(const sheet of sheets){const matches=byName.get(sheet.name)||[];matches.push(sheet);byName.set(sheet.name,matches);}
  const savedKinds=selectedKinds.filter(k=>Object.hasOwn(profiles,k));
  const bySpelling=new Map();for(const sheet of sheets){const key=MappingCore.comparableHeader(sheet.name),matches=bySpelling.get(key)||[];matches.push(sheet);bySpelling.set(key,matches);}
  const candidates=savedKinds.flatMap(kind=>{const name=profiles[kind].sheetName;if(!name)return [];const matches=byName.get(name)||bySpelling.get(MappingCore.comparableHeader(name))||[];return matches.length===1?[{kind,sheetIndex:matches[0].index}]:[];});
  const counts=new Map();
  for(const c of candidates)counts.set(c.sheetIndex,(counts.get(c.sheetIndex)||0)+1);
  const reused=candidates.filter(c=>counts.get(c.sheetIndex)===1);
  const resolvedKinds=new Set(reused.map(c=>c.kind));
  const confirmKinds=(savedKinds.length?savedKinds:selectedKinds).filter(k=>!resolvedKinds.has(k));
  return {reused,confirmKinds};
 }
 let driveProfiles=new Set(),activeWorkbook=null;const pairedOrigins=new WeakMap(),fileOrigins=new WeakMap();
 let db=blank(),storageNote='',busy=false,dialog=null,statusNodes=[],localizers=[],storageAvailable=null,profileImport=null,lastWorkbook=null,notifyProfile=null,lastProfileNotice='';
 function rememberFileOrigin(file,origin){if(file&&origin==='drive')fileOrigins.set(file,'drive');}
 function referenceFileOrigin(file){return fileOrigins.get(file)||'device';}
 function setActiveWorkbook(name,origin,isCurrent){activeWorkbook=name?{name,origin,isCurrent}:null;refresh();}
 function rememberWorkbook(file,reusable){lastWorkbook=reusable?{file,offer:false}:null;refresh();}
 function offerWorkbookRetry(){if(lastWorkbook)lastWorkbook.offer=true;}
 async function waitForProfileImport(){return profileImport?await profileImport:!busy;}
 function fileMappingCount(profile=db.profiles[db.active]){return Object.keys(profile.file).length;}
 function profileDiagnostic(code,ko,en){return '['+code+'] '+t(ko,en);}
 // Current-window only; no workbook, pasted rows or observed values are serialized in the profile.
 const sessionSources=new Map();
 const sessionKey=(sourceType,kind)=>sourceType+':'+kind;
 function forgetSources(){sessionSources.clear();}
 const node=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;Object.assign(n,attrs);return n;};
 function validateProfile(p,kind){
  if(!p||p.version!==1||p.kind!==kind||typeof p.sheetName!=='string'||p.sheetName.length>1024||!Array.isArray(p.signature)||!p.signature.length||p.signature.length>16384||!p.headerNames||typeof p.headerNames!=='object')throw Error(t('잘못된 매핑 프로필입니다.','Invalid mapping profile.'));
  if(p.signature.some(x=>typeof x!=='string'||!x||x.length>32768)||new Set(p.signature).size!==p.signature.length)throw Error(t('헤더 이름이 누락되거나 중복되었습니다.','Missing or duplicate header names.'));
  const cols=Object.create(null),allowed=new Set(MappingCore.fields(kind).map(f=>f.id));for(const [field,name] of Object.entries(p.headerNames)){if(!allowed.has(field))throw Error('Invalid mapping field');if(typeof name!=='string'||!p.signature.includes(name))throw Error('Invalid mapped header');cols[field]=p.signature.indexOf(name);}
  return MappingCore.makeProfile(kind,p.sheetName,[p.signature],{headerRow:0,columns:MappingCore.validateColumns(kind,p.signature,cols),returnChannelReviewed:p.returnChannelReviewed===true,returnChannelValues:returnChannelValues(p.returnChannelValues)});
 }
 function validateStore(input){
  if(!input||input.version!==1||typeof input.active!=='string'||!input.profiles||typeof input.profiles!=='object'||Array.isArray(input.profiles))throw Error(t('지원하지 않는 프로필 파일입니다.','Unsupported profile file.'));
  const entries=Object.entries(input.profiles);if(!entries.length||entries.length>50)throw Error(t('프로필은 1~50개까지 가능합니다.','Between 1 and 50 profiles are supported.'));const out={version:1,active:input.active,profiles:Object.create(null)},names=new Set();
  for(const [id,profile] of entries){if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||['__proto__','prototype','constructor'].includes(id)||!profile||typeof profile.name!=='string'||!profile.name.trim()||profile.name.length>100)throw Error('Invalid profile identity');if(names.has(profile.name))throw Error('Duplicate profile names');names.add(profile.name);const dest={name:profile.name,file:{},paste:{},...(profile.locationRules===undefined?{}:{locationRules:validateLocationRules(profile.locationRules)}),...(profile.labelPapers===undefined?{}:{labelPapers:validateLabelPapers(profile.labelPapers)}),...(profile.returnReport===undefined?{}:{returnReport:validateReturnReportProfile(profile.returnReport)}),...(profile.dispatchProfile===undefined?{}:{dispatchProfile:validateDispatchProfile(profile.dispatchProfile)}),...(profile.cartonMappings===undefined?{}:{cartonMappings:validateCartonMappings(profile.cartonMappings)})};
   for(const source of ['file','paste']){const profiles=profile[source];if(!profiles||typeof profiles!=='object'||Array.isArray(profiles))throw Error('Invalid profile collection');for(const [kind,p] of Object.entries(profiles)){if(!kinds.includes(kind))throw Error('Invalid mapping role');dest[source][kind]=validateProfile(p,kind);}}
   out.profiles[id]=dest;
  }if(!Object.hasOwn(out.profiles,out.active))throw Error('Invalid active profile');return out;
 }
 function exampleConnection(profileText){
  const saved=validateStore(JSON.parse(profileText)),profile=saved.profiles[saved.active];
  return {
   locationRules:profile.locationRules,
   cartonMappings:profile.cartonMappings,
   hooks:{
    selectSheets({sheets}){
     const {reused,confirmKinds}=resolveSavedSheets(sheets,kinds,profile.file);
     if(!profile.file.raw||confirmKinds.length)throw Error('The example workbook does not match its profile');
     return reused;
    },
    selectColumns({kind,rows}){
     const result=MappingCore.reconnectRows(profile.file[kind],rows);
     if(!result.ok)throw Error(result.reason);
     return result.mapping;
    },
   },
  };
 }
 function refresh(){
  for(const fn of localizers)fn();
  for(const n of statusNodes)n.textContent=storageNote;
  if(notifyProfile&&storageNote!==lastProfileNotice){
   lastProfileNotice=storageNote;
   if(storageNote&&document.getElementById('dataDialog')?.open)notifyProfile(storageNote,/\[PROFILE-|취소|cancelled/i.test(storageNote)?'warning':'info');
  }
 }
 function persist(next,successNote){
  // Commit to the current window first. Browser storage is optional and never decides which mapping this window uses.
  db=copy(next);
  try{const encoded=JSON.stringify(driveProfiles.size?{...db,driveProfiles:[...driveProfiles]}:db);storage().setItem(KEY,encoded);if(storage().getItem(KEY)!==encoded)throw Error('readback mismatch');storageAvailable=true;}
  catch{storageAvailable=false;}
  storageNote=(successNote||'')+(storageAvailable?(successNote?'':t('이 브라우저에 저장됨 · 작업 JSON과 별도','Saved in this browser · separate from work JSON')):(successNote?' · ':'')+profileDiagnostic('PROFILE-SESSION','브라우저 저장 불가. 현재 창에서는 적용되고, 창을 다시 열면 JSON을 불러와야 해요.','Browser storage unavailable. This window can still use the profile. Import the JSON again after reopening.'));refresh();
 }
 function load(){
  let encoded;
  try{encoded=storage().getItem(KEY);}
  catch{storageAvailable=false;storageNote=profileDiagnostic('PROFILE-SESSION','브라우저 저장 불가. 프로필 JSON을 불러오면 현재 창에서 바로 쓸 수 있어요.','Browser storage unavailable. Import a profile JSON to use it in this window.');return;}
  try{if(encoded){const parsed=JSON.parse(encoded);db=validateStore(parsed);if(Array.isArray(parsed.driveProfiles))driveProfiles=new Set(parsed.driveProfiles.filter(id=>typeof id==='string'&&Object.hasOwn(db.profiles,id)));}}catch{storageNote=profileDiagnostic('PROFILE-RECOVER','브라우저에 저장된 프로필을 읽지 못했어요. 프로필 JSON을 불러오세요.','The browser-saved profile could not be read. Import the profile JSON.');}
 }
 async function readProfileFile(file){
  if(file.size>2e6)throw Error(profileDiagnostic('PROFILE-SIZE','프로필은 2MB 이하만 가능합니다.','Profile must be at most 2 MB.'));
  let bytes;
  try{bytes=new Uint8Array(await file.arrayBuffer());}
  catch{throw Error(profileDiagnostic('PROFILE-READ','브라우저가 JSON 파일을 읽지 못했어요. 파일을 열 수 있는지 확인해 주세요.','The browser could not read the JSON. Check that the file can be opened.'));}
  let parsed;
  try{
   const utf16=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
   parsed=JSON.parse(new TextDecoder(utf16,{fatal:true}).decode(bytes));
  }catch{throw Error(profileDiagnostic('PROFILE-JSON','JSON 형식을 읽지 못했어요. 설정에서 내보낸 프로필 JSON을 선택해 주세요.','Could not parse JSON. Select a profile exported from Settings.'));}
  try{return validateStore(parsed);}
  catch{throw Error(profileDiagnostic('PROFILE-FORMAT','이 파일에 유효한 데이터 연결 프로필이 없어요. 작업 백업과 별도인 프로필 JSON을 선택해 주세요.','No valid data connection profile. Select the profile JSON, not a work backup.'));}
 }
 function cancelled(){const e=Error(t('매핑을 취소했습니다. 기존 데이터와 프로필을 유지합니다.','Mapping cancelled. Existing data and profiles retained.'));e.name='AbortError';return e;}
 function modal(title,build,confirmLabel,canChangeProfile=false,profileName=db.profiles[db.active].name){return new Promise((resolve,reject)=>{
  if(dialog){reject(Error('A mapping dialog is already open'));return;}
  const focus=document.activeElement,d=node('dialog',undefined,{className:'mapping-dialog'});dialog=d;d.setAttribute('aria-labelledby','mappingDialogTitle');
  const h=node('h2',title,{id:'mappingDialogTitle'}),note=node('p',t('현재 프로필 ','Current profile ')+profileName),body=node('div'),err=node('p','',{className:'mapping-error'}),actions=node('div',undefined,{className:'mapping-actions'}),cancel=node('button',t('취소','Cancel'),{type:'button'}),ok=node('button',confirmLabel||t('연결 확인','Confirm mapping'),{type:'button',className:'primary'});err.setAttribute('role','alert');
  d.append(h,note,body,err,actions);actions.append(cancel,ok);let settled=false;
  if(canChangeProfile){const useAnother=node('button',t('다른 프로필 사용','Use a different profile'),{type:'button'});useAnother.onclick=()=>{const e=cancelled();e.changeProfile=true;done(null,e);};actions.prepend(useAnother);}
  function done(value,error){if(settled)return;settled=true;d.close();d.remove();dialog=null;if(focus?.isConnected)focus.focus({preventScroll:true});error?reject(error):resolve(value);}
  let getValue;try{getValue=build(body);}catch(e){dialog=null;d.remove();reject(e);return;}ok.onclick=()=>{try{done(getValue());}catch(e){err.textContent=e.message;if(notifyProfile){err.classList.add('beam-notice-source');notifyProfile(e.message,'error',false);}}};cancel.onclick=()=>done(null,cancelled());d.addEventListener('cancel',e=>{e.preventDefault();done(null,cancelled());});d.addEventListener('close',()=>{if(!settled)done(null,cancelled());});document.body.append(d);d.showModal();(body.querySelector('select,input,button')||cancel).focus();
 });}
 function option(select,value,label){select.append(node('option',label,{value:String(value)}));}
 function colLetter(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
 function sameConnection(a,b){
  return !!a&&!!b&&MappingCore.comparableHeader(a.sheetName)===MappingCore.comparableHeader(b.sheetName)&&
   Object.keys(a.headerNames).length===Object.keys(b.headerNames).length&&Object.entries(a.headerNames).every(([key,value])=>
    Object.hasOwn(b.headerNames,key)&&MappingCore.comparableHeader(value)===MappingCore.comparableHeader(b.headerNames[key]));
 }
 function workbookProfileName(staged,file,except){
  const base=String(file?.name||'').split(/[\\/]/u).at(-1).replace(/\.xls[xm]$/iu,'').trim()||t('연결 프로필','Connection profile');
  const used=new Set(Object.entries(staged.profiles).filter(([id])=>id!==except).map(([,p])=>p.name));
  for(let n=1;;n++){
   const suffix=n===1?'':' ('+n+')',name=base.slice(0,100-suffix.length).trimEnd()+suffix;
   if(!used.has(name))return name;
  }
 }
 async function begin(kind,sourceType,{onReview=null,canChangeProfile=false,autoProfile=false,pairedProfile=null}={}){
  if(busy)throw Error(t('다른 가져오기가 진행 중입니다.','Another import is in progress.'));
  if(kind!==null&&!kinds.includes(kind))throw Error('Invalid mapping kind');if(!['file','paste'].includes(sourceType))throw Error('Invalid mapping source');
  busy=true;refresh();const sourceStore=pairedProfile||db,mode=sourceStore.active,staged=copy(sourceStore),profiles=staged.profiles[mode][sourceType],captured=new Map();
  const previous=sourceStore.profiles[mode];let finished=false,owner=mode,profileNote='';
  function remember(k,sheetName,preview,mapping){captured.set(k,{sheetName,header:preview[mapping.headerRow].slice(),headerRow:mapping.headerRow});return mapping;}
  function end(){if(finished)return;finished=true;busy=false;refresh();}
  async function review(reason,open){onReview?.(reason,true);try{return await open();}finally{onReview?.(reason,false);}}
  const hooks={
   async selectSheets({sheets,wantedKind}){
    const selectedKinds=wantedKind?[wantedKind]:kinds;
    // Optional roles not configured in an existing profile remain unselected.
    const {reused,confirmKinds}=resolveSavedSheets(sheets,selectedKinds,profiles);
    if(reused.length&&!confirmKinds.length)return reused;
    const occupied=new Set(reused.map(x=>x.sheetIndex));
    const candidates=sheets.filter(sheet=>!occupied.has(sheet.index));
    return review('sheet',()=>modal(t('시트 연결','Connect sheets'),body=>{
     body.append(node('p',fileMappingCount(staged.profiles[mode])?
      profileDiagnostic('MAP-SHEET','저장한 시트 이름이 일치하지 않거나 현재 자료 역할에 연결된 시트가 없어요. 아래 항목만 선택해 주세요.','A saved worksheet name did not match or this role has no saved worksheet. Select the roles shown below.'):
      profileDiagnostic('MAP-NO-SHEET','현재 프로필에 저장된 Excel 시트 연결이 없어요. 시트를 한 번 선택해 주세요.','This profile has no saved Excel worksheets. Choose them once.')));
     if(reused.length)body.append(node('p',t('일치한 시트 '+reused.length+'개는 그대로 사용해요.','Reusing '+reused.length+' matching worksheets.')));
     const controls=new Map();
     for(const k of confirmKinds){
      const label=node('label',role(k)),s=node('select');
      label.className='mapping-sheet-role';
      s.setAttribute('aria-label',role(k));
      option(s,'',t('선택하지 않음','Not selected'));
      for(const sheet of candidates)option(s,sheet.index,sheet.name);
      label.append(s);body.append(label);controls.set(k,s);
     }
     return ()=>{
      const out=[...reused,...confirmKinds.filter(k=>controls.get(k).value!=='').map(k=>({kind:k,sheetIndex:Number(controls.get(k).value)}))];
      if(!out.length||wantedKind&&!out.some(x=>x.kind===wantedKind))throw Error(t('가져올 시트를 선택하세요.','Select a sheet to import.'));
      if(new Set(out.map(x=>x.sheetIndex)).size!==out.length)throw Error(t('같은 시트를 두 역할에 연결할 수 없습니다.','A sheet cannot have two roles.'));
      return selectedKinds.flatMap(k=>out.filter(x=>x.kind===k));
     };
    },undefined,canChangeProfile,previous.name));
   },
   async selectColumns({kind:k,sheetName='',rows,rowNumbers}){
    const preview=rows.slice(0,100),saved=profiles[k];
    // A paste profile can reuse known column mappings once the operator
    // explicitly chooses a file sheet; it never assigns a sheet automatically.
    const fallback=!saved?staged.profiles[mode][sourceType==='file'?'paste':'file'][k]:null;
    const known=saved||fallback;
    let reconnect=null;
    if(known){reconnect=MappingCore.reconnectRows(known,preview);if(reconnect.ok&&(k!=='raw'||known.returnChannelReviewed===true||Object.hasOwn(reconnect.mapping.columns,'returnChannel'))){profiles[k]=MappingCore.makeProfile(k,sheetName,preview,reconnect.mapping);return remember(k,sheetName,preview,reconnect.mapping);}}
    const mapping=await review('columns',()=>modal(role(k)+' · '+t('열 연결','Column mapping'),body=>{
     if(sheetName)body.append(node('p',sheetName));if(k==='raw'&&reconnect?.ok)body.append(node('p',profileDiagnostic('MAP-CHANNEL','저장한 열은 연결했어요. B2B/B2C 구분 열만 확인해 주세요.','Saved columns are mapped. Review only the B2B/B2C category column.')));if(reconnect&&!reconnect.ok)body.append(node('p','[MAP-COLUMNS] '+reconnect.reason,{className:'mapping-error'}));if(!known)body.append(node('p',profileDiagnostic('MAP-NO-COLUMNS','이 자료에 저장된 열 연결이 없어요. 제목 행과 사용할 열을 한 번 선택해 주세요.','This role has no saved columns. Select a header row and map the columns once.')));
     if(!preview.length)throw Error(t('미리볼 행이 없습니다.','No rows to preview.'));
     const label=node('label',t('헤더 행','Header row')),header=node('select');header.setAttribute('aria-label',t('헤더 행','Header row'));option(header,'',t('헤더 행 선택','Select header row'));
     preview.forEach((r,i)=>option(header,i,t('행 ','Row ')+(rowNumbers?.[i]??i+1)+' · '+r.map(v=>String(v??'')).filter(Boolean).slice(0,4).join(' | ').slice(0,180)));label.append(header);body.append(label);
     const wrap=node('div',undefined,{className:'mapping-preview',tabIndex:0}),table=node('table'),head=node('thead'),tbody=node('tbody');wrap.setAttribute('role','region');wrap.setAttribute('aria-label',t('원본 미리보기','Source preview'));const width=Math.max(0,...preview.map(r=>r.length));let colStart=0;
     const nav=node('div',undefined,{className:'mapping-preview-nav'}),prev=node('button',t('이전 열','Previous columns'),{type:'button'}),range=node('span'),next=node('button',t('다음 열','Next columns'),{type:'button'});range.setAttribute('role','status');nav.append(prev,range,next);table.append(head,tbody);wrap.append(table);body.append(nav,wrap);
     function drawPreview(){head.replaceChildren();tbody.replaceChildren();const end=Math.min(width,colStart+24),hr=node('tr');hr.append(node('th',t('행','Row')));for(let c=colStart;c<end;c++)hr.append(node('th',colLetter(c)));head.append(hr);preview.forEach((r,i)=>{const tr=node('tr');tr.append(node('th',String(rowNumbers?.[i]??i+1)));for(let c=colStart;c<end;c++){const text=String(r[c]??''),td=node('td',text);td.title=text;tr.append(td);}tbody.append(tr);});range.textContent=width?colLetter(colStart)+'–'+colLetter(end-1)+' / '+width+t('열',' columns'):'0';prev.disabled=colStart===0;next.disabled=end>=width;wrap.scrollLeft=0;}
     prev.onclick=()=>{colStart=Math.max(0,colStart-24);drawPreview();};next.onclick=()=>{colStart+=24;drawPreview();};drawPreview();
     const matchInfo=node('p','',{className:'small'}),reveal=node('button',t('모든 열 보기','Show all columns'),{type:'button'});reveal.hidden=matchInfo.hidden=true;body.append(matchInfo,reveal);
     const fieldBox=node('div',undefined,{className:'mapping-fields'}),selects={},labels={};body.append(fieldBox);
     const desc=MappingCore.fields(k);for(const field of desc){const l=node('label',(en()?field.labelEn:field.label)+(field.required?' *':'')),s=node('select');s.setAttribute('aria-label',en()?field.labelEn:field.label);selects[field.id]=s;labels[field.id]=l;l.append(s);fieldBox.append(l);}
     function populate(){const values=header.value===''?[]:preview[Number(header.value)];for(const s of Object.values(selects)){s.replaceChildren();option(s,'',t('연결 안 함','Not mapped'));values.forEach((v,c)=>{if(String(v??''))option(s,c,colLetter(c)+' · '+String(v));});s.disabled=header.value==='';}let matched=[];
      if(known&&header.value!==''){const found=MappingCore.knownColumns(known,values).columns;for(const [id,i] of Object.entries(found)){if(selects[id]){selects[id].value=String(i);matched.push(id);}}}
      const onlyChannel=k==='raw'&&known&&known.returnChannelReviewed!==true&&!matched.includes('returnChannel');
      const review=known&&matched.length>0;
      for(const [id,label] of Object.entries(labels))label.hidden=!!(review&&((matched.includes(id)&&!(id==='returnChannel'&&onlyChannel))||(!Object.hasOwn(known.headerNames,id)&&!(id==='returnChannel'&&onlyChannel))));
      const missing=known?Object.keys(known.headerNames).filter(id=>!matched.includes(id)):[];
      // If no previously connected field is missing, focus the one-time category review.
      reveal.hidden=!review;matchInfo.hidden=!review;
      if(review){matchInfo.textContent=t('저장한 열 '+matched.length+'개는 그대로 연결했어요. '+(missing.length?'찾지 못한 '+missing.length+'개만 확인해 주세요.':'나머지 설정만 확인해 주세요.'),matched.length+' saved mappings reused. '+(missing.length?'Review only the '+missing.length+' unmatched fields.':'Review the remaining setting.'));}
     }
     reveal.onclick=()=>{for(const label of Object.values(labels))label.hidden=false;reveal.hidden=true;};
     let channelInputs=null;
     if(k==='raw'){
      const help=node('p',t('한 그룹에 여러 코드가 있으면 쉼표로 구분하세요. 원본 값이 B2B / B2C라면 기본값을 그대로 두세요.','Separate multiple codes in the same group with commas. Keep the defaults if the source uses B2B / B2C.'));
      channelInputs={};fieldBox.append(help);for(const key of ['b2b','b2c']){const label=node('label',key.toUpperCase()+t(' 원본 값',' source value')),input=node('input',undefined,{type:'text',maxLength:returnChannelInputLimit,value:returnChannelFormText(known?.returnChannelValues?.[key],key.toUpperCase())});label.append(input);fieldBox.append(label);channelInputs[key]=input;}
      selects.returnChannel.onchange=()=>{for(const input of Object.values(channelInputs))input.disabled=selects.returnChannel.value==='';};
     }
     header.onchange=()=>{populate();selects.returnChannel?.onchange?.();};const suggested=reconnect?.mapping?.headerRow??reconnect?.headerRow;if(Number.isInteger(suggested))header.value=String(suggested);header.onchange();if(k==='loc')body.append(node('p',t('위치 유형 열이 없으면 유형 미확인으로 가져옵니다. 피킹 위치로 추정하지 않습니다.','Without a location-type column, type stays unknown. Picking locations are not inferred.')));
     return ()=>{if(header.value==='')throw Error(t('헤더 행을 선택하세요.','Select the header row.'));const headerRow=Number(header.value),columns={};for(const [id,s] of Object.entries(selects))if(s.value!=='')columns[id]=Number(s.value);const valid=MappingCore.validateColumns(k,preview[headerRow],columns);
      const removed=known?Object.keys(known.headerNames).filter(id=>!Object.hasOwn(valid,id)):[];
      const protectsOriginal=autoProfile&&sourceType==='file'&&k==='raw'&&!!previous.file.raw;
      if(removed.length&&!protectsOriginal&&!uiConfirm(t('연결하지 않은 기존 열 '+removed.length+'개를 이 프로필에서 해제할까요?','Remove '+removed.length+' previously mapped fields from this profile?')))throw Error(t('빠진 열을 연결하거나, 연결 해제를 확인해 주세요.','Reconnect the missing columns or confirm their removal.'));
      const result={headerRow,columns:valid,...(k==='raw'?{returnChannelReviewed:true}:{}),...(channelInputs&&Object.hasOwn(valid,'returnChannel')?{returnChannelValues:known?.returnChannelValues?.exact===true&&MappingCore.knownColumns(known,preview[headerRow]).columns.returnChannel===valid.returnChannel&&['b2b','b2c'].every(k=>channelInputs[k].value===returnChannelFormText(known.returnChannelValues[k],k.toUpperCase()))?known.returnChannelValues:returnChannelFormValues(channelInputs.b2b.value,channelInputs.b2c.value)}:{})};MappingCore.makeProfile(k,sheetName,preview,result);return result;};
    },undefined,canChangeProfile,previous.name));
    profiles[k]=MappingCore.makeProfile(k,sheetName,preview,mapping);return remember(k,sheetName,preview,mapping);
   }
  };
  return {hooks,prepareProfile(file,hasRaw){
   if(finished)throw Error('Mapping transaction ended');
   if(!autoProfile||sourceType!=='file'||!hasRaw||!captured.has('raw'))return;
   const props=[...captured.keys()];
   const changedSchema=props.some(k=>previous.file[k]&&!sameConnection(previous.file[k],profiles[k]));
   if(changedSchema){
    const fileConnections=Object.fromEntries(props.map(k=>[k,profiles[k]]));
    const match=Object.entries(sourceStore.profiles).find(([id,p])=>id!==mode&&props.every(k=>sameConnection(p.file[k],fileConnections[k])));
    staged.profiles[mode]=previous;
    if(match){
     owner=match[0];
     staged.profiles[owner].file={...staged.profiles[owner].file,...fileConnections};
    }else{
     if(Object.keys(staged.profiles).length>=50)throw Error(t('저장할 수 있는 프로필은 최대 50개예요. 기존 프로필과 같은 구조의 RAW를 선택해 주세요.','Up to 50 profiles can be saved. Choose a workbook that matches an existing profile.'));
     do{owner='p_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10);}while(Object.hasOwn(staged.profiles,owner));
     staged.profiles[owner]={name:workbookProfileName(staged,file),file:fileConnections,paste:{}};
     profileNote=t('새 프로필 연결 완료','New profile connected');
    }
    staged.active=owner;
   }else if(mode==='default'&&!Object.keys(previous.file).length&&!Object.keys(previous.paste).length&&!previous.locationRules){
    staged.profiles[mode].name=workbookProfileName(staged,file,mode);
    profileNote=t('새 프로필 연결 완료','New profile connected');
   }
  },commit(original){if(finished)throw Error('Mapping transaction ended');
   if(pairedProfile||owner!==mode)forgetSources();
   if(pairedProfile)driveProfiles=new Set(pairedOrigins.get(pairedProfile)==='drive'?Object.keys(pairedProfile.profiles):[]);
   persist(staged,profileNote);
   for(const [k,metadata] of captured){
    const key=sessionKey(sourceType,k);sessionSources.delete(key);
    if(sourceType==='file'&&typeof original?.file?.arrayBuffer==='function'||sourceType==='paste'&&typeof original?.text==='string')sessionSources.set(key,{...metadata,owner,...(sourceType==='file'?{file:original.file}:{text:original.text}),activeRaw:k==='raw'?original.activeRaw:null,codes:new Map()});
   }
   end();},abort:end};
 }
 async function editName(){
  if(busy)return;busy=true;refresh();
  try{
   const name=await modal(t('프로필 이름 변경','Rename profile'),body=>{
    const label=node('label',t('프로필 이름','Profile name')),input=node('input',undefined,{type:'text',maxLength:100,value:db.profiles[db.active].name});label.append(input);body.append(label);
    return ()=>{const value=input.value.trim();if(!value)throw Error(t('이름을 입력하세요.','Enter a name.'));if(Object.entries(db.profiles).some(([id,p])=>id!==db.active&&p.name===value))throw Error(t('같은 이름의 프로필이 있습니다.','A profile with that name exists.'));return value;};
   });
   const next=copy(db);next.profiles[next.active].name=name;persist(next);
  }catch(e){if(e.name!=='AbortError')storageNote=e.message;}finally{busy=false;refresh();}
 }
 async function inspectProfileSource(file,kind,profile,columnName=null){
  return readWorkbook(file,kind,null,{
   selectSheets({sheets}){const matches=sheets.filter(x=>x.name===profile.sheetName);if(matches.length!==1)throw Error(t('프로필에 저장된 시트와 같은 시트가 있는 파일을 선택해 주세요.','Select a workbook with the worksheet saved in this profile.'));return [{kind,sheetIndex:matches[0].index}];},
   selectColumns({rows}){const match=MappingCore.reconnectRows(profile,rows),headerRow=match.mapping?.headerRow??match.headerRow;if(!Number.isInteger(headerRow))throw Error(t('이 파일에서 제목 행을 확정할 수 없어요. 기준 데이터 연결에서 제목 행을 확인해 주세요.','Could not identify the header row. Confirm it from the reference data import.'));return {headerRow};},
   inspectColumn({header}){if(columnName===null)return null;const hits=header.map((v,i)=>MappingCore.normalizeHeader(v)===columnName?i:-1).filter(i=>i>=0);if(hits.length!==1)throw Error(t('원본에서 해당 열을 하나로 찾지 못했어요.','Could not find exactly one matching source column.'));return hits[0];}
  });
 }
 function savedConnections(){
  const profile=db.profiles[db.active];
  return ['file','paste'].flatMap(source=>kinds.filter(kind=>Object.hasOwn(profile[source],kind)).map(kind=>({source,kind,profile:profile[source][kind]})));
 }
 async function editConnection(){
  if(busy||!savedConnections().length)return false;
  busy=true;refresh();
  try{
   const connections=savedConnections();
   const updated=await modal(t('열 연결 편집','Edit column mapping'),body=>{
    body.append(node('p',t('선택한 항목만 저장합니다. 이 창에서 불러온 단일 원본의 B2B/B2C 그룹은 검색에 바로 적용됩니다.','Only the selected field is saved. B2B/B2C groups apply immediately when a single source was loaded in this window.')));
    function control(labelText,element,parent=body){const label=node('label',labelText);element.setAttribute('aria-label',labelText);label.append(element);parent.append(label);return label;}
    const form=node('div',undefined,{className:'mapping-fields'});body.append(form);
    const source=node('select'),field=node('select'),column=node('select');
    control(t('편집할 자료','Data connection'),source,form);
    control(t('바꿀 항목','Field to edit'),field,form);
    control(t('원본 열','Source column'),column,form);
    const file=node('input',undefined,{type:'file',accept:'.xlsx,.xlsm',hidden:true}),loadSource=node('button',t('원본에서 열 목록 가져오기','Read columns from workbook'),{type:'button',className:'profile-workbook-button'}),feedback=node('p','',{className:'small'});
    const pasteSource=node('button',t('복사한 원본 붙여넣기','Paste copied source'),{type:'button',className:'profile-workbook-button'});
    feedback.setAttribute('role','status');body.append(file,loadSource,pasteSource,feedback);
    pasteSource.onclick=()=>{feedback.textContent=t('원본 표를 복사한 뒤 이 버튼에서 붙여넣기(Ctrl+V / ⌘V)를 하세요.','Copy the table, then paste (Ctrl+V / ⌘V) on this button.');};
    const values=node('fieldset',undefined,{className:'profile-code-choices'}),legend=node('legend',t('구분값 그룹 지정','Assign category codes')),help=node('p',t('원본 값마다 B2B 또는 B2C를 고르세요. 지정하지 않은 값은 검색에서 제외됩니다.','Choose B2B or B2C for each source value. Unassigned values are excluded from search.'),{className:'small'}),codeList=node('div');
    values.append(legend,help,codeList);body.append(values);
    const selected=()=>connections[Number(source.value)];
    const stateBySource=new Map(connections.flatMap(entry=>{
     const cached=sessionSources.get(sessionKey(entry.source,entry.kind));
     return cached?.owner===db.active&&cached.sheetName===entry.profile.sheetName?[[entry,cached]]:[];
    }));let revision=0,loading=false,choices=new Map(),page=0;
    const context=()=>stateBySource.get(selected());
    const profileCodes=profile=>profile.returnChannelValues??(profile.headerNames.returnChannel?{b2b:'B2B',b2c:'B2C'}:{});
    const profileAssignments=profile=>{const saved=profileCodes(profile);return new Map(['b2b','b2c'].flatMap(group=>[].concat(saved[group]??[]).map(code=>[code,group])));};
    function headers(){
     const now=context();
     return now?now.header.map(MappingCore.normalizeHeader).filter(Boolean):selected().profile.signature;
    }
    const chosenName=()=>column.value===''?'':headers()[Number(column.value)]||'';
    connections.forEach(({source:kindOfSource,kind,profile},i)=>option(source,i,role(kind)+' · '+(kindOfSource==='file'?t('Excel','Excel')+(profile.sheetName?' / '+profile.sheetName:''):t('붙여넣기','Paste'))));
    function syncValues(){
     const {kind,profile}=selected(),name=chosenName(),now=context(),show=kind==='raw'&&field.value==='returnChannel'&&!!name;
     values.hidden=!show;choices=new Map();page=0;codeList.replaceChildren();
     if(!show)return;
     const codes=now?.codes.get(name);
     if(!codes?.length){codeList.append(node('p',codes?t('선택한 열에 빈칸이 아닌 값이 없어요.','The selected column has no nonblank values.'):t('실제 원본 값만 표시합니다. 원본을 불러오면 목록이 나와요.','Only actual source values are shown. Load the source to see the list.'),{className:'small'}));return;}
     const assigned=name===profile.headerNames.returnChannel?profileAssignments(profile):new Map(),keyFor=profile.returnChannelValues?.exact===true?returnChannelExact:returnChannelKey;
     for(const code of codes){const group=assigned.get(keyFor(code));if(group)choices.set(code,group);}
     const perPage=60,pages=Math.ceil(codes.length/perPage);
     function render(){
      codeList.replaceChildren();
      for(const code of codes.slice(page*perPage,(page+1)*perPage)){
       const group=node('select');option(group,'',t('미지정','Unassigned'));option(group,'b2b','B2B');option(group,'b2c','B2C');group.value=choices.get(code)||'';
       group.onchange=()=>{if(group.value)choices.set(code,group.value);else choices.delete(code);};control(code,group,codeList);
      }
      const navigation=node('div',undefined,{className:'profile-code-pages'}),prev=node('button',t('이전','Previous'),{type:'button'}),next=node('button',t('다음','Next'),{type:'button'}),count=node('span',codes.length.toLocaleString()+t('개 고유값',' unique values')+(pages>1?' · '+(page+1)+' / '+pages:''));
      count.setAttribute('role','status');if(pages>1){prev.disabled=page===0;next.disabled=page+1>=pages;prev.onclick=()=>{page--;render();codeList.querySelector('select')?.focus();};next.onclick=()=>{page++;render();codeList.querySelector('select')?.focus();};navigation.append(prev,count,next);}else navigation.append(count);codeList.append(navigation);
     }
     render();
    }
    async function readCodes(force=false){
     const entry=selected(),now=context(),name=chosenName();
     if(!now||entry.kind!=='raw'||field.value!=='returnChannel'||!name||now.codes.has(name)&&!force)return;
     const token=++revision;loading=true;feedback.textContent=t('원본 구분값 읽는 중…','Reading source codes…');
     try{const result=now.file?await inspectProfileSource(now.file,entry.kind,entry.profile,name):pasteSourceCodes(now,name);if(token!==revision)return;now.codes.set(name,result.codes);feedback.textContent=t('원본 구분값을 불러왔어요.','Source codes loaded.');syncValues();}
     catch(error){if(token===revision){feedback.textContent=error.message;loadSource.hidden=entry.source!=='file';pasteSource.hidden=entry.source!=='paste';}}
     finally{if(token===revision)loading=false;}
    }
    function populateColumns(preferred){
     const {profile}=selected(),names=profile.headerNames,current=preferred??names[field.value],list=headers(),counts=new Map();
     for(const name of list)counts.set(name,(counts.get(name)||0)+1);
     column.replaceChildren();option(column,'',t('연결 안 함','Not mapped'));
     const used=new Set(Object.entries(names).filter(([id])=>id!==field.value).map(([,name])=>name));
     for(const [i,name]of list.entries()){option(column,i,name+(counts.get(name)>1?t(' · 원본에 중복',' · Duplicate header'):''));column.lastElementChild.disabled=used.has(name)||counts.get(name)>1;}
     column.value=current!==undefined&&counts.get(current)===1?String(list.indexOf(current)):'';
     const cached=!!context();
     loadSource.hidden=selected().source!=='file'||cached;pasteSource.hidden=selected().source!=='paste'||cached;
     if(cached)feedback.textContent=t('이 창에서 이미 불러온 원본을 사용하고 있어요.','Using the source already loaded in this window.');
     syncValues();
    }
    function pasteSourceCodes(now,name){const rows=now.rows||Engine.parseDelimited(now.text),col=now.header.findIndex(v=>MappingCore.normalizeHeader(v)===name),codes=new Set();for(let i=now.headerRow+1;i<rows.length;i++){const code=returnChannelExact(rows[i][col]);if(code)codes.add(code);}return {codes:[...codes]};}
    body.addEventListener('paste',event=>{
     if(selected().source!=='paste')return;event.preventDefault();
     const input=event.clipboardData?.getData('text/plain')||'';if(!input.trim())return;
     const entry=selected(),preferred=chosenName()||undefined;revision++;loading=false;
     try{const rows=Engine.parseDelimited(input),match=MappingCore.reconnectRows(entry.profile,rows),headerRow=match.mapping?.headerRow??match.headerRow;if(!Number.isInteger(headerRow))throw Error(t('복사한 표의 제목 행을 찾지 못했어요. 제목 행을 포함해 주세요.','Could not find a header. Copy the table with its header.'));stateBySource.set(entry,{rows,headerRow,header:rows[headerRow],codes:new Map()});populateColumns(preferred);feedback.textContent=t('원본의 열 목록을 불러왔어요.','Source columns loaded.');void readCodes();}
     catch(error){feedback.textContent=error.message;}
    });
    loadSource.onclick=()=>file.click();
    file.onchange=async()=>{
     const picked=file.files[0];file.value='';if(!picked)return;
     const entry=selected(),preferred=chosenName()||undefined,token=++revision;loading=true;feedback.textContent=t('원본 열 읽는 중…','Reading workbook columns…');
     try{const result=await inspectProfileSource(picked,entry.kind,entry.profile);if(token!==revision)return;stateBySource.set(entry,{file:picked,header:result.header,codes:new Map()});populateColumns(preferred);feedback.textContent=t('원본의 열 목록을 불러왔어요.','Workbook columns loaded.');}
     catch(error){if(token===revision)feedback.textContent=error.message;}
     finally{if(token===revision)loading=false;}
     if(token===revision)await readCodes();
    };
    function populateFields(){
     const {kind}=selected(),fields=MappingCore.fields(kind);field.replaceChildren();
     for(const entry of fields)option(field,entry.id,en()?entry.labelEn:entry.label);
     field.value=kind==='raw'?'returnChannel':fields[0].id;populateColumns();
    }
    source.onchange=()=>{revision++;loading=false;feedback.textContent='';populateFields();void readCodes();};
    field.onchange=()=>{revision++;loading=false;feedback.textContent='';populateColumns();void readCodes();};
    column.onchange=()=>{revision++;loading=false;feedback.textContent='';syncValues();void readCodes();};source.value='0';populateFields();void readCodes();
    return ()=>{
     const {source:sourceType,kind,profile}=selected();
     if(loading)throw Error(t('원본 읽기가 끝나면 저장해 주세요.','Wait until the workbook scan finishes.'));
     const name=chosenName(),names={...profile.headerNames};
     if(name){if(headers().filter(v=>v===name).length!==1||Object.entries(names).some(([id,v])=>id!==field.value&&v===name))throw Error(t('중복되거나 이미 연결된 열은 선택할 수 없어요.','Duplicate or already mapped source column.'));names[field.value]=name;}
     else delete names[field.value];
     const signature=[...new Set([...headers(),...Object.values(names),...profile.signature])].sort(),columns=Object.fromEntries(Object.entries(names).map(([id,name])=>[id,signature.indexOf(name)]));
     const editingChannel=kind==='raw'&&field.value==='returnChannel',channelChoices={b2b:[],b2c:[],exact:true};
     for(const [code,group]of choices)if(group==='b2b'||group==='b2c')channelChoices[group].push(code);
     if(editingChannel&&name&&!context()?.codes.has(name))throw Error(t('원본을 먼저 불러와 실제 구분값을 선택하세요.','Load the source before assigning its actual category values.'));
     const channelValues=editingChannel?(name?returnChannelValues(channelChoices):undefined):profile.returnChannelValues;
     const revised=MappingCore.makeProfile(kind,profile.sheetName,[signature],{headerRow:0,columns,returnChannelReviewed:profile.returnChannelReviewed||editingChannel,returnChannelValues:channelValues});
     return {sourceType,kind,revised,liveSource:editingChannel?context():null};
    };
   },t('변경 저장','Save change'));
   const next=copy(db);next.profiles[next.active][updated.sourceType][updated.kind]=updated.revised;
   let applied=false,applyError='';
   if(updated.liveSource?.activeRaw){storageNote=t('B2B/B2C 검색을 갱신하는 중…','Updating B2B/B2C search…');refresh();
    try{applied=await applyLiveChannelProfile(updated.liveSource,updated.revised);}catch(error){applyError=error.message;}
   }
   persist(next,applied?t('저장했어요. B2B/B2C 검색에 적용됐고, 검수 기록은 유지했어요.','Saved and applied to B2B/B2C search. Inspection records are unchanged.'):applyError?t('설정만 저장했어요. 기준 데이터는 그대로예요. RAW를 다시 연결해 주세요.','Profile saved, reference data unchanged. Reconnect the workbook.')+' · '+applyError:t('선택한 연결을 저장했어요. 같은 원본을 다시 연결하면 적용돼요.','Mapping saved. Reconnect the same source to apply it.'));
   return true;
  }catch(e){if(e.name!=='AbortError')storageNote=e.message;return false;}finally{busy=false;refresh();}
 }
 function chooseProfile(id){
  if(busy||!Object.hasOwn(db.profiles,id)||id===db.active)return false;
  const next=copy(db);next.active=id;offerWorkbookRetry();
  persist(next,t('선택한 프로필은 다음 파일에 적용돼요.','The selected profile applies to the next file.'));
  return true;
 }
 function importProfile(f,{withWorkbook=false}={}){
  if(!f||busy)return false;
  return loadProfile(f,withWorkbook);
 }
 async function loadProfile(f,withWorkbook){
   let settleImport;profileImport=new Promise(resolve=>{settleImport=resolve;});
   busy=true;storageNote=t('프로필 JSON 확인 중…','Reading profile JSON…');refresh();
   let applied=false;
   try{
    const incoming=await readProfileFile(f),reconnect=lastWorkbook&&!withWorkbook?t(' 새 프로필을 사용하려면 기준 데이터에서 RAW를 다시 연결하세요.',' Reconnect the workbook in Reference Data to use the new profile.'):'';
    const question=withWorkbook?t('새 프로필로 선택한 RAW를 불러올까요? 연결되면 프로필 목록도 바뀌어요.','Use the new profile to import the selected workbook? The profile list changes only after the workbook is connected.'):
     t('현재 프로필 목록을 가져온 목록으로 바꿀까요? 검수 데이터는 바뀌지 않아요.','Replace the current profile list with the imported list? Inspection data stays unchanged.');
    await modal(t('프로필 가져오기','Import profile'),body=>{
     body.append(node('p',question+reconnect));
     return ()=>true;
    },t('불러오기','Import'));
    applied=true;
    if(withWorkbook){pairedOrigins.set(incoming,fileOrigins.get(f));storageNote='';return incoming;}
    driveProfiles=new Set(fileOrigins.get(f)==='drive'?Object.keys(incoming.profiles):[]);
    forgetSources();offerWorkbookRetry();
    const count=fileMappingCount(incoming.profiles[incoming.active]);
    persist(incoming,count?t('프로필 적용 완료 · 저장된 Excel 시트 '+count+'개','Profile applied · '+count+' saved Excel worksheets'):t('프로필을 적용했어요. 첫 파일에서 연결할 시트를 골라 주세요.','Profile applied. Choose the worksheets on the first import.'));
   }catch(e){storageNote=e.name==='AbortError'?t('가져오기를 취소했어요. 기존 프로필을 유지합니다.','Import cancelled. Existing profiles retained.'):e.message;}
   finally{busy=false;profileImport=null;settleImport(applied);refresh();if(applied&&!withWorkbook)document.getElementById(lastWorkbook?.offer?'retryCombinedWorkbook':'openWorkbook')?.focus({preventScroll:true});}
   return applied;
 }
 function init(onNotice=null){
  notifyProfile=onNotice;
  load();
  attachProfileShelf({
   document, performance, getStore:()=>db, isBusy:()=>busy, getLastWorkbook:()=>lastWorkbook, isImportBusy,
   node, t, role, chooseProfile, fileMappingCount, savedConnections,
   getProfileOrigin:()=>driveProfiles.has(db.active)?'drive':'device',getActiveWorkbook:()=>{if(activeWorkbook?.isCurrent())return activeWorkbook;const name=readRawSource();return typeof name==='string'&&/\.xls[xm]$/iu.test(name)?{name,origin:'unknown'}:null;},
   editConnection, editName, editLocationRules, editReturnReportProfile,
   editDispatchProfile, editLabelPapers, download, runCombinedWorkbook,
   setStorageNote:value=>{storageNote=value;}, localizers, statusNodes, refresh,
  });
 }

 return {begin,init,refresh,importProfile,exampleConnection,editConnection,forgetSources,locationRules,labelPapers,returnReportProfile,dispatchProfile,cartonProfile,saveCartonMapping,rememberWorkbook,rememberFileOrigin,referenceFileOrigin,setActiveWorkbook,offerWorkbookRetry,waitForProfileImport,isBusy:()=>busy};
}
