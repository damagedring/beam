import { scanLooseBoxRecheck, confirmLooseBoxSeparation, looseBoxCommitPlan } from './loose-box-recheck.js';
import {guardFocusedAction} from '../../ui/action-confirmation.js';
import { flashScanFormat } from '../../platform/inspection-input.js';

// The dialog itself never grants release: only the caller's verified
// checkpoint transaction can remove the model's hold.
export function createManagedLooseUI({document,l,anchor,audio,begin,compare,commit,leave,onReleased,readProduct=value=>value}) {
  const make=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
  const dialog=make('dialog','managed-loose-island');
  dialog.setAttribute('aria-labelledby','managedLooseTitle');
  const title=make('h2');title.id='managedLooseTitle';
  const glyph=make('div','managed-loose-glyph');
  glyph.innerHTML='<svg viewBox="0 -5 120 135" aria-hidden="true"><path class="lock-base" d="M29 53V34a31 31 0 0 1 62 0v19 M26 53H94Q102 53 102 61V113Q102 121 94 121H26Q18 121 18 113V61Q18 53 26 53Z"/><path class="lock-progress" pathLength="100" d="M29 53V34a31 31 0 0 1 62 0v19 M26 53H94Q102 53 102 61V113Q102 121 94 121H26Q18 121 18 113V61Q18 53 26 53Z"/></svg>';
  const count=make('strong','managed-loose-count'),item=make('div','managed-loose-product'),status=make('p','managed-loose-status');
  status.setAttribute('role','status');count.setAttribute('aria-live','polite');
  const options=make('div','managed-loose-options'),check=make('button'),file=make('input'),back=make('button'),useCandidate=make('button');
  check.type=back.type=useCandidate.type='button';file.type='file';file.accept='.xlsx,.xls,.csv,.tsv';
  const fileLabel=make('label','managed-loose-file');fileLabel.append(make('span'),file);
  options.append(check,fileLabel,useCandidate);
  const form=make('form','managed-loose-form'), input=make('input'), go=make('button');
  input.type='text';input.autocomplete='off';input.maxLength=200;go.type='submit';form.append(input,go);
  const separate=make('button','managed-loose-separate'),apply=make('button','managed-loose-apply');
  separate.type=apply.type='button';
  for(const action of [check,separate,apply,back,useCandidate])guardFocusedAction(action);
  dialog.append(title,glyph,count,item,status,options,form,separate,apply,back);
  document.body.append(dialog);
  let active=null,busy=false,state=null,last=null,total=0,retry=false,comparison=null,candidate=null,displayedProductKey=null;
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  const message=(ko,en)=>text(status,l(ko,en));
  function position(){
    const r=anchor.getBoundingClientRect();
    dialog.style.setProperty('--island-anchor-x',String(Math.min(window.innerWidth-24,Math.max(24,r.left+r.width/2)))+'px');
    dialog.style.setProperty('--island-anchor-y',String(Math.max(12,Math.min(r.top,window.innerHeight-200)))+'px');
  }
  function draw(){
    const finished=state&&looseBoxCommitPlan(state,state.binding), pending=state?.items.find(row=>row.id===state.pending);
    text(title,l('스캔 잠금','Scan locked'));title.classList.toggle('managed-loose-silent-title',!!state);
    text(count,(state?.checked.length??0)+' / '+(state?.items.length??total));
    const progress=String(100*(state?.checked.length??0)/Math.max(1,state?.items.length??total));if(glyph.style.getPropertyValue('--progress')!==progress)glyph.style.setProperty('--progress',progress);
    text(check,l('현재 RAW 확인','Check current RAW'));
    text(fileLabel.firstElementChild,l('다른 RAW 비교','Compare another RAW'));
    text(useCandidate,l('선택한 RAW로 재검수','Recheck with selected RAW'));useCandidate.hidden=!candidate||!!state;useCandidate.disabled=busy;
    text(back,l('나중에 확인','Review later'));
    input.placeholder=l('박스 안 상품 바코드','Scan item from held box');
    input.setAttribute('aria-label',input.placeholder);
    text(go,l('입력','Scan'));text(separate,l('분리 완료','Item separated'));text(apply,l('저장 다시 시도','Retry save'));
    options.hidden=!!state;form.hidden=!state||!!finished;separate.hidden=!pending;apply.hidden=!finished||!retry;
    check.disabled=busy||!!active?.source?.recoveryOnly&&active.mode==='outbound';file.disabled=back.disabled=input.disabled=go.disabled=separate.disabled=apply.disabled=busy;
    const product=pending||last;
    const display=product&&(product.name?product:readProduct(product));
    const signature=JSON.stringify([!!display,display?.name,display?.sku,display?.barcode,!!pending]);
    if(displayedProductKey!==signature){
      displayedProductKey=signature;item.replaceChildren();item.classList.toggle('needs-separation',!!pending);
      if(display){if(display.name)item.append(make('strong','',display.name));item.append(make('span','',[display.sku,display.barcode].filter(Boolean).join(' · ')));}
    }
  }
  function fail(reason){
    flashScanFormat(input,true);audio('conflict');
    if(reason==='separation-required')message('먼저 상품을 분리하고 확인하세요.','Confirm the item has been separated first.');
    else message('이 박스의 미확인 상품만 스캔하세요.','Scan an unchecked item from this box.');
  }
  function advance(){
    draw();
    if(state&&looseBoxCommitPlan(state,state.binding))void finish();
    else input.focus();
  }
  check.onclick=async()=>{
    if(busy||!active)return;
    const token=active;busy=true;draw();
    try{
      const result=await begin(token);
      if(active!==token)return;
      if(!result){message('저장된 검수를 확인하지 못했습니다. 다시 시도하세요.','Could not verify the saved inspection. Retry.');return;}
      candidate=null;state=result;last=null;message('박스의 상품을 하나씩 재스캔하세요.','Rescan each item in this box.');
    }catch{message('저장된 검수를 확인하지 못했습니다. 다시 시도하세요.','Could not verify the saved inspection. Retry.');}
    finally{if(active===token){busy=false;draw();if(state)input.focus();}}
  };
  file.onchange=async()=>{
    const chosen=file.files?.[0],token=active;file.value='';
    if(!chosen||busy||!token)return;
    candidate=null;busy=true;draw();
    const controller=new AbortController();comparison=controller;
    try{
      const result=await compare(token,chosen,controller.signal);
      if(active===token){candidate=typeof result==='object'?result:null;status.textContent=candidate?candidate.message:result;}
    }catch{
      if(active===token)message('RAW 비교를 완료하지 못했습니다. 잠금은 유지됩니다.','Could not compare the RAW file. Inspection remains locked.');
    }finally{if(comparison===controller)comparison=null;if(active===token){busy=false;draw();}}
  };
  useCandidate.onclick=()=>{if(busy||!active||!candidate||state)return;state=candidate.state;last=null;message('박스의 상품을 하나씩 재스캔하세요.','Rescan each item in this box.');draw();input.focus();};
  form.onsubmit=e=>{
    e.preventDefault();
    if(!state||busy)return;
    const value=input.value;input.value='';
    const next=scanLooseBoxRecheck(state,state.binding,value);
    if(next.state===state){fail(next.status);return;}
    flashScanFormat(input,false);
    last=next.state.items.find(row=>row.id===(next.state.pending||next.state.checked.at(-1)));state=next.state;
    if(next.status==='separate'){audio('conflict');message('상품을 박스 밖으로 분리하고 확인하세요.','Remove the item from this box, then confirm.');}
    else {audio('accepted');message('','');}
    advance();
  };
  separate.onclick=()=>{
    if(!state?.pending||busy)return;
    state=confirmLooseBoxSeparation(state,state.binding,state.pending);
    message('','');advance();
  };
  async function finish(){
    if(!state||busy||!active)return;
    const token=active;busy=true;retry=false;draw();
    try{
      if(!await commit(token,state,candidate)){
        if(active===token){retry=true;message('저장을 완료하지 못했습니다. 잠금은 유지됩니다.','Could not save recheck. Inspection remains locked.');}
        return;
      }
      if(active!==token)return;
      // Show the open shackle only after persisted, verified commit.
      glyph.classList.add('released');
      for(const path of glyph.querySelectorAll('path'))path.setAttribute('d','M29 53V34a31 31 0 0 1 62 0v3 M26 53H94Q102 53 102 61V113Q102 121 94 121H26Q18 121 18 113V61Q18 53 26 53Z');
      title.classList.remove('managed-loose-silent-title');title.textContent=l('잠금 해제','Unlocked');message('','');
      await new Promise(resolve=>setTimeout(resolve,280));
      close();onReleased();
    }catch{
      if(active===token){retry=true;message('저장을 완료하지 못했습니다. 잠금은 유지됩니다.','Could not save recheck. Inspection remains locked.');}
    }finally{if(active===token){busy=false;draw();}}
  }
  apply.onclick=()=>void finish();
  back.onclick=()=>{if(!busy){close();leave();}};
  dialog.addEventListener('cancel',e=>e.preventDefault());
  // Keep the ordinary global wedge router away from the dedicated field.
  dialog.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target===input)e.stopPropagation();});
  function close(){
    comparison?.abort();comparison=null;active=null;state=null;candidate=null;last=null;busy=false;retry=false;glyph.classList.remove('released');for(const path of glyph.querySelectorAll('path'))path.setAttribute('d','M29 53V34a31 31 0 0 1 62 0v19 M26 53H94Q102 53 102 61V113Q102 121 94 121H26Q18 121 18 113V61Q18 53 26 53Z');if(dialog.open)dialog.close();
  }
  return {
    open(token,units) {
      if(active&&active.key===token.key)return;
      close();active=token;total=units;position();if(token.source?.recoveryOnly&&token.mode==='outbound')message('원본 RAW를 다시 연결한 뒤 재검수하세요.','Reconnect the original RAW before rechecking.');else message('','');draw();(document.fullscreenElement??document.body).append(dialog);dialog.showModal();check.focus();
    },
    close,busy:()=>busy,openFor:token=>active?.key===token.key
  };
}
