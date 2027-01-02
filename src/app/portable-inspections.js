import {protectedArchives} from '../inspection-archive/frame.js';
import { createLocalArchiveExchange } from '../inspection-archive/local-exchange.js';
import {guardFocusedAction} from '../ui/action-confirmation.js';
import { drawPortableInspection } from '../components/inspection-console/portable-view.js';

const storedProtection='beam-inspection-archive-protection-v1';
const knownMode=value=>value==='plain'||value==='encrypted';

export function attachPortableInspections({document,window,l,download,canUse,exportPreference=false,sharedExchange}){
 const exchange=sharedExchange??createLocalArchiveExchange({origin:window.location.origin,credentials:window.navigator.credentials,canUse});
 const el=(tag,text,cls='')=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;node.className=cls;return node;};
 const dialog=el('dialog',undefined,'beam-portable-dialog'),head=el('div',undefined,'dialog-heading');
 const title=el('h2'),close=el('button','×'),body=el('div',undefined,'beam-portable-body'),status=el('p',undefined,'beam-portable-status');
 title.id='beamPortableTitle';title.tabIndex=-1;close.type='button';status.setAttribute('role','status');
 dialog.setAttribute('aria-labelledby',title.id);
 head.append(title,close);dialog.append(head,body,status);document.body.append(dialog);
 let lifetime,opener,busy=false,scope='',keyGeneration=1;
 const button=(label,action,primary=false)=>{
  const control=el('button',label,primary?'work-folder-primary':'work-folder-tertiary');
  control.type='button';control.onclick=action;return control;
 };
 const dismiss=()=>{lifetime?.abort();if(dialog.open)dialog.close();};
 close.onclick=dismiss;
 dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  refreshPreference=null;
  lifetime?.abort();lifetime=null;exchange.lock();busy=false;
  body.replaceChildren();body.inert=false;status.textContent='';
  if(opener?.isConnected&&opener.getClientRects().length)opener.focus({preventScroll:true});
  opener=null;
 });
 const clear=()=>{exchange.clearAudience();dismiss();};
 window.addEventListener('pagehide',clear);
 // The non-Drive organization client publishes effective mode through chrome.
 // A transition clears even if authority changes back before another action.
 const modes=new window.MutationObserver(mutations=>{
  const active=document.body.dataset.beamWorkMode;
  if(mutations.some(change=>change.oldValue!==null&&change.oldValue!==active)||active==='organization')clear();
 });
 modes.observe(document.body,{attributes:true,attributeFilter:['data-beam-work-mode'],attributeOldValue:true});

 function stage(label,{source,content}){
  if(!canUse())return false;
  refreshPreference=null;
  lifetime?.abort();lifetime=new AbortController();busy=false;body.inert=false;
  if(!dialog.open)opener=source??document.activeElement;
  title.textContent=label;close.setAttribute('aria-label',l('닫기','Close'));
  body.replaceChildren();status.textContent='';
  content(lifetime.signal);
  if(!dialog.open)dialog.showModal();
  title.focus({preventScroll:true});
  return true;
 }
 function field(label,{type='text',area=false,value='',readOnly=false,maxLength=2600}={}){
  const wrap=el('label',undefined,'work-folder-review-field'),input=el(area?'textarea':'input');
  if(!area)input.type=type;
  if(type!=='file'){input.value=value;input.readOnly=readOnly;input.maxLength=maxLength;input.autocomplete='off';input.spellcheck=false;}
  wrap.append(el('span',label),input);
  return {wrap,input};
 }
 function describe(error){
  switch(error?.code){
   case 'unsupported':return l('이 파일 형식 또는 보안 키는 이 브라우저에서 열 수 없어요.','This file version or security key is not supported here.');
   case 'not-beam':return l('빔 검수 기록(.beam) 파일을 선택해 주세요.','Choose a Beam inspection file (.beam).');
   case 'missing-page':case 'missing-lineage':case 'missing-plan':case 'expired':
    return l('검수 근거의 일부가 없거나 보관 기간이 지났어요. 파일을 만들지 않았어요.','Some evidence is missing or expired. No file was prepared.');
   case 'mode-unavailable':return l('설정을 확인하지 못해 저장을 중단했어요.','Save stopped because the setting could not be verified.');
   case 'mode-changed':return l('암호화 설정이 바뀌었어요. 현재 설정으로 다시 저장해 주세요.','Encryption changed. Retry with the current setting.');
   case 'changed':return l('기록이 변경됐어요. 목록에서 다시 열어 주세요.','The record changed. Reopen it from the list.');
   case 'locked':return protectedArchives?l('보관 키 또는 현재 권한을 확인해 주세요.','Check the archive key or current permissions.'):lockedMessage();
   default:return protectedArchives?l('파일을 확인할 수 없어요. 파일과 키를 다시 확인해 주세요.','Could not verify the file. Check it and its key.'):l('파일을 확인할 수 없어요. 원본 파일을 다시 선택해 주세요.','Could not verify this file. Choose the original again.');
  }
 }
 async function action(signal,work){
  if(busy||signal.aborted||!dialog.open)return;
  busy=true;body.inert=true;status.textContent=l('확인하는 중…','Verifying…');
  try{await work();}
  catch(error){if(!signal.aborted)status.textContent=describe(error);}
  finally{if(!signal.aborted){busy=false;body.inert=false;}}
 }
 const flash=message=>{status.textContent=message;};
 const focusThrough=()=>title.focus({preventScroll:true});

 const readPreference=()=>{
  try{
   const raw=window.localStorage.getItem(storedProtection);
   if(raw===null)return null;
   const value=JSON.parse(raw);
   if(protectedArchives)return knownMode(value?.mode)&&typeof value.revision==='string'?value:null;
   // Older encrypted preferences may predate revision IDs.
   if(value?.mode==='encrypted'&&value.revision==null)return {mode:'encrypted',revision:null};
   if(!knownMode(value?.mode)||typeof value.revision!=='string'||!value.revision.trim())return undefined;
   return value;
  }catch{return undefined;}
 };
 let remembered=protectedArchives&&exportPreference?readPreference()??null:null;
 let localPreference=false;
 const preference=()=>{
  if(!exportPreference||localPreference)return remembered;
  const saved=readPreference();
  return protectedArchives&&saved===undefined?remembered:saved;
 };
 let refreshPreference=null;
 if(exportPreference)window.addEventListener('storage',event=>{
  if(event.key!==storedProtection&&event.key!==null)return;
  if(protectedArchives&&!localPreference)remembered=readPreference()??null;
  refreshPreference?.();
 });
 function chooseProtection(mode){
  if(!knownMode(mode)||mode===(preference()?.mode??'plain'))return;
  remembered={mode,revision:crypto.randomUUID()};
  if(exportPreference)try{window.localStorage.setItem(storedProtection,JSON.stringify(remembered));localPreference=false;}
  catch{localPreference=true;}
 }
 function modePicker(change,mode=preference()?.mode??'plain'){
  const wrap=el('label',undefined,'work-folder-review-field'),input=el('select');
  const labelText=el('span',l('암호화','Encryption'));labelText.id='beamPortableModeLabel';
  input.setAttribute('aria-labelledby',labelText.id);wrap.append(labelText,input);
  for(const [value,label] of protectedArchives?[['plain',l('꺼짐','Off')],['encrypted',l('켜짐','On')]]:[['plain',l('꺼짐','Off')]]){
   const option=el('option',label);option.value=value;input.append(option);
  }
  input.value=mode;
  input.disabled=!protectedArchives;
  input.onchange=()=>{if(!protectedArchives)return;chooseProtection(input.value);change?.();};
  return {wrap,input};
 }
 const snapshot=()=>{
  const current=preference();
  if(current===undefined)return {mode:null,revision:null};
  return {mode:current?.mode??'plain',revision:current?.revision??null};
 };
 const sameMode=(shown,current=snapshot())=>{
  return current.mode===shown.mode&&current.revision===shown.revision;
 };
 const modeLabel=mode=>mode==='plain'?l('암호화 꺼짐','Encryption off'):l('암호화 켜짐','Encryption on');
 const audienceText=audience=>l('열람 키 ','Reader ')+audience.reader.slice(0,12)+' · '+
  l('복구 키 ','Recovery ')+audience.recovery.slice(0,12)+' · '+l('키 세대 ','Key generation ')+audience.generation;
 const plainWarning=()=>l('이 파일을 가진 사람은 누구나 읽을 수 있어요.','Anyone with this file can read it.');
 const unavailableMessage=()=>l('저장된 암호화 설정을 확인할 수 없어요. 이 창을 닫고 다시 열어 주세요.',
  'Cannot verify the saved encryption setting. Close and reopen this dialog to retry.');
 const heldMessage=()=>l('암호화 설정을 유지했어요. 새 파일을 만들려면 암호화 없이 저장할지 선택하세요.',
  'Your encryption preference is unchanged. Choose whether to save a new file without encryption.');
 const lockedMessage=()=>l('잠긴 파일이에요. 기존 리더에서 열어 주세요.','Locked file. Use the previous compatible reader.');
 const plainOrigin=()=>l('파일은 검증했지만 작성자나 출처는 확인할 수 없어요.','File structure checked. Author and origin are unverified.');
 function settings(source){
  return stage(l('검수 보관 파일 설정','Inspection archive settings'),{source,content:signal=>{
   if(!protectedArchives){
    refreshPreference=()=>{
     const {mode}=snapshot();
     const state=mode==='plain'?modePicker(null,mode).wrap:el('p',mode?heldMessage():unavailableMessage());
     body.replaceChildren(el('p',plainWarning()),state);
    };
    refreshPreference();
    return;
   }
   const help=el('p',l('암호화가 켜진 보관 파일은 지정한 열람 키나 별도 복구 키로만 열 수 있어요. 복구 키는 다른 보안 키에 따로 준비해 주세요.',
    'An encrypted file opens only with its approved reader key or separate recovery key. Prepare recovery with a separate security key.'));
   const code=field(l('보관 작업공간 코드','Archive workspace code'),{value:scope,maxLength:36});
   const version=field(l('키 세대','Key generation'),{type:'number',value:String(keyGeneration)});
   version.input.min='1';version.input.max=String(0x7fffffff);version.input.step='1';
   const create=button(l('새 작업공간 코드','New workspace code'),()=>{
    scope=code.input.value=exchange.newScope();keyGeneration=1;version.input.value='1';code.input.focus();
   });
   const advance=button(l('키 교체 준비','Prepare replacement keys'),()=>{
    const n=version.input.valueAsNumber;
    if(!Number.isSafeInteger(n)||n<1||n>=0x7fffffff)return;
    version.input.value=String(n+1);version.input.focus();
   });
   const changeHelp=el('p',l('교체할 땐 같은 작업공간 코드에 더 높은 키 세대를 사용하세요. 기존 파일은 예전 키로 계속 열 수 있어요.',
    'Use a higher key generation for replacement keys in the same workspace. Existing files still open with their original keys.'));
   const roleLabel=el('label',undefined,'work-folder-review-field'),role=el('select');
   roleLabel.append(el('span',l('만들 키','Key to create')),role);
   for(const [value,label] of [['reader',l('열람 키','Reader key')],['recovery',l('별도 복구 키','Separate recovery key')]]){
    const option=el('option',label);option.value=value;role.append(option);
   }
   const result=el('section',undefined,'beam-portable-key-result');
   const make=button(l('이 기기에서 키 만들기','Create key on this device'),()=>void action(signal,async()=>{
    scope=code.input.value.trim();keyGeneration=version.input.valueAsNumber;const key=await exchange.provision({scope,generation:keyGeneration,role:role.value,signal});
    if(signal.aborted)return;
    const publicKey=field(l('공개 열람 정보','Public recipient information'),{area:true,value:key.recipient,readOnly:true});
    const fingerprint=field(l('다른 경로로 확인할 지문','Fingerprint to verify separately'),{value:key.fingerprint,readOnly:true});
    const backup=button(l('보호된 키 파일 저장','Save protected key file'),()=>{
     download(key.filename,key.bytes,'application/octet-stream');
     flash(l('키 파일 다운로드를 요청했어요. .beam 기록과 따로 보관해 주세요.','Key download requested. Keep it separate from the .beam inspection.'));
    });
    result.replaceChildren(publicKey.wrap,fingerprint.wrap,backup);
    flash(l('다른 기기에서 공개 정보와 지문을 따로 확인해 주세요.','Verify the public information and fingerprint separately on the other device.'));
   }),true);
   const reader=field(l('열람 키 공개 정보','Reader public recipient'),{area:true});
   const first=field(l('독립적으로 확인한 열람 지문','Independently verified reader fingerprint'),{maxLength:90});
   const recovery=field(l('복구 키 공개 정보','Recovery public recipient'),{area:true});
   const second=field(l('독립적으로 확인한 복구 지문','Independently verified recovery fingerprint'),{maxLength:90});
   const note=el('p',l('파일이나 같은 메시지에 적힌 지문을 그대로 믿지 말고, 키를 만든 기기에서 확인하세요. 이 탭에서만 승인 상태를 기억해요.',
     'Check fingerprints on the devices that created the keys, not in the same file or message. Approval stays in this tab.'));
   const fingerprintValue=input=>input.value.replace(/\s/g,'').toLowerCase();
   const enroll=button(l('두 키 확인하고 사용','Approve these two recipients'),()=>void action(signal,async()=>{
    scope=code.input.value.trim();
    keyGeneration=version.input.valueAsNumber;
    await exchange.enroll({scope,generation:keyGeneration,reader:reader.input.value.trim(),recovery:recovery.input.value.trim(),
     fingerprints:{reader:fingerprintValue(first.input),recovery:fingerprintValue(second.input)},signal});
    if(!signal.aborted)flash(l('이 탭에서 선택한 완료 기록을 내보낼 수 있어요.','You can now export selected completed work in this tab.'));
   }),true);
   if(exportPreference){
    const choice=modePicker();
    refreshPreference=()=>{choice.input.value=preference()?.mode??'plain';};
    body.append(choice.wrap,el('p',l('꺼짐은 키 없이 내보낼 수 있어요. '+plainWarning(),'Off needs no keys. '+plainWarning())));
   }
   body.append(help,code.wrap,create,version.wrap,advance,changeHelp,roleLabel,make,result,el('h3',l('내보내기 받을 대상','Recipients for exports')),
    note,reader.wrap,first.wrap,recovery.wrap,second.wrap,enroll);
  }});
 }

 function keepCopy({signal,representation}){
  const mode=representation.mode==='plain'?'encrypted':'plain';
  const convert=el('section',undefined,'beam-portable-copy');
  const controls=el('div',undefined,'work-folder-nav'),confirmation=el('div');
  confirmation.hidden=true;
  const begin=button(mode==='plain'?l('암호화하지 않은 사본 만들기','Make an unencrypted copy'):
   l('암호화한 사본 만들기','Make an encrypted copy'),()=>{
    begin.hidden=true;confirmation.hidden=false;(mode==='plain'?copyNotice:confirm).focus();
  });
  const cancel=button(l('취소','Cancel'),()=>{
   confirmation.hidden=true;begin.hidden=false;begin.focus();
  });
  const convertAction=()=>void action(signal,async()=>{
   const selected=snapshot();
   const current=()=>dialog.open&&!signal.aborted&&confirmation.isConnected&&!confirmation.hidden&&sameMode(selected);
   const result=await exchange.convert({mode,source:representation,isCurrent:current,signal});
   if(!current()||!canUse())return;
   download(result.filename,result.file,'application/octet-stream');
   flash(l('원본을 바꾸지 않고 사본 다운로드를 요청했어요.','Copy download requested. The original file is unchanged.'));
  });
  const confirm=button(l('사본 저장','Save copy'),convertAction,true);
  const audience=mode==='encrypted'?exchange.audience():null;
  const instruction=mode==='plain'?plainWarning():audience?audienceText(audience):
   l('보관 파일 설정에서 열람·복구 키를 확인한 뒤 이 파일을 다시 열어 주세요.',
     'Approve reader and recovery keys in Archive settings, then reopen this file.');
  if(mode==='encrypted'&&!audience)confirm.disabled=true;
  controls.append(cancel,confirm);
  const copyNotice=el('p',instruction);
  if(mode==='plain'){
   copyNotice.tabIndex=-1;
   confirm.title=l('키보드: Ctrl+Enter','Keyboard: Ctrl+Enter');
   confirm.setAttribute('aria-keyshortcuts','Control+Enter');
   const guard=event=>{
    if(event.key!=='Enter'&&event.key!==' ')return;
    event.preventDefault();event.stopPropagation();
    if(event.type==='keydown'&&event.key==='Enter'&&event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.shiftKey&&!event.repeat&&!event.isComposing)confirm.click();
   };
   confirm.addEventListener('keydown',guard);
   confirm.addEventListener('keyup',guard);
  }
  confirmation.append(copyNotice,controls);
  convert.append(begin,confirmation);
  return convert;
 }

 function open(source){
  return stage(l('보관 검수 파일 열기','Open archived inspection'),{source,content:signal=>{
   const inspection=field(l('검수 파일 (.beam)','Inspection file (.beam)'),{type:'file'});
   const key=field(l('보호된 키 파일 (.beam-key)','Protected key file (.beam-key)'),{type:'file'});
   const protection=el('p',undefined,'beam-portable-protection');
   inspection.input.accept='.beam';key.input.accept='.beam-key';
   key.wrap.hidden=true;key.input.disabled=true;
   let mode=null;
   const load=button(l('검증하고 보기','Verify and view'),()=>void action(signal,async()=>{
    const file=inspection.input.files[0];
    const {record,representation}=await exchange.open({file,key:key.input.files[0],representation:true,signal});
    if(!dialog.open||signal.aborted||!canUse())return;
    title.textContent=l('완료 당시 검수 기록','Archived inspection');
    drawPortableInspection({root:body,record,l});
    const label=el('p',modeLabel(representation.mode),'beam-portable-protection');
    body.prepend(label);
    if(representation.mode==='plain')label.after(el('p',plainOrigin(),'beam-portable-origin'));
    if(protectedArchives)body.append(keepCopy({signal,representation}));
    status.textContent='';focusThrough();
   }),true);
   load.disabled=true;
   inspection.input.onchange=async()=>{
    const file=inspection.input.files[0];
    mode=null;load.disabled=true;key.input.value='';key.input.disabled=true;key.wrap.hidden=true;
    protection.textContent='';flash('');
    if(!file)return;
    const current=()=>dialog.open&&!signal.aborted&&inspection.input.files[0]===file;
    try{
     const read=await exchange.inspect(file);
     if(!current())return;
     if(!protectedArchives&&read!=='plain'){flash(lockedMessage());return;}
     mode=read;protection.textContent=modeLabel(mode);
     if(mode==='plain')protection.textContent+=' · '+plainWarning();
     key.wrap.hidden=mode!=='encrypted';key.input.disabled=mode!=='encrypted';
     load.textContent=mode==='encrypted'?l('잠금 해제하고 보기','Unlock and view'):l('검증하고 보기','Verify and view');
     load.disabled=false;
    }catch(error){if(current())flash(describe(error));}
   };
   body.append(el('p',l('기준데이터를 연결하지 않아도 열 수 있어요. 원본 검수는 바뀌지 않아요.',
    'No reference workbook is needed. The original work is not changed.')),inspection.wrap,protection,...(protectedArchives?[key.wrap]:[]),load);
  }});
 }

 function exportSelected(source,prepare,stillSelected){
  return stage(l('이 검수만 내보내기','Export this inspection'),{source,content:signal=>{
   const warning=el('p',l('선택한 완료 검수만 저장해요. 고객 연락처, 기준데이터, 다른 작업은 포함하지 않아요.',
    'Only the selected completion is saved. Contacts, reference workbooks and other work are not included.'));
   const detail=el('p',undefined,'beam-portable-protection');
   let shown,plainOnce=false,held=false;
   const modeChanged=()=>Object.assign(Error('Archive protection changed'),{
    code:shown.mode?'mode-changed':'mode-unavailable',
   });
   // A new snapshot invalidates the decision even if the original revision returns.
   const currentDecision=chosen=>{
    if(signal.aborted||!dialog.open||chosen!==shown||!chosen.mode)return false;
    const current=snapshot();
    if(sameMode(chosen,current))return true;
    refresh(current);
    return false;
   };
   const save=button(l('.beam 파일 저장','Save .beam file'),()=>void action(signal,async()=>{
    const chosen=shown;
    if(!chosen.mode||(held&&!plainOnce)){flash('');return;}
    const mode=protectedArchives?chosen.mode:'plain';
    const isModeCurrent=()=>currentDecision(chosen);
    if(!isModeCurrent())throw modeChanged();
    if(plainOnce)refresh(chosen);
    let result;
    try{result=await exchange.save({prepare,stillSelected,mode,isModeCurrent,signal});}
    catch(error){
     if(signal.aborted||isModeCurrent())throw error;
     throw modeChanged();
    }
    if(!isModeCurrent())throw modeChanged();
    if(!dialog.open||signal.aborted||!canUse()||stillSelected()!==true)return;
    download(result.filename,result.file,'application/octet-stream');
    flash(l('검수 파일 다운로드를 요청했어요.','Inspection file download requested.'));
   }),true);
   const allow=button(l('새 파일만 암호화 없이 저장 허용','Allow a new unencrypted file'),()=>{
    if(!held||plainOnce||busy||!currentDecision(shown))return;
    plainOnce=true;allow.hidden=true;save.disabled=false;save.focus();
   });
   guardFocusedAction(allow);
   guardFocusedAction(save);
   const setup=button(l('보관 파일 설정','Archive settings'),()=>settings(source));
   const refresh=(current=snapshot())=>{
    shown=current;
    if(!protectedArchives){
     plainOnce=false;
     if(!shown.mode){
      save.disabled=true;allow.hidden=true;
      detail.textContent=unavailableMessage();
      return;
     }
     held=held||shown.mode==='encrypted';
     save.disabled=held;
     allow.hidden=!save.disabled;
     detail.textContent=(save.disabled?heldMessage():modeLabel('plain'))+' · '+plainWarning();
     return;
    }
    choice.input.value=shown.mode;
    const mode=shown.mode,audience=mode==='encrypted'?exchange.audience():null;
    setup.hidden=mode==='plain'||!!audience;
    save.disabled=!setup.hidden;
    detail.textContent=modeLabel(mode)+' · '+(mode==='plain'?plainWarning():audience
     ?audienceText(audience)
     :l('먼저 열람 키와 별도 복구 키를 확인해 주세요.','Approve a reader and separate recovery key first.'));
   };
   const choice=protectedArchives&&modePicker(()=>{flash('');refresh();});
   refreshPreference=refresh;refresh();
   if(protectedArchives)body.append(warning,choice.wrap,detail,setup,save);
   else body.append(warning,detail,allow,save);
  }});
 }
 return {enabled:canUse,settings,open,exportSelected,clear,isOpen:()=>dialog.open};
}
