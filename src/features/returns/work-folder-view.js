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
  return {body,el,input,row,folderRow,button,page,receipt,folder,status};
}
