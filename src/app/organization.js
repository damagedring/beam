const inviteKey='beam:organization-invite';
const tokenPattern=/^[A-Za-z0-9_-]{32,128}$/;
const safeId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const orgPath=id=>'/api/orgs/'+encodeURIComponent(id);
const roleNames={
 owner:['조직 소유자','Organization owner'],
 site_admin:['현장 관리자','Site manager'],
 brand_admin:['브랜드 관리자','Brand manager'],
 worker:['작업자','Worker'],
};

function folderAddress(value){
 try{
  const url=new URL(String(value||'').trim());
  if(url.origin!=='https://drive.google.com'||url.username||url.password||url.hash||
    !/^\/drive\/folders\/[A-Za-z0-9_-]{1,180}\/?$/.test(url.pathname))return '';
  const list=[...url.searchParams];
  if(list.length!==new Set(list.map(([key])=>key)).size||list.some(([key,value])=>key==='resourcekey'?
    !(/^[A-Za-z0-9_-]{1,200}$/).test(value):key==='usp'?!['drive_link','sharing'].includes(value):true))return '';
  const resourceKey=url.searchParams.get('resourcekey');
  return url.origin+url.pathname.replace(/\/$/,'')+(resourceKey?'?resourcekey='+resourceKey:'');
 }catch{return '';}
}

export function attachOrganization({$,document,window,l,closeFileMenu,notice,canSwitch,delivery}){
 const launcher=$('beamOrganizationLauncher');
 if(launcher?.dataset.enabled!=='1')return {inOrganization:()=>false,authority:()=>null,flush(){},pausedNotice:()=>()=>{}};
 const el=id=>$('beamOrganization'+id);
 const dialog=el('Dialog'),apiStatus=el('Status'),badge=el('Badge'),origin=window.location.origin;
 document.querySelector('body>header')?.after(badge);
 let user=null,selected=null,scope=null,active=null,invite='',busy=false;
 let requestSequence=0,pendingDelivery=false,saveWarning='';
 const incoming=new URL(window.location.href),fragment=new URLSearchParams(incoming.hash.slice(1));
 const queryInvite=incoming.searchParams.get('orgInvite'),fragmentInvite=fragment.get('orgInvite');
 let authResult=incoming.searchParams.get('orgAuth');
 if(queryInvite!==null||fragmentInvite!==null||authResult!==null){
  incoming.searchParams.delete('orgInvite');
  incoming.searchParams.delete('orgAuth');
  if(fragmentInvite!==null){fragment.delete('orgInvite');incoming.hash=fragment.toString();}
  window.history.replaceState(null,'',incoming.pathname+incoming.search+incoming.hash);
 }
 try{invite=window.sessionStorage.getItem(inviteKey)||'';}catch{}
 if(tokenPattern.test(fragmentInvite||queryInvite||''))invite=fragmentInvite||queryInvite;
 if(!tokenPattern.test(invite))invite='';
 function rememberInvite(){try{if(invite)window.sessionStorage.setItem(inviteKey,invite);else window.sessionStorage.removeItem(inviteKey);}catch{}}
 rememberInvite();

 function status(message,type='info'){
  apiStatus.textContent=message;
  apiStatus.dataset.state=type;
  el('Refresh').hidden=type!=='error';
 }
 const scopeName=value=>value.site+' · '+value.brand;
 const caption=value=>value.org+' / '+scopeName(value);
 const labelRole=value=>Object.hasOwn(roleNames,value)?l(...roleNames[value]):'';
 const signedForActive=()=>!active||user?.id===active.memberId;
 const authority=()=>active&&active.memberId===user?.id&&!active.controller.signal.aborted?active.authority:null;
 function renderMode(){
  badge.hidden=!active;
  badge.textContent=active?l('조직 작업: ','Organization work: ')+caption(active)+
   (signedForActive()?'':l(' · 조직 로그인 필요',' · Organization sign-in required'))+(saveWarning?' · '+saveWarning:''):'';
  document.body.dataset.beamWorkMode=active?'organization':'personal';
  el('Current').textContent=active?caption(active):l('개인 모드','Personal mode');
  el('Personal').hidden=!active;
  el('Personal').disabled=!!active&&(busy||!canSwitch());
  el('SwitchHint').hidden=!((active||scope?.canWork)&&!canSwitch());
  el('Retry').hidden=!authority()||!pendingDelivery;
  el('Retry').disabled=busy;
  el('Activate').hidden=!scope?.canWork||!!authority()&&active.orgId===selected?.id&&active.id===scope.id;
  el('Activate').disabled=busy||!canSwitch();
 }
 async function api(path,body,signal){
  const timeout=AbortSignal.timeout(15_000);
  const response=await window.fetch(path,{
   method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
   redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,
   headers:body===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  if(!response.ok)throw Object.assign(Error('organization-response'),{status:response.status});
  return response.json();
 }
 function errorCopy(error){
  if(error.status===401)return l('조직 계정에 다시 로그인해 주세요.','Sign in to the organization account again.');
  if(error.status===403||error.status===404)return l('이 조직, 작업 범위 또는 초대에 접근할 수 없어요.','You do not have access to this organization, work scope or invitation.');
  if(error.status===409)return l('이미 있는 정보와 겹쳐요. 조직 정보를 다시 불러와 확인하세요.','This conflicts with existing information. Reload the organization and check.');
  if(error.status===410)return l('초대가 만료됐거나 이미 사용됐어요.','The invitation has expired or has already been used.');
  if(error.status===400||error.status===422)return l('입력한 정보가 올바른지 확인해 주세요.','Check the information you entered.');
  return l('조직 정보를 처리하지 못했어요. 연결을 확인해 주세요.','Could not update organization data. Check your connection.');
 }
 function fillSelect(control,values,empty,keep=''){
  const option=(value,label)=>{
   const node=document.createElement('option');node.value=value;node.textContent=label;return node;
  };
  control.replaceChildren(option('',empty),...values.map(item=>option(item.value,item.label)));
  if(values.some(item=>item.value===keep))control.value=keep;
  else if(values.length===1)control.value=values[0].value;
 }
 function controls(){
  el('SignIn').hidden=!!user||!!active&&!canSwitch();
  el('Account').hidden=!user;el('Email').textContent=user?.email||'';
  el('InviteIncoming').hidden=!invite;
  el('Accept').hidden=!user;
  el('Accept').disabled=!user||busy;
  el('Manage').hidden=!user;
  el('Select').disabled=el('Scope').disabled=busy;
  el('Logout').disabled=busy||!!active&&!canSwitch();
  renderMode();
 }
 function writeStatus(message){
  if(message)status(message);
 }
 async function task(run,success=''){
  if(busy)return;
  busy=true;
  dialog.setAttribute('aria-busy','true');
  controls();
  status(l('불러오는 중…','Loading…'));
  try{const result=await run();status(typeof success==='function'?success(result):success);}
  catch(error){
   if(error.status===401){
    user=null;showDetail(null);
   }
   status(errorCopy(error),'error');
  }finally{busy=false;controls();dialog.setAttribute('aria-busy','false');}
 }
 function resetInviteOutput(){
  el('InviteOutput').hidden=true;el('InviteLink').value='';
 }
 function emptyList(target,copy){
  const node=document.createElement('p');node.className='small';node.textContent=copy;
  target.replaceChildren(node);
 }
 function renderWorkers(){
  const container=el('Workers');
  if(!scope||!selected)return;
  const details=selected,current=scope;
  const workers=details.workers.filter(worker=>worker.scopeId===current.id);
  if(!workers.length){emptyList(container,l('아직 이 범위에 배정된 작업자가 없어요.','No workers are assigned to this scope yet.'));return;}
  container.replaceChildren(...workers.map(worker=>{
   const section=document.createElement('section');section.className='panel';
   const name=document.createElement('p');name.textContent=worker.email;section.append(name);
   const valid=folderAddress(worker.folderUrl);
   if(valid){
    const link=document.createElement('a');
    link.href=valid;link.target='_blank';link.rel='noopener noreferrer';
    link.textContent=l('공유 드라이브 검수 폴더 열기','Open shared Drive inspection folder');
    link.setAttribute('aria-label',link.textContent+' · '+worker.email);
    section.append(link);
   }else{
    const missing=document.createElement('p');missing.className='small';
    missing.textContent=l('연결된 검수 폴더가 없어요.','No inspection folder is linked.');
    section.append(missing);
   }
   if(current.canManage){
    const expandable=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=l('검수 폴더 링크 지정','Set inspection folder link');expandable.append(summary);
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input'),submit=document.createElement('button');
    input.id='beamWorkerFolder-'+worker.memberId;input.type='url';input.required=true;input.maxLength=400;input.value=valid;input.placeholder='https://drive.google.com/drive/folders/…';
    label.htmlFor=input.id;label.textContent=l('Google Drive 검수 폴더 링크','Google Drive inspection folder link')+' · '+worker.email;
    submit.type='submit';submit.className='full';submit.textContent=l('검수 폴더 연결','Link inspection folder');
    form.append(label,input,submit);expandable.append(form);section.append(expandable);
    form.onsubmit=event=>{
     event.preventDefault();
     const url=folderAddress(input.value);
     if(!url){status(l('Google Drive 폴더 공유 링크를 입력해 주세요.','Enter a Google Drive folder share link.'),'error');return;}
     void task(async()=>{
      await api(orgPath(details.id)+'/folders',{scopeId:current.id,memberId:worker.memberId,url});
      await readDetails(details.id,current.id);
     },l('검수 폴더 링크를 연결했어요.','Inspection folder linked.'));
    };
   }
   return section;
  }));
 }
 function workflowLabel(value){
  switch(value){
   case 'return':return l('반품','Returns');
   case 'outbound':return l('출고','Outbound');
   case 'inventory':return l('재고','Inventory');
   default:return l('검수','Inspection');
  }
 }
 async function readHistory(){
  const dest=el('History');
  if(!selected||!scope||!el('HistoryDetails').open)return;
  const org=selected.id,id=scope.id;
  emptyList(dest,l('검수 이력을 불러오는 중…','Loading inspection history…'));
  try{
   const rows=await api(orgPath(org)+'/history?scopeId='+encodeURIComponent(id));
   if(org!==selected?.id||id!==scope?.id)return;
   if(!rows.length){emptyList(dest,l('아직 이 범위에 검수 이력이 없어요.','No inspection history in this scope yet.'));return;}
   dest.replaceChildren(...rows.map(row=>{
    const note=document.createElement('p');note.className='small';
    const timestamp=new Date(row.at);
    const time=Number.isFinite(timestamp.valueOf())?timestamp.toLocaleString(l('ko-KR','en-US')):'';
    const outcome=row.outcome==='matched'?l('일치','Matched'):l('차이 기록','Discrepancy recorded');
    note.textContent=[time,row.email,workflowLabel(row.workflow),outcome,l('스캔 ','Scans ')+row.scanCount].filter(Boolean).join(' · ');
    return note;
   }));
  }catch(error){if(org===selected?.id&&id===scope?.id)emptyList(dest,errorCopy(error));}
 }
 function showScope(){
  scope=selected?.scopes.find(value=>value.id===el('Scope').value)||null;
  el('Scoped').hidden=!scope;
  el('InviteDetails').hidden=!scope?.canManage;
  fillSelect(el('InviteRole'),(selected?.role==='owner'?['worker','site_admin','brand_admin']:['worker']).map(value=>({value,label:labelRole(value)})),l('역할 선택','Select role'),'worker');
  el('InviteScope').textContent=scope?scopeName(scope):'';
  resetInviteOutput();renderMode();
  if(scope){renderWorkers();void readHistory();}
 }
 function showDetail(detail,keep=''){
  selected=detail;
  el('Detail').hidden=!detail;
  if(!detail){scope=null;renderMode();return;}
  el('Role').textContent=labelRole(detail.role);
  el('ScopeDetails').hidden=detail.role!=='owner';
  fillSelect(el('Scope'),detail.scopes.map(value=>({value:value.id,label:scopeName(value)})),l('작업 범위 선택','Select work scope'),keep);
  showScope();
 }
 async function readDetails(id,keep=''){
  const seq=++requestSequence;
  if(!safeId(id)){showDetail(null);return;}
  const detail=await api(orgPath(id));
  if(seq!==requestSequence||el('Select').value!==id)return;
  showDetail(detail,keep);
 }
 async function readOrganizations(keep=el('Select').value){
  const entries=await api('/api/orgs');
  fillSelect(el('Select'),entries.map(org=>({value:org.id,label:org.name})),l('조직 선택','Select organization'),keep);
  await readDetails(el('Select').value,active?.orgId===el('Select').value?active.id:'');
 }
 async function refresh(){
  await task(async()=>{
   const session=await api('/api/org/session');
   const previous=user;
   user=session.user||null;
   if(previous&&previous.id!==user?.id)active?.controller.abort();
   controls();
   if(user)await readOrganizations();
   else showDetail(null);
   void refreshPending();
  });
 }
 function open(){
  if(dialog.open)return;
  closeFileMenu(false);
  renderMode();
  dialog.showModal();
  el('Close').focus();
  void refresh().then(()=>{
   if(authResult==='failed')status(l('Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.','Google sign-in did not finish. Try again.'),'error');
   if(authResult==='cancelled')status(l('Google 로그인을 취소했어요.','Google sign-in was cancelled.'));
   authResult=null;
  });
 }
 function captureForm(id,run,success){
  const form=el(id);
  form.onsubmit=event=>{
   event.preventDefault();
   if(!form.reportValidity())return;
   void task(run,success);
  };
 }
 launcher.hidden=false;launcher.onclick=open;
 el('Close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{$('fileMenuButton').focus();});
 el('Refresh').onclick=()=>void refresh();
 el('Select').onchange=()=>{showDetail(null);void task(()=>readDetails(el('Select').value));};
 el('Scope').onchange=showScope;
 el('HistoryDetails').ontoggle=()=>void readHistory();
 el('InviteRole').onchange=()=>{
  if(!scope)return;
  const role=el('InviteRole').value;
  el('InviteScope').textContent=role==='site_admin'?l('현장 전체 · ','Entire site · ')+scope.site:
   role==='brand_admin'?l('브랜드 전체 · ','All sites for brand · ')+scope.brand:scopeName(scope);
 };
 el('Activate').onclick=()=>{
  if(!canSwitch()||!scope?.canWork||!selected||!user)return;
  active?.controller.abort();
  const owned=Object.freeze({provider:'organization',destination:JSON.stringify([origin,selected.id,scope.id,user.id]),generation:window.crypto.randomUUID()});
  active={id:scope.id,site:scope.site,brand:scope.brand,orgId:selected.id,org:selected.name,memberId:user.id,authority:owned,controller:new AbortController()};
  saveWarning='';pendingDelivery=false;
  renderMode();dialog.close();void refreshPending();
 };
 el('Personal').onclick=()=>{
  if(!canSwitch())return;
  active?.controller.abort();active=null;pendingDelivery=false;renderMode();dialog.close();
 };
 el('Logout').onclick=()=>{if(active&&!canSwitch())return;void task(async()=>{
  active?.controller.abort();
  await api('/api/org/logout',{});
  active=null;pendingDelivery=false;user=null;showDetail(null);controls();renderMode();resetInviteOutput();
 },l('조직 계정에서 로그아웃했어요.','Signed out of the organization account.'));};
 el('Ignore').onclick=()=>{invite='';rememberInvite();controls();};
 el('Accept').onclick=()=>void task(async()=>{
  if(!user||!invite)return;
  const detail=await api('/api/org/invites/accept',{token:invite});
  invite='';rememberInvite();controls();await readOrganizations(detail.id);
 },l('조직에 가입했어요. 작업을 시작할 범위를 선택하세요.','Joined the organization. Select a scope to start working.'));
 captureForm('Create',async()=>{
  const detail=await api('/api/orgs',{name:el('Name').value.trim()});
  el('Create').reset();el('CreateDetails').open=false;
  await readOrganizations(detail.id);
 },l('조직을 만들었어요.','Organization created.'));
 captureForm('NewScope',async()=>{
  if(!selected||selected.role!=='owner')return;
  const id=selected.id,result=await api(orgPath(id)+'/scopes',{site:el('Site').value.trim(),brand:el('Brand').value.trim()});
  el('NewScope').reset();el('ScopeDetails').open=false;
  await readDetails(id,result.id);
 },l('작업 범위를 추가했어요.','Work scope added.'));
 captureForm('Invite',async()=>{
  if(!selected||!scope?.canManage)return;
  const response=await api(orgPath(selected.id)+'/invites',{email:el('InviteEmail').value.trim(),role:el('InviteRole').value,scopeId:scope.id});
  if(!tokenPattern.test(response.token))throw Error('organization-invitation');
  const target=new URL('/',origin);
  target.hash=new URLSearchParams({orgInvite:response.token}).toString();
  el('InviteLink').value=target.href;
  el('InviteOutput').hidden=false;
  const expiry=new Date(response.expiresAt);
  el('InviteExpiry').textContent=Number.isFinite(expiry.valueOf())?l('만료: ','Expires: ')+expiry.toLocaleString(l('ko-KR','en-US')):'';
 },l('초대 링크를 만들었어요. 메시지는 보내지 않았어요.','Invitation link created. No message was sent.'));
 el('Copy').onclick=async()=>{
  const field=el('InviteLink');
  if(!field.value)return;
  try{await window.navigator.clipboard.writeText(field.value);writeStatus(l('초대 링크를 복사했어요.','Invitation link copied.'));}
  catch{field.focus();field.select();writeStatus(l('링크를 선택했어요. 기기의 복사 메뉴를 사용하세요.','Link selected. Use your device’s copy command.'));}
 };
 if(invite||authResult)open();
 else renderMode();

 function reportSave(assignment,saved){
  if(active!==assignment)return;
  const copy=saved?l('조직 이력에 검수 완료를 기록했어요.','Inspection completion recorded for the organization.'):
   l('조직에 보내지 못했어요. 완료 기록은 이 기기에 남아 있어요.','Could not send to the organization. The completion remains on this device.');
  saveWarning=saved?'':copy;renderMode();
  notice(copy,saved?'info':'warning');
  if(dialog.open)status(copy,saved?'info':'error');
 }
 async function refreshPending(assignment=active){
  if(!assignment||assignment!==active||!authority())return;
  try{
   const entry=await delivery.next(assignment.authority,true);
   if(assignment===active){pendingDelivery=!!entry;renderMode();}
  }catch{/* Retry stays available after a known failure. */}
 }
 async function flush(manual=false){
  const assignment=active;
  const permitted=()=>assignment===active&&authority()&&!assignment.controller.signal.aborted;
  if(!assignment||!permitted())return;
  if(assignment.sending){if(!manual)assignment.wake=true;return;}
  assignment.sending=true;
  let sent=false;
  try{
   while(permitted()){
    const entry=await delivery.next(assignment.authority,manual);
    if(!entry||!permitted())break;
    const eventId=entry.owner.revision;
    const result=await api(orgPath(assignment.orgId)+'/history',{
     scopeId:assignment.id,eventId,actorId:assignment.memberId,log:JSON.parse(entry.text),
    },assignment.controller.signal);
    if(result?.eventId!==eventId)throw Error('organization-acknowledgment');
    await delivery.acknowledge(entry);
    sent=true;
    reportSave(assignment,true);
   }
  }catch(error){
   if(active===assignment){
    pendingDelivery=true;
    if(error.status===401&&user?.id===assignment.memberId){assignment.controller.abort();user=null;showDetail(null);controls();}
    reportSave(assignment,false);
   }
   if(manual)throw error;
  }finally{
   assignment.sending=false;
   void refreshPending(assignment);
   if(assignment.wake&&permitted()){assignment.wake=false;void flush();}
  }
  return sent;
 }
 el('Retry').onclick=()=>void task(()=>flush(true),sent=>sent?l('조직 이력에 검수 완료를 기록했어요.','Inspection completion recorded for the organization.'):'');
 return {inOrganization:()=>!!active,authority,flush:()=>void flush(),pausedNotice(){
  const assignment=active;
  return ()=>reportSave(assignment,false);
 }};
}
