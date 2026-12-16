import { validWorkDetails,workDetailLimits } from './work-details.js';
import { folderShellMarkup } from '../../components/folder-reel/view.js';
const folderAsset = new URL('../../assets/work-folders/folder.svg', import.meta.url);
const receiptAsset = new URL('../../assets/work-folders/receipt.svg', import.meta.url);
export const matchFolderText = (value, query) => value.normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase());

export function createWorkFolderView({document,l,dialog}) {
  const body = dialog.querySelector('.work-folder-body'), title = dialog.querySelector('h2');
  const back = dialog.querySelector('[data-folder-back]');
  const close = dialog.querySelector('[data-folder-close]');
  const status = dialog.querySelector('[role=status]');
  const el = (tag,value='',cls='') => {
    const n=document.createElement(tag); n.textContent=value; n.className=cls; return n;
  };
  function button(label,action,cls='') {
    const b=el('button',label,cls); b.type='button'; b.onclick=action; return b;
  }
  function moveRecordsButton(action) {
    const label=l('기록 이동','Move records');
    const control=button('',action,'work-folder-tertiary work-folder-move');
    control.setAttribute('aria-label',label);
    control.title=label;
    control.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11V7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1"/><path d="M2 14h12m-3-3 3 3-3 3"/></svg>';
    return control;
  }
  function page(label,goBack) {
    title.textContent=label; back.hidden=!goBack; back.onclick=goBack ?? null;
    back.setAttribute('aria-label',l('뒤로','Back')); close.setAttribute('aria-label',dialog.dataset.surface==='screen'?l('홈으로 돌아가기','Back to home'):l('닫기','Close'));
    body.scrollTop=0; body.replaceChildren(); status.textContent='';
    if(dialog.dataset.surface!=='preview'||dialog.contains(document.activeElement))title.focus({preventScroll:true});
  }
  function input(label,placeholder) {
    const n=el('input'); n.setAttribute('aria-label',label); n.placeholder=placeholder ?? label; return n;
  }
  function workDetailsForm(job,commit) {
    const editor=el('section','','work-folder-work-details');
    const labels={workName:l('작업 이름','Work name'),workWaybill:l('실물 반송장번호','Physical return waybill')};
    const controls=new Map();
    for(const [key,max] of Object.entries(workDetailLimits)){
      const label=el('label','','work-folder-review-field'), field=input(labels[key],'');
      field.value=job[key]||'';field.maxLength=max;field.autocomplete='off';
      if(key==='workWaybill'){field.spellcheck=false;field.autocapitalize='off';}
      label.append(el('span',labels[key]),field);editor.append(label);controls.set(key,field);
    }
    const save=button(l('저장','Save'),()=>{
      const details=Object.fromEntries([...controls].map(([key,field])=>[key,field.value.trim()]));
      if(!validWorkDetails(details)||!commit(details))status.textContent=l('작업 정보를 저장하지 못했어요.','Could not save work details.');
    },'work-folder-primary');
    editor.append(el('p',l('이 작업에만 기록해요. ASN의 반송장번호는 바뀌지 않아요.','Applies only to this work. It does not change the ASN waybill.')),save);
    body.append(editor);
  }
  function fileIcon(isFolder) {
    const img=el('img','', 'work-folder-receipt-icon'); img.src=isFolder?folderAsset:receiptAsset; img.alt=''; return img;
  }
  function row(name,sub,action,isFolder=false) {
    const b=button('',action,'work-folder-row'), copy=el('span','','work-folder-row-copy');
    const arrow=el('span','›'); arrow.setAttribute('aria-hidden','true');
    copy.append(el('strong',name),el('small',sub)); b.append(fileIcon(isFolder),copy,arrow); return b;
  }
  function receipt(part) {
    const paper=el('article','','work-folder-paper');
    paper.append(el('small','RETURN INSPECTION'),el('strong',part.link?.label || part.stores.join(' · ') || l('매장 미기재','Store not recorded')));
    if(part.link?.workWaybill)paper.append(el('span',l('실물 반송장번호','Physical return waybill')+' · '+part.link.workWaybill));
    for (const value of [part.waybills.join(' · '),part.asns.join(' · '),part.scanUnits?part.scanUnits+' Units':part.link?.mode]) if(value)paper.append(el('span',value));
    return paper;
  }
  function folder(part,count) {
    const n=el('div','','work-folder-shell');
    n.innerHTML=folderShellMarkup(0,count);
    n.querySelector('.beam-file-paper').append(receipt(part)); return n;
  }
  const folderRow=(name,sub,action)=>row(name,sub,action,true);
  return {body,el,input,row,folderRow,button,moveRecordsButton,page,receipt,folder,status,workDetailsForm};
}

export function bindWorkFolderSurface({$,document,window,navigation,showHome,dialog,launcher,l,isBusy,loadDirectory,onClose}) {
  const screen=$('workFolderScreen'), anchor=document.createComment('work-folder-dialog');
  dialog.before(anchor);
  const actions=$('workFolderActions'), search=$('workFolderSearchAction'), manage=$('workFolderManageAction');
  let opener=launcher, timer;
  const setActions=(open,{focus=false}={})=>{
    actions.hidden=!open;launcher.setAttribute('aria-expanded',String(open));
    if(focus)(open?search:launcher).focus({preventScroll:true});
  };
  const mode=()=>dialog.dataset.surface;
  const clear=()=>window.clearTimeout(timer);
  function finish() {
    if(dialog.open||!mode())return;
    const surface=mode(), next=onClose();
    delete dialog.dataset.surface;
    if(surface==='screen'){
      anchor.after(dialog);dialog.removeAttribute('role');
      if(!next&&document.body.dataset.beamView==='folders')showHome();
    }
    if(next)next();else if(surface!=='preview')opener.focus({preventScroll:true});
  }
  function close() {
    if(!dialog.open)return;
    const focused=dialog.contains(document.activeElement), preview=mode()==='preview';
    dialog.close();finish();
    if(preview&&focused&&document.body.dataset.beamView==='home')launcher.focus({preventScroll:true});
  }
  function positionPreview() {
    if(mode()!=='preview')return;
    const bounds=launcher.getBoundingClientRect(), {clientWidth,clientHeight}=document.documentElement;
    const edge=14,gap=7,above=bounds.top-gap-edge,below=clientHeight-bounds.bottom-gap-edge;
    if(!bounds.width||bounds.bottom<=edge||bounds.top>=clientHeight-edge||Math.max(above,below)<100){close();return;}
    const width=Math.min(460,clientWidth-2*edge);
    const x=Math.max(edge,Math.min(bounds.right-width,clientWidth-edge-width));
    const down=below>=Math.min(300,above);
    dialog.style.setProperty('--folder-preview-x',x+'px');
    dialog.style.setProperty('--folder-preview-top',down?(bounds.bottom+gap)+'px':'auto');
    dialog.style.setProperty('--folder-preview-bottom',down?'auto':(clientHeight-bounds.top+gap)+'px');
    dialog.style.setProperty('--folder-preview-room',(down?below:above)+'px');
  }
  window.addEventListener('resize',positionPreview);
  window.addEventListener('scroll',positionPreview,{passive:true});
  function deferClose() {
    clear();
    if(mode()!=='preview')return;
    timer=window.setTimeout(()=>{
      if(mode()==='preview'&&!isBusy()&&!launcher.matches(':hover')&&!dialog.matches(':hover')&&!dialog.contains(document.activeElement))close();
    },260);
  }
  $('workFolderClose').onclick=()=>{if(!isBusy())close();};
  dialog.addEventListener('cancel',event=>{if(isBusy())event.preventDefault();});
  dialog.addEventListener('close',finish);
  navigation.watchView(current=>{
    if(current!=='home')setActions(false);
    if((mode()==='preview'&&current!=='home')||(mode()==='screen'&&current==='home'))close();
  });
  document.addEventListener('pointerdown',event=>{
    if(!actions.hidden&&!actions.contains(event.target)&&!launcher.contains(event.target))setActions(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!actions.hidden){event.preventDefault();setActions(false,{focus:true});return;}
    if(event.key==='Escape'&&dialog.open&&mode()!=='shortcut'&&!document.querySelector(':modal')&&!isBusy()){
      event.preventDefault();close();
    }
  });
  launcher.addEventListener('pointerenter',event=>{
    if(event.pointerType!=='mouse'||!window.matchMedia('(any-hover: hover)').matches||document.querySelector('dialog[open]:not([data-home])')||isBusy())return;
    clear();timer=window.setTimeout(()=>{
      if(!launcher.matches(':hover')||document.querySelector('dialog[open]:not([data-home])')||isBusy())return;
      opener=launcher;dialog.dataset.surface='preview';
      // A hover never invokes dialog autofocus or makes the launcher inert.
      dialog.setAttribute('open','');positionPreview();
      if(mode()==='preview')loadDirectory();
    },180);
  });
  launcher.addEventListener('pointerleave',deferClose);
  dialog.addEventListener('pointerenter',clear);
  dialog.addEventListener('pointerleave',deferClose);
  dialog.addEventListener('focusout',deferClose);
  function openScreen(){
    setActions(false);clear();opener=launcher;
    dialog.dataset.surface='screen';dialog.setAttribute('role','region');screen.append(dialog);
    navigation.show('folders');
    if(!dialog.open){dialog.show();loadDirectory();}
    else {
      $('workFolderClose').setAttribute('aria-label',l('홈으로 돌아가기','Back to home'));
      $('workFolderTitle').focus({preventScroll:true});
    }
    window.scrollTo(0,0);
  }
  launcher.onclick=event=>{
    if(event.pointerType==='touch'||window.matchMedia('(hover: none) and (pointer: coarse)').matches){
      if(mode()==='preview')close();
      setActions(actions.hidden,{focus:event.detail===0});
    } else openScreen();
  };
  manage.onclick=openScreen;
  search.onclick=()=>{
    setActions(false);
    opener=launcher;dialog.dataset.surface='shortcut';dialog.showModal();loadDirectory(true);
  };
  return {close,showShortcut(action,source){
    if(dialog.open)return;
    opener=source;dialog.dataset.surface='shortcut';dialog.showModal();action();
  }};
}
