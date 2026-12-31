import {cartonConnectionSignature,profileConnectionSignature,validateWorkPreferences,primaryWorkModes,recoveryLandingModes} from "./profiles.js";

export function createMappingPreferences({getStore,changedStorage,readLocalStore,isBusy,copy,modal,node,t,option,persist,refresh,draw,onError,
 defaultInspectionWorkspace,cartonProfiles,validateCartonMappings,
 returnReportFields,validateReturnReportProfile,dispatchFields,validateDispatchProfile,validateLabelPapers,locationTypeKey,readLocationRows}) {
 function validateLocationRules(r){
  if(r===undefined)return {eligibleTypes:[],zoneSeparator:''};
  if(!r||typeof r!=='object'||!Array.isArray(r.eligibleTypes)||r.eligibleTypes.length>100||
   r.eligibleTypes.some(v=>typeof v!=='string'||!v.trim()||v.length>128||/[\r\n]/u.test(v))||
   typeof r.zoneSeparator!=='string'||(r.zoneSeparator&&!/^[-/._:]$/.test(r.zoneSeparator)))throw Error('Invalid location rules');
  return {eligibleTypes:[...new Set(r.eligibleTypes.map(locationTypeKey))],zoneSeparator:r.zoneSeparator};
 }
 function locationRules(){return getStore().profiles[getStore().active]?.locationRules||{eligibleTypes:[],zoneSeparator:''};}
 async function editLocationRules(){
  if(isBusy())return;
  const active=getStore().active,before=locationRules();
  try{
   const value=await modal(t('위치 표시 규칙','Location display rules'),body=>{
    const available=new Map();
    for(const row of readLocationRows()){
     const name=String(row.locationType??'').trim(),key=locationTypeKey(name);
     if(key&&key.length<=128&&!/[\r\n]/u.test(name)&&!available.has(key))available.set(key,name);
    }
    const ordered=[...available.keys()].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const chosen=new Set(before.eligibleTypes);
    const typeLabel=node('label',t('피킹에 사용할 위치 유형','Eligible picking location types'));
    const input=node('select'),list=node('ul',undefined,{className:'location-type-selection'});
    typeLabel.append(input);
    function updateTypes(){
     input.replaceChildren();
     option(input,'',available.size?t('위치 유형 선택','Select a location type'):t('RAW에 연결된 위치 유형 없음','No location types connected from RAW'));
     input.options[0].disabled=true;
     for(const key of ordered)if(!chosen.has(key))option(input,key,available.get(key));
     input.value='';
     input.disabled=input.options.length===1||chosen.size>=100;
     list.replaceChildren();
     for(const key of chosen){
      const name=available.get(key)||key;
      const row=node('li'),remove=node('button','×',{type:'button'});
      const caption=available.has(key)?name:name+t(' · 현재 RAW에 없음',' · Not in current RAW');
      remove.setAttribute('aria-label',t('제거: ','Remove: ')+name);
      remove.onclick=()=>{
       const index=[...chosen].indexOf(key);
       chosen.delete(key);updateTypes();
       (list.querySelectorAll('button')[index]||list.lastElementChild?.querySelector('button')||(!input.disabled?input:body.querySelector('select:not(:disabled)')))?.focus();
      };
      row.append(node('span',caption),remove);list.append(row);
     }
    }
    input.onchange=()=>{if(available.has(input.value)&&chosen.size<100){chosen.add(input.value);updateTypes();if(input.disabled)list.lastElementChild?.querySelector('button')?.focus();}};
    updateTypes();
    const zoneLabel=node('label',t('Zone 열이 없을 때의 구분자 (선택)','Optional separator if no zone is mapped'));
    const sep=node('select');for(const v of ['','-','/','.','_',':'])option(sep,v,v||t('사용 안 함','None'));sep.value=before.zoneSeparator;zoneLabel.append(sep);
    body.append(typeLabel,list,zoneLabel,node('p',t('지정한 유형만 표시합니다. 비워두면 피킹 위치를 표시하지 않습니다. Zone 열이 연결되어 있으면 그 값을 우선합니다.','Only explicitly selected types are shown. Leave blank to hide picking locations. A mapped zone takes priority.'),{className:'small'}));
    return ()=>validateLocationRules({eligibleTypes:[...chosen],zoneSeparator:sep.value});
   },t('저장','Save'));
   if(getStore().active!==active)return;
   const next=copy(getStore());next.profiles[active].locationRules=value;persist(next);draw();
  }catch(e){if(e.name!=='AbortError')onError(e.message);}
 }
 function labelPapers(){return getStore().profiles[getStore().active]?.labelPapers||[];}
 async function editLabelPapers(){
  if(isBusy())return;
  const active=getStore().active;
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
   if(getStore().active!==active)return;
   const next=copy(getStore());next.profiles[active].labelPapers=papers;persist(next);refresh();
  }catch(e){if(e.name!=='AbortError')onError(e.message);}
 }
 function workPreferences(){return validateWorkPreferences(getStore().profiles[getStore().active]?.workPreferences);}
 async function editWorkPreferences(){
  if(isBusy())return;
  const active=getStore().active,previous=workPreferences();
  try{
   const value=await modal(t('기본 작업 및 복구 화면','Primary work and recovery'),body=>{
    const primaryLabel=node('label',t('기본 작업 모드','Primary work mode')),primary=node('select',undefined,{id:'profilePrimaryWork'});
    const names={returns:t('반품','Returns'),outbound:t('출고','Outbound'),inventory:t('재고관리','Inventory')};
    for(const mode of primaryWorkModes)option(primary,mode,names[mode]);primary.value=previous.primary;primaryLabel.append(primary);
    const recoverLabel=node('label',t('작업 복구 후 화면','After recovering work')),recover=node('select',undefined,{id:'profileRecoveryLanding'});
    const choices={original:t('복구한 작업 계속하기','Continue recovered work'),primary:t('기본 작업 런처로 이동','Go to primary work launcher'),ask:t('복구할 때마다 선택','Choose each time')};
    for(const mode of recoveryLandingModes)option(recover,mode,choices[mode]);recover.value=previous.recovery;recoverLabel.append(recover);
    body.append(primaryLabel,recoverLabel,node('p',t('화면만 변경해요. 복구한 검수 기록과 작업 종류는 그대로 남습니다. 특정 작업의 재검수 및 범위 선택 복구는 그 작업에서 계속해요.','Only navigation changes. Recovered records and workflow remain unchanged. Scoped recovery and reinspections continue in their original work.'),{className:'small'}));
    const boxEnabled=node('input',undefined,{type:'checkbox',checked:!!previous.looseBox});
    const boxLabel=node('label');boxLabel.append(boxEnabled,node('span',t('출고·재고 낱개 박스 관리','Outbound and Inventory loose box management')));
    const options=node('div',undefined,{className:'dispatch-profile-options'});options.append(boxLabel);
    const capacityLabel=node('label',t('박스 목표 수량','Target units per box')),capacity=node('input',undefined,{type:'number',min:1,max:200000,value:previous.looseBox?.capacity??20});
    const commandLabel=node('label',t('다음 박스 바코드','Next box barcode')),command=node('input',undefined,{maxLength:200,value:previous.looseBox?.command??'NEXT BOX'});
    capacityLabel.append(capacity);commandLabel.append(command);body.append(options,capacityLabel,commandLabel);
    return ()=>validateWorkPreferences({primary:primary.value,recovery:recover.value,...(boxEnabled.checked?{looseBox:{capacity:Number(capacity.value),command:command.value}}:{})});
   },t('저장','Save'));
   if(getStore().active!==active)return;
   const next=copy(getStore());next.profiles[active].workPreferences=value;persist(next);
  }catch(e){if(e.name!=='AbortError')onError(e.message);}
 }
 function returnReportProfile(){return validateReturnReportProfile(getStore().profiles[getStore().active]?.returnReport);}
 async function editReturnReportProfile(){
  if(isBusy())return;
  const active=getStore().active,previous=returnReportProfile();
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
   if(getStore().active!==active)return;
   const next=copy(getStore());next.profiles[active].returnReport=value;persist(next);
  }catch(e){if(e.name!=='AbortError')onError(e.message);}
 }
 function dispatchProfile(){return {id:getStore().active,...validateDispatchProfile(getStore().profiles[getStore().active]?.dispatchProfile)};}
 function cartonProfile(workspaceId=defaultInspectionWorkspace){
  const {active:id,profiles}=getStore();
  if(workspaceId!==defaultInspectionWorkspace){
   const mappings=cartonProfiles.mappings(workspaceId,id);
   const current=()=>getStore().active===id&&cartonConnectionSignature({cartonMappings:mappings})===
    cartonConnectionSignature({cartonMappings:cartonProfiles.mappings(workspaceId,id)});
   return {id,mappings,current,beginConnection:()=>()=>current()?'save':null};
  }
  const profile=profiles[id],legacy=dispatchProfile().mapping;
  const mappings={...(legacy?{outbound:legacy}:{}),...profile?.cartonMappings};
  function localCurrent(){
   const latest=getStore();
   return latest.active===id&&cartonConnectionSignature(profile)===cartonConnectionSignature(latest.profiles[id]);
  }
  function beginConnection(){
   const before=changedStorage(),store=getStore();
   return (mode,mapping)=>{
    if(store!==getStore()||!localCurrent()||before!==changedStorage())return null;
    if(before===undefined)return 'save';
    // An earlier write by another tab may already contain this exact connection.
    // It never authorizes a write from our older in-memory profile.
    if(!before||!mapping)return null;
    try{
     const durable=readLocalStore(before),saved=durable.profiles[id];
     if(durable.active!==id||saved.lineage!==profile.lineage||!saved.cartonMappings?.[mode]||
        profileConnectionSignature(saved)!==profileConnectionSignature(profile)||
        JSON.stringify(saved.workPreferences?.looseBox)!==JSON.stringify(profile.workPreferences?.looseBox))return null;
     const expected=validateCartonMappings({...mappings,[mode]:mapping});
     const signature=cartonConnectionSignature({cartonMappings:expected});
     if(mappings[mode]&&signature!==cartonConnectionSignature(profile))return null;
     return signature===cartonConnectionSignature(saved)?'reuse':null;
    }catch{return null;}
   };
  }
  return {id,mappings,looseBox:workPreferences().looseBox,beginConnection,
   current:()=>localCurrent()&&changedStorage()===undefined};
 }
 function saveCartonMapping(active,mode,mapping,workspaceId=defaultInspectionWorkspace){
  if(getStore().active!==active||isBusy())return;
  if(workspaceId!==defaultInspectionWorkspace){cartonProfiles.save(workspaceId,active,mode,mapping);return;}
  if(changedStorage()!==undefined)return;
  const next=copy(getStore()),profile=next.profiles[active];
  profile.cartonMappings=validateCartonMappings({...profile.cartonMappings,[mode]:mapping});
  if(mode==='outbound')profile.dispatchProfile=validateDispatchProfile({fields:dispatchProfile().fields,mapping:{sheet:mapping.sheet,headers:mapping.headers}});
  persist(next);
 }
 async function editDispatchProfile(){
  if(isBusy())return;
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
   if(getStore().active!==previous.id)return;
   const next=copy(getStore());next.profiles[previous.id].dispatchProfile=value;persist(next);
  }catch(e){if(e.name!=='AbortError')onError(e.message);}
 }
 return {validateLocationRules,locationRules,labelPapers,returnReportProfile,dispatchProfile,cartonProfile,saveCartonMapping,
  editLocationRules,editLabelPapers,editReturnReportProfile,editDispatchProfile,workPreferences,editWorkPreferences};
}
