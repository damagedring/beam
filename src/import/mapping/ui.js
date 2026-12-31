import { validateOrderLinks } from '../linked-orders.js';
import { mergeLocalProfiles, legacyProfileUpdateCandidates, validProfileLineage, sameProfileContents, profileConnectionSignature, cartonConnectionSignature, visibleProfileCount, maxRetainedProfiles, validatePhysicalGrades, validateDataEntry, validateWorkPreferences } from './profiles.js';
import { recognizedColumns, planColumnRecognition } from './column-recognition.js';
import { createMappingPreferences } from './profile-preferences.js';
import { createMappingDialog } from './dialog.js';
import { attachProfileShelf } from './profile-shelf.js';

export function createMappingUI({
 document, storage, performance, isEnglish, isImportBusy,
 MappingCore, returnChannelExact, returnChannelKey, returnChannelValues,
 returnChannelFormText, returnChannelFormValues, returnChannelInputLimit,
 defaultInspectionWorkspace, cartonProfiles, validateCartonMappings,
 returnReportFields, validateReturnReportProfile, dispatchFields,
 validateDispatchProfile, validateLabelPapers, locationTypeKey,
 Engine, readWorkbook, applyLiveChannelProfile, runCombinedWorkbook,
 uiConfirm, download, draw, localizeError=value=>value, readRawSource=()=>null, readLocationRows=()=>[],
}) {
 const KEY='logistics-local-mapping-v1',kinds=['raw','sku','loc','phoneOrders'];
 const copy=x=>JSON.parse(JSON.stringify(x));
 const blank=()=>({version:1,active:'default',profiles:{default:{name:t('기본 프로필','Default profile'),file:{},paste:{}}}});
 const en=()=>isEnglish();
 const t=(ko,english)=>en()?english:ko;
 function displayProfileName(id,profile=db.profiles[id]){
  const name=profile?.name||'';
  return id==='default'&&['기본 프로필','Default profile'].includes(name)?t('기본 프로필','Default profile'):name;
 }
 function protectedNames(){return [...Object.values(db.profiles).map(p=>p.name),activeWorkbook?.name,lastWorkbook?.file?.name,readRawSource()].filter(v=>typeof v==='string');}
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
 let organizationMode=false, organizationProfile=null;
 const admissions=new WeakMap();
 const compatibility=()=>Error(t('조직 프로필과 자료 열이 일치하지 않아요. 관리자에게 확인해 주세요.','The workbook columns do not match the organization profile. Check with your administrator.'));
 function setOrganizationProfile(value,enabled){
  const saved=value&&validateStore(JSON.parse(value.text));
  if(saved&&Object.keys(saved.profiles).length!==1)throw compatibility();
  organizationMode=enabled;
  const profile=saved?.profiles[saved.active];
  organizationProfile=profile?{saved,name:profile.name,readRecoveryCatalog:profile.file.sku?approvedRecoveryCatalog(profile.file.sku):null,
   admission:Object.freeze({identity:Object.freeze({...value.identity}),destination:value.destination,generation:value.generation})}:null;
  refresh();
 }
 function admitReference(raw,admission){if(raw&&admission)admissions.set(raw,admission);}
 function referenceAdmission(raw){return admissions.get(raw);}
 function organizationCartonProfile(){
  if(!organizationMode)return null;
  const profile=organizationProfile?.saved.profiles[organizationProfile.saved.active];
  return {admission:organizationProfile?.admission,mappings:profile?.cartonMappings??{},
   readRecoveryCatalog:organizationProfile?.readRecoveryCatalog??null};
 }
 function approvedRecoveryCatalog(saved){
  return async (read,fallback)=>{
   let absent=false;
   const parsed=await read({
    selectSheets({sheets}){
     const exact=sheets.filter(sheet=>sheet.name===saved.sheetName);
     const comparable=MappingCore.comparableHeader(saved.sheetName);
     const matches=exact.length?exact:sheets.filter(sheet=>MappingCore.comparableHeader(sheet.name)===comparable);
     if(matches.length>1)throw compatibility();
     if(!matches.length){absent=true;throw compatibility();}
     return [{kind:'sku',sheetIndex:matches[0].index}];
    },
    selectColumns({rows}){
     const result=MappingCore.reconnectRows(saved,rows);
     if(!result.ok)throw compatibility();
     return result.mapping;
    },
   },MappingCore).catch(error=>{if(!absent)throw error;return null;});
   return parsed?.sku?.length?parsed.sku:fallback;
  };
 }
 let driveProfiles=new Set(),activeWorkbook=null;const pairedOrigins=new WeakMap(),fileOrigins=new WeakMap();
 let db=blank(),storageNote='',busy=false,statusNodes=[],localizers=[],storageAvailable=null,profileImport=null,lastWorkbook=null,notifyProfile=null,lastProfileNotice='';
 function rememberFileOrigin(file,origin){if(file&&origin==='drive')fileOrigins.set(file,'drive');}
 function referenceFileOrigin(file){return fileOrigins.get(file)||'device';}
 function setActiveWorkbook(name,origin,isCurrent,file){activeWorkbook=name?{name,origin,isCurrent,file,profileId:db.active,profileName:db.profiles[db.active].name,connection:profileConnectionSignature(db.profiles[db.active])}:null;refresh();}
 let workbookEditor,observedStorage;
 function changedStorage(){
  let current;
  try{current=storage().getItem(KEY);}
  catch{return;} // Session-only storage remains supported.
  if(observedStorage!==undefined&&current!==observedStorage)return current;
 }
 function checkEditorStorage(){
  if(changedStorage()!==undefined)
   throw Error(t('다른 창에서 프로필이 변경됐어요. 다시 불러오세요.','The profile changed in another window. Reload it before saving.'));
 }
 function bindWorkbookEditor(editor){workbookEditor=editor;refresh();}
 function editorTarget(){
  if(organizationMode||busy||!activeWorkbook?.file||!activeWorkbook.isCurrent()||
     activeWorkbook.profileId!==db.active||activeWorkbook.file!==lastWorkbook?.file)return null;
  const active=activeWorkbook;
  let store=db;
  return {
   file:active.file,profile:db.profiles[db.active],role,
   current:()=>!organizationMode&&!busy&&store===db&&active===activeWorkbook&&active.isCurrent()&&lastWorkbook?.file===active.file,
   save(kind,mapping){
    checkEditorStorage();
    if(kind==='outbound'||kind==='inventory')saveCartonMapping(db.active,kind,mapping);
    else{
     const next=copy(db);
     if(kind==='orderLinks')next.profiles[next.active].orderLinks=validateOrderLinks(mapping);
     else next.profiles[next.active].file[kind]=validateProfile(mapping,kind);
     persist(next);
    }
    store=db;
    lastWorkbook.offer=activeProfileChanged()||cartonConnectionSignature(db.profiles[db.active])!==active.cartonSignature;
    refresh();
    return db.profiles[db.active];
   },
   rebind(isCurrent,raw){
    active.isCurrent=isCurrent;
    const source=sessionSources.get(sessionKey('file','raw'));
    if(source?.file===active.file)source.activeRaw=raw;
    refresh();
   },
   connected(){active.cartonSignature=cartonConnectionSignature(db.profiles[db.active]);}
  };
 }
 function activeProfileChanged(store=db){return !!(activeWorkbook?.isCurrent()&&(activeWorkbook.profileId!==store.active||activeWorkbook.connection!==profileConnectionSignature(store.profiles[store.active])));}
 function rememberWorkbook(file,reusable){lastWorkbook=reusable?{file,offer:false}:null;refresh();}
 function offerWorkbookRetry(){if(lastWorkbook)lastWorkbook.offer=true;}
 function reportReferenceConflict(file,profileName,canRetry){
  if(canRetry&&lastWorkbook?.file===file)offerWorkbookRetry();
  storageNote=t('연결하지 않음 · ','Not connected · ')+file.name+' · '+profileName+
   t(' · 기존 검수는 그대로예요. 올바른 파일이나 프로필을 선택하세요.',' · Existing inspection kept. Choose the intended file or profile.');
  refresh();
 }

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
 function validateStore(input,{local=false}={}){
  if(!input||input.version!==1||typeof input.active!=='string'||!input.profiles||typeof input.profiles!=='object'||Array.isArray(input.profiles))throw Error(t('지원하지 않는 프로필 파일입니다.','Unsupported profile file.'));
  const lineages=new Set();const entries=Object.entries(input.profiles);if(!entries.length||entries.length>(local?maxRetainedProfiles:50)||visibleProfileCount(input.profiles)>50)throw Error(t('프로필은 1~50개까지 가능합니다.','Between 1 and 50 profiles are supported.'));const out={version:1,active:input.active,profiles:Object.create(null)},names=new Set();
  for(const [id,profile] of entries){if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||['__proto__','prototype','constructor'].includes(id)||!profile||typeof profile.name!=='string'||!profile.name.trim()||profile.name.length>100)throw Error('Invalid profile identity');if(names.has(profile.name))throw Error('Duplicate profile names');names.add(profile.name);if(profile.archived!==undefined&&(!local||profile.archived!==true))throw Error('Invalid archived profile');if(profile.lineage!==undefined){if(!validProfileLineage(profile.lineage)||lineages.has(profile.lineage))throw Error('Invalid profile lineage');lineages.add(profile.lineage);}const dest={name:profile.name,file:{},paste:{},...(profile.lineage?{lineage:profile.lineage}:{}),...(profile.archived?{archived:true}:{}),...(profile.workPreferences===undefined?{}:{workPreferences:validateWorkPreferences(profile.workPreferences)}),...(profile.locationRules===undefined?{}:{locationRules:validateLocationRules(profile.locationRules)}),...(profile.labelPapers===undefined?{}:{labelPapers:validateLabelPapers(profile.labelPapers)}),...(profile.returnReport===undefined?{}:{returnReport:validateReturnReportProfile(profile.returnReport)}),...(profile.dispatchProfile===undefined?{}:{dispatchProfile:validateDispatchProfile(profile.dispatchProfile)}),...(profile.cartonMappings===undefined?{}:{cartonMappings:validateCartonMappings(profile.cartonMappings)})};
   for(const source of ['file','paste']){const profiles=profile[source];if(!profiles||typeof profiles!=='object'||Array.isArray(profiles))throw Error('Invalid profile collection');for(const [kind,p] of Object.entries(profiles)){if(!kinds.includes(kind))throw Error('Invalid mapping role');dest[source][kind]=validateProfile(p,kind);}}
   if(profile.orderLinks!==undefined)dest.orderLinks=validateOrderLinks(profile.orderLinks);
   if(profile.dataEntry!==undefined)dest.dataEntry=validateDataEntry(profile.dataEntry);
   if(profile.physicalGrades!==undefined)dest.physicalGrades=validatePhysicalGrades(profile.physicalGrades);
   out.profiles[id]=dest;
  }if(!Object.hasOwn(out.profiles,out.active)||out.profiles[out.active].archived)throw Error('Invalid active profile');return out;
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
   if(storageNote&&document.getElementById('dataDialog')?.open)notifyProfile(storageNote,/\[PROFILE-|연결하지 않음|Not connected|취소|cancelled/i.test(storageNote)?'warning':'info');
  }
 }
 function persist(next,successNote){
  // Commit to the current window first. Browser storage is optional and never decides which mapping this window uses.
  db=copy(next);
  try{const encoded=JSON.stringify(driveProfiles.size?{...db,driveProfiles:[...driveProfiles]}:db);storage().setItem(KEY,encoded);if(storage().getItem(KEY)!==encoded)throw Error('readback mismatch');observedStorage=encoded;storageAvailable=true;}
  catch{storageAvailable=false;}
  storageNote=(successNote||'')+(storageAvailable?(successNote?'':t('이 브라우저에 저장됨 · 작업 JSON과 별도','Saved in this browser · separate from work JSON')):(successNote?' · ':'')+profileDiagnostic('PROFILE-SESSION','브라우저 저장 불가. 현재 창에서는 적용되고, 창을 다시 열면 JSON을 불러와야 해요.','Browser storage unavailable. This window can still use the profile. Import the JSON again after reopening.'));refresh();
 }
 function storeForExport(){
  const next=copy(db);let changed=false;
  for(const profile of Object.values(next.profiles))if(!profile.archived&&!profile.lineage){profile.lineage=crypto.randomUUID();changed=true;}
  if(changed)persist(next);return {...db,profiles:Object.fromEntries(Object.entries(db.profiles).filter(([,p])=>!p.archived))};
 }
 function load(){
  let encoded;
  try{encoded=storage().getItem(KEY);observedStorage=encoded;}
  catch{storageAvailable=false;storageNote=profileDiagnostic('PROFILE-SESSION','브라우저 저장 불가. 프로필 JSON을 불러오면 현재 창에서 바로 쓸 수 있어요.','Browser storage unavailable. Import a profile JSON to use it in this window.');return;}
  try{if(encoded){const parsed=JSON.parse(encoded);db=validateStore(parsed,{local:true});if(Array.isArray(parsed.driveProfiles))driveProfiles=new Set(parsed.driveProfiles.filter(id=>typeof id==='string'&&Object.hasOwn(db.profiles,id)));}}catch{storageNote=profileDiagnostic('PROFILE-RECOVER','브라우저에 저장된 프로필을 읽지 못했어요. 프로필 JSON을 불러오세요.','The browser-saved profile could not be read. Import the profile JSON.');}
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
 const modal=createMappingDialog({document,node,t,getProfileName:()=>displayProfileName(db.active),getNotify:()=>notifyProfile,localizeError});
 function option(select,value,label){select.append(node('option',label,{value:String(value)}));}
 const {validateLocationRules,locationRules,labelPapers,returnReportProfile,dispatchProfile,cartonProfile,saveCartonMapping,
  editLocationRules,editLabelPapers,editReturnReportProfile,editDispatchProfile,workPreferences,editWorkPreferences}=createMappingPreferences({
  getStore:()=>db,changedStorage,readLocalStore:raw=>validateStore(JSON.parse(raw),{local:true}),isBusy:()=>busy,copy,modal,node,t,option,persist,refresh,draw,onError:message=>{storageNote=localizeError(message);refresh();},
  defaultInspectionWorkspace,cartonProfiles,validateCartonMappings,returnReportFields,validateReturnReportProfile,
  dispatchFields,validateDispatchProfile,validateLabelPapers,locationTypeKey,readLocationRows,
 });
 function activeInspectionProfile(){
  const profile=organizationMode
   ?organizationProfile?.saved.profiles[organizationProfile.saved.active]
   :db.profiles[db.active];
  return profile;
 }
 function physicalGrades(){return validatePhysicalGrades(activeInspectionProfile()?.physicalGrades);}
 function returnReferenceHeaders(){
  const profile=activeInspectionProfile();
  return profile?.file?.raw?.headerNames??profile?.paste?.raw?.headerNames;
 }
 function dataEntry(){
  const profile=activeInspectionProfile(),grades=physicalGrades(),config=validateDataEntry(profile?.dataEntry);
  if(grades.length)config.fields.unshift({id:'grade',name:t('실물 등급','Physical Grade'),type:'enum',required:config.gradeRequired,options:grades.map(g=>g.code)});
  return {...config,grades,profile,edit:organizationMode?null:editPhysicalGrades};
 }
 async function editPhysicalGrades(){
  if(busy||organizationMode)return;
  const active=db.active,profile=db.profiles[active],previous=physicalGrades();
  try {
   const {value,config}=await modal(t('데이터 입력','Data Entry'),body=>{
    body.className='entry-settings';
    body.append(node('p',t('현장 등급 코드를 한 줄에 하나씩 입력하세요. 같은 코드를 두 상태에 쓸 수 없어요.',
     'Enter one site grade code per line. A code cannot be used for both conditions.'),{className:'small'}));
    const controls=[['SELLABLE',t('가용 등급','Sellable grades')],['NON_SELLABLE',t('불용 등급','Non-sellable grades')]].map(([condition,caption])=>{
     const label=node('label'),field=node('textarea',undefined,{rows:4,spellcheck:false,maxLength:21000,
      value:previous.filter(grade=>grade.condition===condition).map(grade=>grade.code).join('\n')});
     label.append(node('span',caption),field);body.append(label);return {condition,field};
    });
    const saved=validateDataEntry(profile.dataEntry),rows=new Set();
    function check(label,checked,parent=body){
     const box=node('input',undefined,{type:'checkbox',checked}),wrap=node('label',undefined,{className:'entry-check'});
     wrap.append(box,node('span',label));parent.append(wrap);return box;
    }
    const grade=check(t('실물 등급 필수','Require Physical Grade'),saved.gradeRequired);
    const confirm=check(t('입력 완료 확인','Confirm entry'),saved.confirm);
    const list=node('div'),add=node('button',t('+ 필드','+ Field'),{type:'button'});
    body.append(list,add);
    function append(field){
     const row=node('div',undefined,{className:'entry-definition'});
     const name=node('input',undefined,{value:field.name,placeholder:t('필드 이름','Field name'),maxLength:80});
     const type=node('select'),options=node('textarea',undefined,{rows:2,placeholder:t('선택값을 한 줄에 하나씩 입력','One option per line'),value:field.options.join('\n')});
     for(const [value,label] of [['text',t('텍스트','Text')],['code',t('코드','Code')],['number',t('숫자','Number')],['date',t('날짜','Date')],['enum',t('목록','List')]])type.append(node('option',label,{value}));
     name.setAttribute('aria-label',t('필드 이름','Field name'));
     type.setAttribute('aria-label',t('입력 형식','Field type'));
     options.setAttribute('aria-label',t('목록 값','List options'));
     type.value=field.type;
     type.onchange=()=>options.hidden=type.value!=='enum';type.onchange();
     row.append(name,type);
     const required=check(t('필수','Required'),field.required,row);
     const remove=node('button',t('삭제','Remove'),{type:'button'});
     const read=()=>({id:field.id,name:name.value.trim(),type:type.value,required:required.checked,
      options:type.value==='enum'?options.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):[]});
     remove.onclick=()=>{rows.delete(read);row.remove();};
     rows.add(read);row.append(remove,options);list.append(row);
     return name;
    }
    saved.fields.forEach(append);
    add.onclick=()=>append({id:'f-'+crypto.randomUUID(),type:'text',name:'',options:[],required:false}).focus();
    return ()=>{
     let config;
     try{config=validateDataEntry({confirm:confirm.checked,gradeRequired:grade.checked,fields:[...rows].map(read=>read())});}
     catch{throw Error(t('필드 이름과 목록 값을 확인하세요. 중복 없이 최대 128개까지 추가할 수 있어요.','Check field names and options. Use up to 128 unique fields.'));}
     try{return {config,value:validatePhysicalGrades(controls.flatMap(({condition,field})=>
       field.value.split(/\r?\n/u).map(code=>code.trim()).filter(Boolean).map(code=>({code,condition}))))};}
     catch{throw Error(t('중복 등급과 코드 길이를 확인하세요. 최대 500개, 코드당 40자예요.','Check duplicate grades and code lengths. Use up to 500 codes, 40 characters each.'));}
    };
   },t('저장','Save'));
   if(organizationMode||db.active!==active||db.profiles[active]!==profile)return;
   const next=copy(db);
   if(config.fields.length||config.confirm||config.gradeRequired)next.profiles[active].dataEntry=config;
   else delete next.profiles[active].dataEntry;
   if(value.length)next.profiles[active].physicalGrades=value;
   else delete next.profiles[active].physicalGrades;
   persist(next);
  }catch(error){if(error.name!=='AbortError'){storageNote=localizeError(error.message);refresh();}}
 }
 function colLetter(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
 async function sameWorkbookBytes(a,b){
  if(!a||!b||!Number.isSafeInteger(a.size)||a.size!==b.size||typeof a.slice!=='function'||typeof b.slice!=='function')return false;
  try{
   for(let offset=0;offset<a.size;offset+=1024*1024){
    const [left,right]=await Promise.all([a.slice(offset,offset+1024*1024).arrayBuffer(),b.slice(offset,offset+1024*1024).arrayBuffer()]);
    const x=new Uint8Array(left),y=new Uint8Array(right);
    if(x.length!==y.length||x.some((value,index)=>value!==y[index]))return false;
   }
   return true;
  }catch{return false;}
 }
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
 async function begin(kind,sourceType,{onReview=null,canChangeProfile=false,autoProfile=false,pairedProfile=null,workbookFile=null}={}){
  if(busy)throw Error(t('다른 가져오기가 진행 중입니다.','Another import is in progress.'));
  if(kind!==null&&!kinds.includes(kind))throw Error('Invalid mapping kind');if(!['file','paste'].includes(sourceType))throw Error('Invalid mapping source');
  const canonical=organizationMode?organizationProfile:null;
  if(organizationMode&&(!canonical||pairedProfile))throw compatibility();
  busy=true;refresh();const sourceStore=canonical?.saved||pairedProfile||db,staged=copy(sourceStore),captured=new Map();
  let mode=sourceStore.active,profiles=staged.profiles[mode][sourceType],previous=sourceStore.profiles[mode],finished=false,owner=mode,profileNote='';
  function remember(k,sheetName,preview,mapping){captured.set(k,{sheetName,header:preview[mapping.headerRow].slice(),headerRow:mapping.headerRow});return mapping;}
  function end(){if(finished)return;finished=true;busy=false;refresh();}
  async function review(reason,open){onReview?.(reason,true);try{return await open();}finally{onReview?.(reason,false);}}
  async function reviewProfilePair(sheets,selectedKinds,previewSheet){
   // Worksheet names suggest a profile; they do not establish which operation owns the workbook.
   if(!workbookFile||!canChangeProfile||canonical||pairedProfile)return;
   const connected=activeWorkbook?.isCurrent()&&activeWorkbook.profileId===mode&&!activeProfileChanged(sourceStore)&&activeWorkbook.file;
   if(connected&&(connected===workbookFile||await sameWorkbookBytes(connected,workbookFile)))return;
   const choices=Object.entries(sourceStore.profiles).filter(([id,profile])=>id!==mode&&!profile.archived&&profile.file.raw&&
    !resolveSavedSheets(sheets,selectedKinds,profile.file).confirmKinds.length);
   if(!choices.length)return;
   const current=resolveSavedSheets(sheets,selectedKinds,previous.file);
   const currentFits=!!previous.file.raw&&!current.confirmKinds.length;
   if(currentFits&&typeof previewSheet==='function'){
    let compatible=true;
    for(const {kind,sheetIndex} of current.reused){
     const saved=previous.file[kind];
     let match;
     try{match=MappingCore.reconnectRows(saved,await previewSheet(sheetIndex));}
     catch(error){if(error?.name==='AbortError')throw error;compatible=false;break;}
     if(!match.ok||kind==='raw'&&saved.returnChannelReviewed!==true&&!Object.hasOwn(match.mapping.columns,'returnChannel')){compatible=false;break;}
    }
    if(compatible)return;
   }
   const id=await review('profile',()=>modal(t('RAW에 사용할 프로필','Profile for this RAW'),body=>{
    const summary=node('p',undefined,{className:'mapping-pair-file'});
    summary.append(node('span','RAW'),node('strong',workbookFile.name));body.append(summary);
    body.append(node('p',currentFits?t('현재 프로필의 열 연결을 확인해야 해요. 이 RAW에 사용할 프로필을 선택해 주세요.','The current profile columns need review. Choose a profile for this workbook.'):
     t('현재 프로필과 시트 이름이 달라요. 이 RAW에 사용할 프로필을 확인해 주세요.','Worksheet names differ from the current profile. Confirm which profile to use.')));
    const label=node('label',t('사용할 프로필','Profile to use')),select=node('select');
    select.setAttribute('aria-label',t('사용할 프로필','Profile to use'));
    option(select,'',t('프로필 선택','Select a profile'));
    option(select,mode,previous.name+(currentFits?t(' · 현재 선택',' · selected'):t(' · 시트 직접 확인',' · review sheets')));
    for(const [profileId,profile] of choices)option(select,profileId,profile.name);
    label.append(select);body.append(label);
    return ()=>{
     if(!select.value)throw Error(t('이 파일에 사용할 프로필을 선택해 주세요.','Choose a profile for this workbook.'));
     return select.value;
    };
   },t('이 프로필로 연결','Connect with this profile'),false,previous.name));
   if(id===mode)return;
   mode=owner=staged.active=id;previous=sourceStore.profiles[id];profiles=staged.profiles[id][sourceType];
   profileNote=t('선택한 프로필로 연결 완료','Connected with the selected profile');
  }
  const hooks={
   orderLinks:()=>canonical?[]:staged.profiles[mode].orderLinks,
   // Organization-mapped sources retain strict admission. A local operator
   // may deliberately confirm the exact stored order IDs for this import only.
   ...(!canonical&&sourceType==='file'?{async confirmLongNumericOrderIdentifiers({count,first}){
    const message=t('16자리 이상 숫자 주문번호 셀이 '+count+'개 있어요. 첫 위치: '+first.sheet+' · '+first.row+'행 '+first.column+'열. Excel은 15자리 이후 숫자를 잃을 수 있습니다. 파일에 기록된 값만 사용하며 사라진 자릿수는 복구할 수 없습니다. 원본 주문번호와 모두 대조한 경우에만 연결하세요.',
       count+' numeric order ID cells have 16 or more digits. First: '+first.sheet+' · Row '+first.row+', column '+first.column+'. Excel may have changed digits after the 15th. Beam uses only the stored values and cannot recover lost digits. Connect only after checking all affected IDs against the original source.');
    return review('precision',()=>uiConfirm(message,{title:t('긴 주문번호 확인','Verify long order IDs'),accept:t('원본 대조 완료 · 연결','Source verified · Connect')}));
   }}:{}),
   async selectSheets({sheets,wantedKind,previewSheet}){
    const selectedKinds=wantedKind?[wantedKind]:kinds;
    if(!wantedKind&&workbookFile&&visibleProfileCount(sourceStore.profiles)>1)await reviewProfilePair(sheets,selectedKinds,previewSheet);
    // Optional roles not configured in an existing profile remain unselected.
    const {reused,confirmKinds}=resolveSavedSheets(sheets,selectedKinds,profiles);
    if(reused.length&&!confirmKinds.length)return reused;
    if(canonical)throw compatibility();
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
    const usable=mapping=>k!=='raw'||known?.returnChannelReviewed===true||Object.hasOwn(mapping.columns,'returnChannel');
    const accept=mapping=>{
     profiles[k]=MappingCore.makeProfile(k,sheetName,preview,mapping);
     return remember(k,sheetName,preview,mapping);
    };
    if(known){
     reconnect=MappingCore.reconnectRows(known,preview);
     if(reconnect.ok&&usable(reconnect.mapping))return accept(reconnect.mapping);
    }
    if(canonical)throw compatibility();
    const {inferred,canApply}=planColumnRecognition(k,preview,known,MappingCore);
    if(canApply&&(!known||sourceType==='file'&&autoProfile)){
     return accept({headerRow:inferred.headerRow,columns:inferred.columns,
      ...(k==='raw'?{returnChannelReviewed:true,returnChannelValues:known?.returnChannelValues}:{}),
     });
    }
    const mapping=await review('columns',()=>modal(role(k)+' · '+t('열 연결','Column mapping'),body=>{
     if(sheetName)body.append(node('p',sheetName));if(k==='raw'&&reconnect?.ok)body.append(node('p',profileDiagnostic('MAP-CHANNEL','저장한 열은 연결했어요. B2B/B2C 구분 열만 확인해 주세요.','Saved columns are mapped. Review only the B2B/B2C category column.')));if(reconnect&&!reconnect.ok)body.append(node('p','[MAP-COLUMNS] '+localizeError(reconnect.reason),{className:'mapping-error'}));if(!known)body.append(node('p',profileDiagnostic('MAP-NO-COLUMNS','이 자료에 저장된 열 연결이 없어요. 제목 행과 사용할 열을 한 번 선택해 주세요.','This role has no saved columns. Select a header row and map the columns once.')));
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
     function populate(){
      const values=header.value===''?[]:preview[Number(header.value)];
      for(const select of Object.values(selects)){
       select.replaceChildren();option(select,'',t('연결 안 함','Not mapped'));
       values.forEach((v,c)=>{if(String(v??''))option(select,c,colLetter(c)+' · '+String(v));});
       select.disabled=header.value==='';
      }
      const saved=known?MappingCore.knownColumns(known,values).columns:{};
      const found=recognizedColumns(k,values,known,saved);
      for(const [id,i] of Object.entries(found))if(selects[id])selects[id].value=String(i);
      const matched=Object.keys(found), missing=known?Object.keys(known.headerNames).filter(id=>!Object.hasOwn(found,id)):[];
      const onlyChannel=k==='raw'&&known&&known.returnChannelReviewed!==true&&!matched.includes('returnChannel');
      const review=known&&Object.keys(saved).length>0;
      for(const [id,label] of Object.entries(labels))label.hidden=!!(review&&
       ((Object.hasOwn(saved,id)&&!(id==='returnChannel'&&onlyChannel))||(!Object.hasOwn(known.headerNames,id)&&!(id==='returnChannel'&&onlyChannel))));
      reveal.hidden=!review;
      matchInfo.hidden=!matched.length;
      if(matched.length)matchInfo.textContent=t(
       missing.length?'확실한 열 '+matched.length+'개는 채웠어요. 나머지 '+missing.length+'개만 확인해 주세요.':'확실한 열 '+matched.length+'개를 채웠어요. 빠진 항목만 확인해 주세요.',
       missing.length?matched.length+' columns filled. Review the remaining '+missing.length+'.':matched.length+' columns filled. Review only the missing fields.');
     }
     reveal.onclick=()=>{for(const label of Object.values(labels))label.hidden=false;reveal.hidden=true;};
     let channelInputs=null;
     if(k==='raw'){
      const help=node('p',t('한 그룹에 여러 코드가 있으면 쉼표로 구분하세요. 원본 값이 B2B / B2C라면 기본값을 그대로 두세요.','Separate multiple codes in the same group with commas. Keep the defaults if the source uses B2B / B2C.'));
      channelInputs={};fieldBox.append(help);for(const key of ['b2b','b2c']){const label=node('label',key.toUpperCase()+t(' 원본 값',' source value')),input=node('input',undefined,{type:'text',maxLength:returnChannelInputLimit,value:returnChannelFormText(known?.returnChannelValues?.[key],key.toUpperCase())});label.append(input);fieldBox.append(label);channelInputs[key]=input;}
      selects.returnChannel.onchange=()=>{for(const input of Object.values(channelInputs))input.disabled=selects.returnChannel.value==='';};
     }
     header.onchange=()=>{populate();selects.returnChannel?.onchange?.();};const suggested=reconnect?.mapping?.headerRow??reconnect?.headerRow??inferred?.headerRow;if(Number.isInteger(suggested))header.value=String(suggested);header.onchange();if(k==='loc')body.append(node('p',t('위치 유형 열이 없으면 유형 미확인으로 가져옵니다. 피킹 위치로 추정하지 않습니다.','Without a location-type column, type stays unknown. Picking locations are not inferred.')));
     return async ()=>{if(header.value==='')throw Error(t('헤더 행을 선택하세요.','Select the header row.'));const headerRow=Number(header.value),columns={};for(const [id,s] of Object.entries(selects))if(s.value!=='')columns[id]=Number(s.value);const valid=MappingCore.validateColumns(k,preview[headerRow],columns);
      const removed=known?Object.keys(known.headerNames).filter(id=>!Object.hasOwn(valid,id)):[];
      const protectsOriginal=autoProfile&&sourceType==='file'&&k==='raw'&&!!previous.file.raw;
      const result={headerRow,columns:valid,...(k==='raw'?{returnChannelReviewed:true}:{}),...(channelInputs&&Object.hasOwn(valid,'returnChannel')?{returnChannelValues:known?.returnChannelValues?.exact===true&&MappingCore.knownColumns(known,preview[headerRow]).columns.returnChannel===valid.returnChannel&&['b2b','b2c'].every(k=>channelInputs[k].value===returnChannelFormText(known.returnChannelValues[k],k.toUpperCase()))?known.returnChannelValues:returnChannelFormValues(channelInputs.b2b.value,channelInputs.b2c.value)}:{})};MappingCore.makeProfile(k,sheetName,preview,result);
      if(removed.length&&!protectsOriginal&&!await uiConfirm(t('연결하지 않은 기존 열 '+removed.length+'개를 이 프로필에서 해제할까요?','Remove '+removed.length+' previously mapped fields from this profile?')))throw Error(t('빠진 열을 연결하거나, 연결 해제를 확인해 주세요.','Reconnect the missing columns or confirm their removal.'));
      return result;};
    },undefined,canChangeProfile,previous.name));
    profiles[k]=MappingCore.makeProfile(k,sheetName,preview,mapping);return remember(k,sheetName,preview,mapping);
   }
  };
  return {hooks,admission:canonical?.admission,get cartonMappings(){return staged.profiles[owner].cartonMappings;},profileName:()=>staged.profiles[owner].name,assertAuthority(){
   if(!finished&&!canonical&&autoProfile&&sourceType==='file')checkEditorStorage();
   if(canonical&&(!organizationProfile||canonical.admission.generation!==organizationProfile.admission.generation||
      canonical.admission.identity.fileId!==organizationProfile.admission.identity.fileId))throw compatibility();
  },prepareProfile(file,hasRaw){
   if(finished)throw Error('Mapping transaction ended');
   if(canonical||!autoProfile||sourceType!=='file'||!hasRaw||!captured.has('raw'))return;
   const props=[...captured.keys()];
   const changedSchema=props.some(k=>previous.file[k]&&!sameConnection(previous.file[k],profiles[k]));
   if(changedSchema){
    const fileConnections=Object.fromEntries(props.map(k=>[k,profiles[k]]));
    const match=Object.entries(sourceStore.profiles).find(([id,p])=>id!==mode&&!p.archived&&
     JSON.stringify(p.orderLinks??[])===JSON.stringify(previous.orderLinks??[])&&props.every(k=>sameConnection(p.file[k],fileConnections[k])));
    staged.profiles[mode]=previous;
    if(match){
     owner=match[0];
     staged.profiles[owner].file={...staged.profiles[owner].file,...fileConnections};
    }else{
     if(visibleProfileCount(staged.profiles)>=50||Object.keys(staged.profiles).length>=maxRetainedProfiles)throw Error(t('저장할 수 있는 프로필은 최대 50개예요. 기존 프로필과 같은 구조의 RAW를 선택해 주세요.','Up to 50 profiles can be saved. Choose a workbook that matches an existing profile.'));
     do{owner='p_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10);}while(Object.hasOwn(staged.profiles,owner));
     staged.profiles[owner]={name:workbookProfileName(staged,file),file:fileConnections,paste:{},...(previous.orderLinks?{orderLinks:previous.orderLinks}:{})};
     profileNote=t('새 프로필 연결 완료','New profile connected');
    }
    staged.active=owner;
   }else if(mode==='default'&&!Object.keys(previous.file).length&&!Object.keys(previous.paste).length&&!previous.locationRules){
    staged.profiles[mode].name=workbookProfileName(staged,file,mode);
    profileNote=t('새 프로필 연결 완료','New profile connected');
   }
  },commit(original){if(finished)throw Error('Mapping transaction ended');
   if(canonical){end();return;}
   if(pairedProfile||owner!==sourceStore.active)forgetSources();
   if(pairedProfile)driveProfiles=pairedOrigins.get(pairedProfile)||driveProfiles;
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
  }catch(e){if(e.name!=='AbortError')storageNote=localizeError(e.message);}finally{busy=false;refresh();}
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
     catch(error){if(token===revision){feedback.textContent=localizeError(error.message);loadSource.hidden=entry.source!=='file';pasteSource.hidden=entry.source!=='paste';}}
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
     catch(error){feedback.textContent=localizeError(error.message);}
    });
    loadSource.onclick=()=>file.click();
    file.onchange=async()=>{
     const picked=file.files[0];file.value='';if(!picked)return;
     const entry=selected(),preferred=chosenName()||undefined,token=++revision;loading=true;feedback.textContent=t('원본 열 읽는 중…','Reading workbook columns…');
     try{const result=await inspectProfileSource(picked,entry.kind,entry.profile);if(token!==revision)return;stateBySource.set(entry,{file:picked,header:result.header,codes:new Map()});populateColumns(preferred);feedback.textContent=t('원본의 열 목록을 불러왔어요.','Workbook columns loaded.');}
     catch(error){if(token===revision)feedback.textContent=localizeError(error.message);}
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
    try{applied=await applyLiveChannelProfile(updated.liveSource,updated.revised);}catch(error){applyError=localizeError(error.message);}
   }
   if(applied&&activeWorkbook?.file&&updated.liveSource?.file===activeWorkbook.file){
    activeWorkbook.connection=profileConnectionSignature(next.profiles[next.active]);
    if(updated.liveSource.isCurrent)activeWorkbook.isCurrent=updated.liveSource.isCurrent;
   }
   const reconnect=activeProfileChanged(next);
   if(reconnect)offerWorkbookRetry();
   persist(next,!reconnect&&!applyError&&!applied?t('선택한 연결을 저장했어요.','Mapping saved.'):applied?t('저장했어요. B2B/B2C 검색에 적용됐고, 검수 기록은 유지했어요.','Saved and applied to B2B/B2C search. Inspection records are unchanged.'):applyError?t('설정만 저장했어요. 기준 데이터는 그대로예요. 보관된 RAW를 다시 연결해 주세요.','Profile saved, reference data unchanged. Reconnect the retained workbook.')+' · '+applyError:t('선택한 연결을 저장했어요. 보관된 원본을 다시 연결하면 적용돼요.','Mapping saved. Reconnect the retained source to apply it.'));
   return true;
  }catch(e){if(e.name!=='AbortError')storageNote=localizeError(e.message);return false;}finally{busy=false;refresh();}
 }
 async function archiveProfile(){
  if(busy||organizationMode||visibleProfileCount(db.profiles)<2)return false;
  const id=db.active,profile=db.profiles[id];
  if(activeWorkbook?.isCurrent()&&activeWorkbook.profileId===id){
   storageNote=t('현재 RAW와 연결된 프로필은 삭제할 수 없어요. 먼저 다른 RAW를 연결하세요.','The profile connected to the current RAW cannot be deleted. Connect another RAW first.');refresh();return false;
  }
  if(!activeWorkbook?.isCurrent()&&typeof readRawSource()==='string'&&/\.xls[xm]$/iu.test(readRawSource())){
   storageNote=t('현재 RAW의 연결 프로필을 확인한 뒤 삭제하세요.','Confirm the profile connected to the current RAW before deleting.');refresh();return false;
  }
  busy=true;refresh();
  try{
   await modal(t('프로필 삭제','Delete profile'),body=>{
    body.append(node('p',profile.name),node('p',t('목록에서 삭제합니다. 연결된 이전 검수와 설정은 유지되며 나중에 복원할 수 있어요.','Remove this profile from the active list. Historical inspections and settings are kept and can be restored.')));
    return ()=>true;
   },t('삭제','Delete'));
   if(db.active!==id||db.profiles[id]!==profile)return false;
   const next=copy(db);next.profiles[id].archived=true;
   next.active=Object.keys(next.profiles).find(key=>!next.profiles[key].archived);
   if(lastWorkbook&&activeWorkbook?.isCurrent())lastWorkbook.offer=activeProfileChanged(next);
   persist(next,t('프로필을 목록에서 삭제했어요. 이전 검수는 유지됩니다.','Profile removed from the list. Previous inspections are retained.'));
   return true;
  }catch(error){if(error.name!=='AbortError')storageNote=localizeError(error.message);return false;}
  finally{busy=false;refresh();}
 }
 async function restoreProfile(){
  if(busy||organizationMode||visibleProfileCount(db.profiles)>=50)return false;
  const archived=Object.entries(db.profiles).filter(([,p])=>p.archived);
  if(!archived.length)return false;
  busy=true;refresh();
  try{
   const id=await modal(t('삭제한 프로필 복원','Restore deleted profile'),body=>{
    const label=node('label',t('복원할 프로필','Profile to restore')),select=node('select');
    select.setAttribute('aria-label',t('복원할 프로필','Profile to restore'));
    for(const [key,p]of archived)option(select,key,p.name);
    select.value=archived[0][0];label.append(select);body.append(label);return ()=>select.value;
   },t('복원','Restore'));
   if(!db.profiles[id]?.archived)return false;
   const next=copy(db);delete next.profiles[id].archived;
   persist(next,t('프로필을 복원했어요.','Profile restored.'));
   return true;
  }catch(error){if(error.name!=='AbortError')storageNote=localizeError(error.message);return false;}
  finally{busy=false;refresh();}
 }
 function chooseProfile(id){
  if(busy||!Object.hasOwn(db.profiles,id)||db.profiles[id].archived||id===db.active)return false;
  const next=copy(db);next.active=id;
  if(activeWorkbook?.isCurrent()&&!activeProfileChanged(next)&&lastWorkbook?.file===activeWorkbook.file)lastWorkbook.offer=false;
  else offerWorkbookRetry();
  persist(next,t('선택한 프로필은 다음 파일에 적용돼요.','The selected profile applies to the next file.'));
  return true;
 }
 function importProfile(f,{withWorkbook=false,workbookName=''}={}){
  if(organizationMode&&f){
   storageNote=t('이 작업 공간은 관리자 프로필을 사용해요.','This workspace uses the administrator profile.');
   refresh();return false;
  }
  if(!f||busy)return false;
  return loadProfile(f,withWorkbook,workbookName);
 }
 async function loadProfile(f,withWorkbook,workbookName){
   let settleImport;profileImport=new Promise(resolve=>{settleImport=resolve;});
   busy=true;storageNote=t('프로필 JSON 확인 중…','Reading profile JSON…');refresh();
   let applied=false;
   try{
    const incoming=await readProfileFile(f),legacy=legacyProfileUpdateCandidates(db,incoming);
    const lineageUpdate=Object.values(incoming.profiles).some(p=>p.lineage&&Object.values(db.profiles).some(local=>local.lineage===p.lineage&&!sameProfileContents(local,p)));
    const lineageRestore=Object.values(incoming.profiles).some(p=>p.lineage&&Object.values(db.profiles).some(local=>local.archived&&local.lineage===p.lineage));
    const question=lineageRestore?t('삭제한 기존 프로필을 복원하고 업데이트할까요? 새 복사본을 만들지 않아요.','Restore and update the deleted profile? No new copy will be created.'):
     legacy.length?t('같은 키와 이름의 기존 프로필이 있어요. 업데이트하거나 별도 프로필로 추가하세요. 기존 검수 기록은 유지돼요.','An existing profile has the same key and name. Choose to update it or add a separate profile. Inspection records stay unchanged.'):
     lineageUpdate?t('같은 프로필을 업데이트할까요? 프로필 연결은 유지하고 기존 검수 기록은 바꾸지 않아요.','Update the same profile? Its identity and inspection records stay unchanged.'):
     withWorkbook?t('새 프로필로 선택한 RAW를 불러올까요? 기존 프로필은 유지하고, RAW가 연결되면 새 프로필을 추가해요.','Use the selected profile for this RAW? Existing profiles stay, and the new selection is saved only after connection.'):
     t('기존 프로필을 유지하고 선택한 프로필을 추가할까요? 연결된 RAW와 검수 기록은 바뀌지 않아요.','Add the selected profile without replacing your saved profiles? The connected RAW and inspection records stay unchanged.');
    const replaceLegacyIds=await modal(t('프로필 가져오기','Import profile'),body=>{
     if(withWorkbook&&workbookName){
      const pair=node('p',undefined,{className:'mapping-pair-file'});
      pair.append(node('span','RAW'),node('strong',workbookName));body.append(pair);
      body.append(node('p',t('선택한 프로필 · ','Selected profile · ')+incoming.profiles[incoming.active].name));
     }
     body.append(node('p',question));
     const controls=legacy.map(({id,name})=>{
      const label=node('label'),select=node('select');
      select.setAttribute('aria-label',t('프로필 처리: ','Profile action: ')+name);
      option(select,'update',t('기존 프로필 업데이트','Update existing profile'));
      option(select,'copy',t('별도 프로필 추가','Add separate profile'));
      select.value='update';label.append(node('span',name),select);body.append(label);return {id,select};
     });
     return ()=>controls.filter(x=>x.select.value==='update').map(x=>x.id);
    },t('불러오기','Import'));
    const merged=mergeLocalProfiles(db,incoming,{replaceLegacyIds});
    if(!merged)throw Error(t('프로필은 최대 50개까지 저장할 수 있어요. 기존 프로필과 검수는 그대로예요.','Up to 50 profiles can be saved. Existing profiles and inspections are unchanged.'));
    for(const id of merged.origins)if(!merged.store.profiles[id].lineage)merged.store.profiles[id]={...merged.store.profiles[id],lineage:crypto.randomUUID()};
    applied=true;
    const nextOrigins=new Set([...driveProfiles].filter(id=>Object.hasOwn(merged.store.profiles,id)));
    for(const id of merged.origins)if(fileOrigins.get(f)==='drive')nextOrigins.add(id);else nextOrigins.delete(id);
    if(withWorkbook){pairedOrigins.set(merged.store,nextOrigins);storageNote='';return merged.store;}
    driveProfiles=nextOrigins;
    if(merged.store.active!==db.active)forgetSources();
    if(!activeWorkbook?.isCurrent()||activeProfileChanged(merged.store)||cartonConnectionSignature(db.profiles[db.active])!==cartonConnectionSignature(merged.store.profiles[merged.store.active]))offerWorkbookRetry();
    else if(lastWorkbook?.file===activeWorkbook.file)lastWorkbook.offer=false;
    const count=fileMappingCount(incoming.profiles[incoming.active]);
    persist(merged.store,count?t('프로필 적용 완료 · 저장된 Excel 시트 '+count+'개','Profile applied · '+count+' saved Excel worksheets'):t('프로필을 적용했어요. 첫 파일에서 연결할 시트를 골라 주세요.','Profile applied. Choose the worksheets on the first import.'));
   }catch(e){storageNote=e.name==='AbortError'?t('가져오기를 취소했어요. 기존 프로필을 유지합니다.','Import cancelled. Existing profiles retained.'):localizeError(e.message);}
   finally{busy=false;profileImport=null;settleImport(applied);refresh();if(applied&&!withWorkbook)document.getElementById(lastWorkbook?.offer?'retryCombinedWorkbook':'openWorkbook')?.focus({preventScroll:true});}
   return applied;
 }
 function init(onNotice=null){
  notifyProfile=onNotice;
  load();
  attachProfileShelf({
   document, performance, getStore:()=>db, storeForExport,displayProfileName, isBusy:()=>busy, getLastWorkbook:()=>lastWorkbook, isImportBusy,
   node, t, role, chooseProfile, fileMappingCount, savedConnections,
   organization:()=>organizationMode?{name:organizationProfile?.name}:null,
   getProfileOrigin:()=>driveProfiles.has(db.active)?'drive':'device',getActiveWorkbook:()=>{if(activeWorkbook?.isCurrent())return {...activeWorkbook,needsReconnect:activeProfileChanged()};const name=readRawSource();return typeof name==='string'&&/\.xls[xm]$/iu.test(name)?{name,origin:'unknown'}:null;},
   getEditor:()=>workbookEditor?.available()?workbookEditor:null,
   editConnection, editName, archiveProfile, restoreProfile, editLocationRules, editReturnReportProfile, editPhysicalGrades,
   editDispatchProfile, editLabelPapers, editWorkPreferences, download, runCombinedWorkbook,
   setStorageNote:value=>{storageNote=value;}, localizers, statusNodes, refresh,
  });
 }

 function refreshLanguage(){
  storageNote=storageAvailable===true?t('이 브라우저에 저장됨 · 작업 JSON과 별도','Saved in this browser · separate from work JSON'):
   storageAvailable===false?profileDiagnostic('PROFILE-SESSION','브라우저 저장 불가. 현재 창에서는 적용되고, 창을 다시 열면 JSON을 불러와야 해요.','Browser storage unavailable. This window can still use the profile. Import the JSON again after reopening.'):'';
  refresh();
 }
 return {editorTarget,bindWorkbookEditor,begin,init,refresh,refreshLanguage,protectedNames,importProfile,setOrganizationProfile,referenceAdmission,admitReference,organizationCartonProfile,
  organizationMode:()=>organizationMode,activeWorkbookUsesOtherProfile:()=>activeProfileChanged(),exampleConnection,editConnection,forgetSources,dataEntry,physicalGrades,returnReferenceHeaders,locationRules,labelPapers,returnReportProfile,workPreferences:()=>organizationMode?validateWorkPreferences(activeInspectionProfile()?.workPreferences):workPreferences(),dispatchProfile,cartonProfile,saveCartonMapping,rememberWorkbook,rememberFileOrigin,referenceFileOrigin,setActiveWorkbook,offerWorkbookRetry,reportReferenceConflict,waitForProfileImport,isBusy:()=>busy};
}
