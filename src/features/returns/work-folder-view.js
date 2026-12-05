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
    back.setAttribute('aria-label',l('뒤로','Back')); close.setAttribute('aria-label',l('닫기','Close'));
    body.scrollTop=0; body.replaceChildren(); status.textContent='';
    title.focus({preventScroll:true});
  }
  function input(label,placeholder) {
    const n=el('input'); n.setAttribute('aria-label',label); n.placeholder=placeholder ?? label; return n;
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
    for (const value of [part.waybills.join(' · '),part.asns.join(' · '),part.scanUnits?part.scanUnits+' Units':part.link?.mode]) if(value)paper.append(el('span',value));
    return paper;
  }
  function folder(part,count) {
    const n=el('div','','work-folder-shell');
    n.innerHTML=folderShellMarkup(0,count);
    n.querySelector('.beam-file-paper').append(receipt(part)); return n;
  }
  const folderRow=(name,sub,action)=>row(name,sub,action,true);
  return {body,el,input,row,folderRow,button,moveRecordsButton,page,receipt,folder,status};
}
