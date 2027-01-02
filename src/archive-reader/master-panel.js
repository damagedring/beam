import {protectedArchives} from '../inspection-archive/frame.js';
import {createMasterManager} from '../master-archive/manager.js';
import {guardFocusedAction} from '../ui/action-confirmation.js';
import {makeMasterCatalog,masterWords} from './master-catalog.js';

export function attachMasterPanel({document,window,exchange,l,download,opener}){
 const el=(tag,text,cls='')=>{const node=document.createElement(tag);node.className=cls;if(text!==undefined)node.textContent=text;return node;};
 const button=(value,action,guarded=false)=>{
  const b=el('button',value,guarded?'work-folder-primary':'work-folder-tertiary');
  b.type='button';b.onclick=action;
  if(guarded){guardFocusedAction(b);b.title=l('키보드: Ctrl+Enter','Keyboard: Ctrl+Enter');}
  return b;
 };
 const field=(label,{type='text',accept,multiple=false,value='',area=false,maxLength=200}={})=>{
  const wrap=el('label',undefined,'work-folder-review-field'),input=el(area?'textarea':'input');
  if(!area)input.type=type;
  if(type==='file'){input.accept=accept??'.beam';input.multiple=multiple;}
  else{input.value=value;input.maxLength=maxLength;input.autocomplete='off';}
  wrap.append(el('span',label),input);
  return {wrap,input};
 };
 const picker=(label,choices)=>{
  const wrap=el('label',undefined,'work-folder-review-field'),input=el('select');
  for(const [value,text] of choices){const option=el('option',text);option.value=value;input.append(option);}
  wrap.append(el('span',label),input);
  return {wrap,input};
 };
 const dialog=el('dialog',undefined,'beam-portable-dialog'),heading=el('div',undefined,'dialog-heading');
 const title=el('h2',l('통합 .beam 보관함','Master .beam archive')),body=el('div',undefined,'beam-portable-body');
 const status=el('p',undefined,'beam-portable-status');
 status.setAttribute('role','status');title.id='beamMasterArchiveTitle';title.tabIndex=-1;dialog.setAttribute('aria-labelledby',title.id);
 let lifetime=null,busy=false,refreshCurrent=null;
 const manager=createMasterManager({exchange,canUse:()=>dialog.open&&!!lifetime&&!lifetime.signal.aborted});
 const dismiss=()=>{lifetime?.abort();body.inert=false;refreshCurrent=null;manager.lock();if(dialog.open)dialog.close();};
 const close=button('×',dismiss);
 close.setAttribute('aria-label',l('닫기','Close'));
 heading.append(title,close);dialog.append(heading,body,status);
 dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
 dialog.addEventListener('close',()=>{if(!dialog.open){body.replaceChildren();status.textContent='';dialog.remove();opener.focus();}});
 window.addEventListener('pagehide',dismiss);
 const {label,workflow}=masterWords(l);
 async function perform(work){
  if(busy||!dialog.open||!lifetime||lifetime.signal.aborted)return;
  busy=true;body.inert=true;status.textContent=l('확인하는 중…','Verifying…');
  const {signal}=lifetime;
  let restore=null;
  try{
   const result=await work(signal);
   if(!signal.aborted){
    status.textContent=typeof result==='string'?result:result?.message??'';
    restore=result?.focus??null;
   }
  }
  catch(error){if(!signal.aborted){if(error?.code==='damaged-member')refreshCurrent?.();status.textContent=label(error?.code??'invalid');}}
  finally{if(!signal.aborted){busy=false;body.inert=false;if(restore?.isConnected)restore.focus();}}
 }
 const keyField=name=>field(name,{type:'file',accept:'.beam-key'});
 function openForm(){
  const code=field(l('보관 작업공간 코드','Archive workspace code'),{maxLength:36});
  const mode=picker(l('통합 파일 암호화','Master encryption'),[['plain',l('꺼짐','Off')],['encrypted',l('켜짐','On')]]);
  const createCode=button(l('새 작업공간 코드','New workspace code'),()=>{code.input.value=exchange.newScope();code.input.focus();});
  const note=el('p');
  const update=()=>{note.textContent=mode.input.value==='plain'?
   l('꺼짐: 파일을 가진 사람은 누구나 검수 기록을 읽을 수 있어요. 암호화된 제출 원본은 잠긴 채로 보관해요.','Off: anyone with this file can read the inspections. Encrypted originals stay locked.'):
   l('켜짐: 목록과 모든 원본을 보호해요. 같은 작업공간의 키를 설정하고 준비하세요.','On: protect the catalog and all originals. Approve recipients and prepare a key for this workspace.');};
  mode.input.onchange=update;update();
  const create=button(l('새 통합 보관함','New master archive'),()=>perform(async()=>{
   manager.newArchive({scope:code.input.value.trim(),mode:protectedArchives?mode.input.value:'plain'});workspace();
  }),true);
  const previous=field(l('기존 통합 파일 (.beam)','Existing master file (.beam)'),{type:'file'});
  const previousKey=keyField(l('통합 파일 열람 키','Master reading key'));
  const reopen=button(l('통합 파일 열기','Open master file'),()=>perform(async signal=>{
   await manager.reopen({file:previous.input.files[0],key:previousKey.input.files[0],signal});workspace();
  }),true);
  body.replaceChildren(el('p',l('한 작업공간의 제출 파일을 모아 원본 그대로 보관하고 찾아요.',
   'Collect and find exact submitted originals within one workspace.')),
  code.wrap,createCode,...(protectedArchives?[mode.wrap]:[]),note,create,el('hr'),previous.wrap,...(protectedArchives?[previousKey.wrap]:[]),reopen);
 }
 function workspace(){
  const counts=el('p',undefined,'beam-portable-protection');
  const quantities=el('p');
  const hint=el('p'),summary=manager.summary();
  const key=keyField(l('통합 파일 열람·검증 키','Master reading and verification key'));
  const child=keyField(l('제출 원본 열람 키','Submitted original reading key'));
  const file=field(l('추가할 제출 파일 (.beam)','Submitted files to add (.beam)'),{type:'file',multiple:true});
  const assign=field(l('암호화가 꺼진 제출 파일을 이 작업공간에 배정해요','Assign unencrypted submissions to this workspace'),{type:'checkbox'});
  const importLog=el('section');
  let batchResults=[],batchCursor=0,batchCounts=null;
  const showImportLog=()=>{
   if(!batchCounts){importLog.replaceChildren();return;}
   const report=el('p',l('이번 묶음 ','This batch: ')+batchCounts.submitted+' · '+
    l('개별 확인 ','Checked ')+batchCounts.checked+' · '+l('중복 ','Duplicates ')+batchCounts.duplicates+' · '+l('보류 ','Pending ')+batchCounts.pending+
    ' · '+l('제외 ','Rejected ')+batchCounts.rejected+
    ((batchCounts.notReadFiles||batchCounts.notReadMembers)?' · '+l('읽지 않은 선택 파일 ','Unprocessed selected files ')+batchCounts.notReadFiles+
     ' · '+l('읽지 않은 내부 기록 ','Unprocessed extracted members ')+batchCounts.notReadMembers:''));
   const list=el('ol',undefined,'beam-portable-list');list.start=batchCursor+1;
   for(const r of batchResults.slice(batchCursor,batchCursor+50)){
    list.append(el('li',[r.source.name??l('선택 파일 ','Selected file ')+r.source.input,
     r.source.member?l('내부 기록 ','Member ')+r.source.member:null,label(r.status),r.hash?.slice(0,10)].filter(Boolean).join(' · ')));
   }
   const before=button(l('가져오기 이전','Previous import results'),()=>{batchCursor-=50;showImportLog();});
   const after=button(l('가져오기 다음','Next import results'),()=>{batchCursor+=50;showImportLog();});
   before.disabled=batchCursor===0;after.disabled=batchCursor+50>=batchResults.length;
   importLog.replaceChildren(report,list,before,after);
  };
  const locked=el('section');
  let lockedCursor=0;
  const onAdd=button(l('제출 파일 추가','Add submitted files'),()=>perform(async signal=>{
   const result=await manager.importFiles({files:file.input.files,key:child.input.files[0],masterKey:key.input.files[0],
    assignPlain:assign.input.checked,signal});
   batchResults=result.results;batchCounts=result.batch;batchCursor=0;showImportLog();
   file.input.value='';assign.input.checked=false;refresh();
  }),true);
  const showLocked=()=>{
   const page=manager.lockedFiles({cursor:lockedCursor,limit:10});
   const heading=el('h3',l('잠긴 제출 파일','Locked submissions'));
   const statuses=el('ul',undefined,'beam-portable-list');
   const rows=page.hashes.map(hash=>{
    const li=el('li');li.append(el('span',hash.slice(0,10)));
    if(protectedArchives)li.append(button(l('잠긴 원본 저장','Save locked original'),()=>perform(async signal=>{
      const result=await manager.extract({hash,key:child.input.files[0],signal});
      if(signal.aborted)return;
      download(result.filename,result.file,'application/octet-stream');
      return l('암호화된 제출 원본 다운로드를 요청했어요.','Encrypted original download requested.');
     }),true));
    if(summary.mode==='encrypted')li.append(button(l('키로 다시 읽기','Retry with key'),()=>perform(async signal=>{
     const {results}=await manager.importFiles({retry:[hash],key:child.input.files[0],signal});
     lockedCursor=0;refresh();return label(results[0]?.status);
    }),true));
    return li;
   });
   statuses.append(...rows);
   const prev=button(l('잠긴 파일 이전','Previous locked files'),()=>{lockedCursor=Math.max(0,lockedCursor-10);showLocked();});
   const next=button(l('잠긴 파일 다음','Next locked files'),()=>{if(page.next!==null){lockedCursor=page.next;showLocked();}});
   prev.disabled=!lockedCursor;next.disabled=page.next===null;
   locked.hidden=!page.total;locked.replaceChildren(heading,statuses,prev,next);
  };
  const save=button(l('새 통합 파일 저장','Save new master file'),()=>perform(async signal=>{
   const result=await manager.save({key:key.input.files[0],signal});
   if(signal.aborted)return;
   download(result.filename,result.file,'application/octet-stream');refresh();
   return l('새 파일 다운로드를 요청했어요. 이전 파일은 그대로예요.','New download requested. The previous file is unchanged.');
  }),true);
  const verify=button(l('원본 무결성 확인','Verify original bytes'),()=>perform(async signal=>{
   const result=await manager.verify({signal});refresh();
   return result.damaged?l('손상된 근거는 집계에서 제외했어요.','Damaged evidence is excluded from counts.'):
    l('포함된 원본 바이트가 일치해요.','Included original bytes match.');
  }));
  const directory=makeMasterCatalog({l,ui:{el,field,button,picker},manager,perform,download,
   key:()=>child.input.files[0],refresh});
  function refresh(){
   const s=manager.summary();
   counts.textContent=l('파일 ','Files ')+s.files+' · '+l('집계 ','Counted ')+s.accepted+' · '+
    l('확인 전 ','Unverified ')+s.provisional+' · '+l('중복 ','Duplicates ')+s.duplicates+' · '+l('검토 ','Review ')+s.pending+' · '+l('잠김 ','Locked ')+s.locked+
    ' · '+l('손상 ','Damaged ')+s.damaged;
   quantities.textContent=l('확인된 수량','Verified units')+': '+(Object.entries(s.units).map(([id,units])=>
    workflow[id]+' '+(units===null?l('안전한 합계 범위 초과','Total exceeds safe range'):units.toLocaleString()+' EA')).join(' · ')||
    l('원본 확인 후 표시','Available after verifying originals'));
   hint.textContent=[s.scope,s.mode==='plain'?l('암호화 꺼짐 · 작성자/출처 미확인','Unencrypted · author and origin unverified'):
    l('암호화 켜짐','Encrypted'),s.indexRebuilt?l('판정 기록으로 목록을 다시 만들었어요.','Catalog rebuilt from the decision journal.'):''].filter(Boolean).join(' · ');
   save.disabled=!protectedArchives&&s.locked>0;
   if(save.disabled)hint.textContent+=' · '+l('잠긴 원본이 있어 새 통합 파일을 저장할 수 없어요. 기존 파일을 보관하세요.',
    'Save on hold because this archive contains locked originals. Keep the existing files.');
   directory.render();showLocked();
  }
  refreshCurrent=refresh;
  body.replaceChildren(hint,counts,quantities,file.wrap,assign.wrap,...(protectedArchives?[child.wrap,key.wrap]:[]),onAdd,importLog,
   el('hr'),...directory.nodes,locked,verify,save,el('p',summary.mode==='plain'?
    l('집계는 지금 선택한 범위에 한해요. 잠긴 파일은 집계하지 않아요.','Counts apply only to this scope. Locked files are not counted.'):
    l('기존 열람 키가 필요한 개별 제출 파일은 해당 키로 열어요.','Protected submissions still require their own reading keys.')));
  refresh();title.focus();
 }
 opener.onclick=()=>{
  if(dialog.open)return;
  lifetime=new AbortController();busy=false;body.inert=false;status.textContent='';
  openForm();document.body.append(dialog);dialog.showModal();title.focus();
 };
}
