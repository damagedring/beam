export function attachProfileShelf({
 document, performance, getStore, storeForExport, displayProfileName=(id,p)=>p.name, isBusy, getLastWorkbook, isImportBusy,
 node, t, role, chooseProfile, fileMappingCount, savedConnections,
 getEditor=()=>null, editConnection, editName, archiveProfile, restoreProfile, editLocationRules, editReturnReportProfile, editPhysicalGrades,
 editDispatchProfile, editLabelPapers, editWorkPreferences, download, runCombinedWorkbook,
 setStorageNote, localizers, statusNodes, refresh, getProfileOrigin, getActiveWorkbook, organization=()=>null,
}) {
  const shelf=document.getElementById('profileShelf'),details=document.getElementById('dataProfileDetails'),dialog=document.getElementById('dataDialog');
  if(!shelf||!details)return;
  const top=node('div',undefined,{className:'profile-shelf-heading'});
  const title=node('h3','',{id:'profileShelfTitle'});
  const page=node('span','',{className:'profile-shelf-page'});page.setAttribute('aria-hidden','true');
  const openWorkbook=document.getElementById('openWorkbook');
  const shelfTools=node('span',undefined,{className:'profile-shelf-tools'});
  shelfTools.append(page,openWorkbook);top.append(title,shelfTools);
  const row=node('div',undefined,{className:'profile-shelf-row'});
  const prev=node('button',undefined,{type:'button',className:'profile-shelf-arrow'});prev.append(icon('back'));
  const next=node('button',undefined,{type:'button',className:'profile-shelf-arrow'});next.append(icon('forward'));
  const rail=node('div',undefined,{className:'profile-documents'});
  const activeInfo=node('p','',{className:'profile-active-info',id:'profileActiveConnection'});activeInfo.setAttribute('role','status');
  const status=node('p','',{className:'small profile-storage-note beam-notice-source'});status.setAttribute('role','status');
  statusNodes.push(status);row.append(prev,rail,next);
  const retry=node('button','',{id:'retryCombinedWorkbook',type:'button',className:'profile-workbook-button profile-retry-workbook'});
  retry.setAttribute('aria-describedby','profileActiveConnection');
  retry.onclick=()=>{if(getLastWorkbook()?.offer&&!isBusy())void runCombinedWorkbook(getLastWorkbook().file,{retry:true});};
  shelf.append(top,row,activeInfo,retry,status);
  let direction=0,gesture=null,suppressUntil=0,wheelAt=-Infinity,wheelDistance=0,wheelUsed=false;
  const entries=()=>Object.entries(getStore().profiles).filter(([,p])=>!p.archived);
  const activeIndex=list=>list.findIndex(([id])=>id===getStore().active);
  function activate(index,focusDocument=false){
   const list=entries(),here=activeIndex(list),target=list[index];
   if(organization()||!target||isBusy()||index===here)return;
   direction=Math.sign(index-here);
   if(chooseProfile(target[0])&&focusDocument)rail.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
  }
  function slide(by,focusDocument=false){activate(activeIndex(entries())+by,focusDocument);}
  prev.onclick=()=>slide(-1);next.onclick=()=>slide(1);
  dialog.addEventListener('keydown',event=>{
   if(organization()||event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||isBusy()||entries().length<2)return;
   if(event.target?.closest?.('input, textarea, select, [contenteditable]'))return;
   const onDocument=rail.contains(document.activeElement);
   const move={ArrowLeft:-1,ArrowRight:1};
   if(Object.hasOwn(move,event.key)){event.preventDefault();slide(move[event.key],onDocument);}
   else if(onDocument&&(event.key==='Home'||event.key==='End')){event.preventDefault();activate(event.key==='Home'?0:entries().length-1,true);}
  });
  row.addEventListener('pointerdown',event=>{
   if(event.pointerType==='touch'&&event.isPrimary&&!isBusy()&&entries().length>1)gesture={id:event.pointerId,x:event.clientX,y:event.clientY};
  });
  row.addEventListener('pointercancel',event=>{if(gesture?.id===event.pointerId)gesture=null;});
  row.addEventListener('pointerup',event=>{
   if(gesture?.id!==event.pointerId)return;
   const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;gesture=null;
   if(Math.abs(dx)<34||Math.abs(dx)<Math.abs(dy)*1.3)return;
   suppressUntil=performance.now()+350;slide(dx<0?1:-1,rail.contains(document.activeElement));
  });
  row.addEventListener('click',event=>{
   if(event.detail&&performance.now()<suppressUntil){event.preventDefault();event.stopPropagation();}
  },true);
  row.addEventListener('wheel',event=>{
   if(event.ctrlKey||event.metaKey||isBusy()||entries().length<2)return;
   const dx=event.shiftKey&&!event.deltaX?event.deltaY:event.deltaX;
   const dy=event.shiftKey&&!event.deltaX?0:event.deltaY;
   if(Math.abs(dx)<=Math.abs(dy)*1.3||!dx)return;
   if(event.cancelable)event.preventDefault();
   if(event.timeStamp-wheelAt>170){wheelUsed=false;wheelDistance=0;}
   wheelAt=event.timeStamp;
   if(wheelUsed)return;
   wheelDistance+=dx*(event.deltaMode===1?16:event.deltaMode===2?160:1);
   if(Math.abs(wheelDistance)>=34){wheelUsed=true;slide(Math.sign(wheelDistance),rail.contains(document.activeElement));}
  },{passive:false});
  const group=node('div',undefined,{className:'mapping-controls profile-management'});
  const named=node('strong','',{className:'profile-management-name'});
  const mappings=node('ul',undefined,{className:'profile-mapping-list'});
  const actions=node('div',undefined,{className:'profile-actions'});
  const io=node('div',undefined,{className:'profile-json-actions'});
  function icon(id){
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
   const role={rename:'edit',out:'download',back:'chevron-left',forward:'chevron-right'}[id]||id;
   svg.setAttribute('class','beam-ui-icon');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
   use.setAttribute('href','#beam-glyph-'+role);svg.append(use);return svg;
  }
  function action(parent,ko,english,fn,symbol=null,id='',blocked=()=>false){
   const button=node('button',undefined,{type:'button'}),caption=node('span','');if(id)button.id=id;
   if(symbol)button.append(icon(symbol));button.append(caption);parent.append(button);button.onclick=fn;
   localizers.push(()=>{caption.textContent=t(ko,english);button.disabled=isBusy()||blocked();});
   return button;
  }
  action(actions,'열 연결 편집','Edit column mapping',()=>getEditor()?getEditor().open():editConnection(),'columns','',()=>!savedConnections().length);
  const advanced=action(actions,'구분값·붙여넣기 설정','Category codes and paste settings',editConnection);
  localizers.push(()=>{advanced.hidden=!getEditor();});
  action(actions,'이름 변경','Rename',editName,'rename');
  action(actions,'프로필 삭제','Delete profile',archiveProfile,null,'archiveProfileButton',()=>!!organization()||entries().length<2);
  const restore=action(actions,'삭제한 프로필 복원','Restore deleted profiles',restoreProfile,null,'restoreProfileButton',()=>!!organization()||entries().length>=50);
  localizers.push(()=>{restore.hidden=!Object.values(getStore().profiles).some(p=>p.archived);});
  action(actions,'기본 작업 및 복구 화면','Primary work and recovery',editWorkPreferences,null,'workPreferencesButton',()=>!!organization());
  action(actions,'위치 표시 규칙','Location display rules',editLocationRules,null,'locationRulesButton');
  action(actions,'반품 보고 메시지','Return report message',editReturnReportProfile,null,'returnReportProfileButton');
  action(actions,'실물 등급','Physical grades',editPhysicalGrades,null,'physicalGradesProfileButton',()=>!!organization());
  action(actions,'출고 명세서','Shipment summary',editDispatchProfile,null,'dispatchProfileButton');
  action(actions,'라벨 용지','Label paper',editLabelPapers);
  action(io,'JSON 내보내기','Export JSON',()=>{
   if(isBusy())return;download('mapping-profiles.json',JSON.stringify(storeForExport(),null,2),'application/json');
   setStorageNote(t('프로필 다운로드 요청됨 · 파일 저장 여부를 확인하세요.','Profile download requested · verify the saved file.'));refresh();
  },'out');
  group.append(named,mappings,actions,io);details.append(group);
  const fileOrigins=document.getElementById('referenceFileOrigins');
  const profileChip=fileOrigins?.querySelector('[data-reference-kind=profile] .reference-file-chip');
  const rawChip=fileOrigins?.querySelector('[data-reference-kind=raw] .reference-file-chip');
  let depth=()=>{};
  if(profileChip&&rawChip){
   const pencil=node('button',undefined,{type:'button',id:'editRawWorkbook'});
   pencil.append(icon('edit'));rawChip.append(pencil);
   pencil.onclick=()=>getEditor()?.open();
   const back=node('button',undefined,{type:'button',id:'profileDepthBack'});
   back.append(icon('back'));dialog.querySelector('.dialog-heading').prepend(back);
   const heading=document.getElementById('dataDialogTitle');
   let parentTitle;
   depth=child=>{
    if(child===dialog.classList.contains('profile-depth'))return;
    dialog.classList.toggle('profile-depth',child);
    if(child){parentTitle=heading.textContent;details.open=true;}
    heading.textContent=child?t('연결 프로필 관리','Manage connection profiles'):parentTitle;
    if(!child)details.open=false;
    (child?back:profileChip).focus();
   };
   profileChip.onclick=()=>{if(!organization())depth(true);};
   profileChip.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();profileChip.click();}};
   back.onclick=()=>depth(false);
   dialog.addEventListener('close',()=>depth(false));
   dialog.addEventListener('cancel',e=>{if(dialog.classList.contains('profile-depth')){e.preventDefault();depth(false);}});
   document.getElementById('rawImportMode').addEventListener('change',refresh);
   const unavailable=node('p','',{className:'small'});
   fileOrigins.after(unavailable);
   localizers.push(()=>{
    const shared=organization(),workbook=getActiveWorkbook();
    const editable=!!getEditor()&&document.getElementById('rawImportMode').value==='replace';
    pencil.hidden=!editable;pencil.disabled=isImportBusy();
    pencil.title=pencil.ariaLabel=t('RAW 수정','Edit RAW');
    back.ariaLabel=t('뒤로','Back');
    profileChip.tabIndex=shared?-1:0;
    profileChip.setAttribute('role',shared?'group':'button');
    unavailable.hidden=!!shared||editable||!workbook?.name;
    unavailable.textContent=t('RAW를 수정하려면 연결한 프로필과 원본 파일을 다시 선택하세요.','To edit RAW, reselect the connected profile and original workbook.');
    dialog.classList.toggle('raw-available',editable&&!getEditor().keepManual());
   });
  }
  function paintSource(kind,name,origin){
   const pair=fileOrigins?.querySelector('[data-reference-kind='+kind+']');if(!pair)return;
   const label=pair.querySelector('strong'),source=pair.querySelector('.reference-origin');
   label.textContent=name||t('불러온 파일 없음','No file loaded');label.title=name||'';
   pair.dataset.origin=origin||'none';
   const hasIcon=origin==='drive'||origin==='device',glyph=source.querySelector('svg');
   glyph.toggleAttribute('hidden',!hasIcon);
   if(hasIcon)glyph.querySelector('use').setAttribute('href','#beam-glyph-reference-'+origin);
   source.querySelector('span').textContent=origin==='drive'?'Google Drive':origin==='device'?t('이 기기','This device'):origin==='mixed'?t('여러 파일','Multiple files'):origin==='unknown'?t('출처 미확인','Source unknown'):t('출처 없음','No source');
  }
  dialog.addEventListener('toggle',()=>{if(dialog.open)refresh();});
  localizers.push(()=>{
   const list=entries(),index=activeIndex(list),profile=list[index][1],name=displayProfileName(list[index][0],profile),files=fileMappingCount(profile);
   retry.hidden=!getLastWorkbook()?.offer;retry.disabled=isBusy();
   retry.title=t('현재 프로필: ','Selected profile: ')+name;
   retry.textContent=getLastWorkbook()?.offer?t('이 프로필로 다시 연결: ','Reconnect with this profile: ')+getLastWorkbook().file.name:'';
   title.textContent=t('사용 중인 파일','Active files');
   const shared=organization();
   row.hidden=activeInfo.hidden=details.hidden=!!shared;
   paintSource('profile',shared?shared.name:name,shared?(shared.name?'drive':null):getProfileOrigin());
   const workbook=getActiveWorkbook();paintSource('raw',workbook?.name,workbook?.origin);
   page.textContent=list.length>1?(index+1)+' / '+list.length:'';page.hidden=!!shared||list.length===1;
   const workbookLabel=shared?t('RAW 불러오기','Import workbook'):t('RAW 또는 프로필 불러오기','Import workbook or profile');
   const fileTypes=document.getElementById('referenceFileTypes'), picker=document.getElementById('workbookFile');
   if(shared){
    picker.accept='.xlsx,.xlsm';picker.multiple=false;
    const allowed=t('RAW 엑셀은 이 브라우저에서만 읽어요.','The RAW workbook is read on this browser.');
    fileTypes.dataset.ko='RAW 엑셀은 이 브라우저에서만 읽어요.';
    fileTypes.dataset.en='The RAW workbook is read on this browser.';
    fileTypes.textContent=allowed;
   }
   openWorkbook.setAttribute('aria-label',workbookLabel);openWorkbook.title=workbookLabel;
   openWorkbook.disabled=isBusy()||isImportBusy();
   row.dataset.count=String(Math.min(list.length,3));
   prev.hidden=next.hidden=list.length===1;
   for(const [button,edge,label] of [[prev,index===0,t('이전 프로필','Previous profile')],[next,index===list.length-1,t('다음 프로필','Next profile')]]){
    button.setAttribute('aria-label',label);button.setAttribute('aria-disabled',String(isBusy()||edge));button.disabled=isBusy();
   }
   rail.replaceChildren();
   for(const offset of [-1,0,1]){
    const item=list[index+offset];
    if(!item&&list.length===1)continue;
    const slot=node('div',undefined,{className:'profile-document-slot'});
    if(item){
     const [id,p]=item,active=id===getStore().active,name=displayProfileName(id,p);
     const button=node('button',undefined,{type:'button',className:'profile-document'});
     const glyph=node('span',undefined,{className:'profile-file-icon'});
     glyph.setAttribute('aria-hidden','true');glyph.append(node('span','JSON',{className:'profile-file-type'}));
     button.append(glyph,node('span',name,{className:'profile-document-name'}));button.title=name;
     if(active)button.setAttribute('aria-current','true');
     button.disabled=isBusy();button.onclick=()=>active?depth(true):activate(index+offset,true);slot.append(button);
    }
    rail.append(slot);
   }
   if(direction){const selected=rail.querySelector('[aria-current="true"]');selected?.classList.add(direction>0?'profile-doc-from-right':'profile-doc-from-left');direction=0;}
   activeInfo.replaceChildren(node('span',name+' · ',{className:'beam-sr'}),node('span',files?t('저장된 시트 '+files+'개',files+' saved worksheets'):t('저장된 시트 연결 없음','No saved worksheet mappings')));
   if(!shared&&workbook?.profileName&&(workbook.needsReconnect||workbook.profileId!==getStore().active))
    activeInfo.append(node('span',t(' · 현재 RAW는 ', ' · Active RAW uses ')+workbook.profileName+
     t('에 연결됨. 변경한 설정을 적용하려면 보관된 RAW를 다시 연결하세요.','; reconnect the retained RAW to apply the changed settings.')));
   named.textContent=name;mappings.replaceChildren();
   const saved=savedConnections();
   for(const {source,kind,profile:mapping} of saved){
    const line=node('li');line.append(node('span',role(kind)),node('small',source==='file'?(mapping.sheetName||'Excel'):t('붙여넣기','Paste')));mappings.append(line);
   }
   for(const link of profile.orderLinks??[]){
    const line=node('li');
    line.append(node('span',link.headerNames.id?t('원주문 조회','Original order lookup'):t('반품 연락처','Return contacts')),node('small',link.sheetName));
    mappings.append(line);
   }
   if(!saved.length&&!profile.orderLinks?.length)mappings.append(node('li',t('아직 저장된 연결이 없어요.','No saved mappings yet.'),{className:'profile-empty-mapping'}));
  });
  refresh();

}
