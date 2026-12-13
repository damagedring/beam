// The command bar sends identifiers to the existing workflows, never to product scan handlers.
export function attachCommandBar({$,document,window,l,resolve,showHome,canLeave,blocked}){
 const dialog=$('beamCommand'),form=$('beamCommandForm'),choose=$('beamCommandChoose');
 const input=$('beamCommandValue'),label=$('beamCommandLabel'),go=$('beamCommandGo');
 const selection=$('beamCommandSelection'),menu=$('beamCommandChoices'),feedback=$('beamCommandFeedback');
 const box=$('beamCommandBox'),boxField=$('beamCommandBoxField'),matches=$('beamCommandMatches');
 const viewport=window.visualViewport;
 const modes=[...$('beamHome').querySelectorAll('.beam-home-choices .beam-home-word')].map(node=>{
  const kind=node.id.replace('beamHome','').toLowerCase();
  return {kind,word:node.querySelector('[lang=en]').textContent,ko:node.querySelector('[lang=ko]').textContent};
 });
 let selected=null,trigger=null;
 function pair(item){
  const word=document.createElement('strong'),ko=document.createElement('small');
  word.lang='en';word.textContent=item.word;ko.lang='ko';ko.textContent=item.ko;
  return [word,ko];
 }
 function announce(value,invalid=null){
  feedback.textContent=value;
  for(const field of [input,box]){
   if(field===invalid)field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');
  }
 }
 function clearMatches(){
  matches.hidden=true;matches.replaceChildren();
 }
 function dropdown(open){
  menu.hidden=!open;choose.setAttribute('aria-expanded',String(open));
  if(open){clearMatches();announce('');}
 }
 function update(){
  if(selected)selection.replaceChildren(...pair(selected));
  else selection.textContent=l('작업 선택','Choose work');
  const inventory=selected?.kind==='inventory';
  const prompt=selected?.kind==='outbound'?l('박스 라벨','Carton label'):inventory
   ?l('로케이션 / 라벨','Location / carton'):selected?.kind==='returns'
    ?l('매장명 · 원주문 · ASN','Store · original order · ASN'):l('스캔하거나 입력','Scan or type');
  label.textContent=selected?.kind==='returns'?
   l('매장명, 고객명, 원주문번호, 외부식별자, 반송장 번호','Store, customer, original order, external ID, or return waybill'):prompt;
  input.placeholder=prompt;input.enterKeyHint=inventory?'next':selected?.kind==='returns'?'search':'go';
  box.placeholder=l('박스라벨 (선택)','Carton (optional)');
  boxField.hidden=!inventory;box.disabled=!inventory;
  input.disabled=!selected;go.disabled=!selected||!input.value.trim();
 }
 for(const item of modes){
  const button=document.createElement('button');button.type='button';button.dataset.commandMode=item.kind;
  button.append(...pair(item));button.disabled=item.kind==='inbound';
  if(button.disabled){
   const note=document.createElement('span');
   note.dataset.ko='준비 중';note.dataset.en='Not yet available';note.textContent=l(note.dataset.ko,note.dataset.en);
   button.append(note);
  }
  button.onclick=()=>{
   selected=item;input.value='';box.value='';clearMatches();dropdown(false);announce('');update();input.focus({preventScroll:true});
  };
  menu.append(button);
 }
 const home=document.createElement('button');home.type='button';home.id='beamCommandHome';
 home.dataset.ko='홈으로';home.dataset.en='Go to Home';home.textContent=l(home.dataset.ko,home.dataset.en);
 home.onclick=()=>{if(!canLeave()){dropdown(false);announce(blocked());return;}dialog.close();showHome();};
 menu.append(home);
 function fit(){
  if(!dialog.open||!viewport||Math.abs(viewport.scale-1)>.02)return;
  dialog.style.setProperty('--command-height',viewport.height+'px');
  dialog.style.setProperty('--command-top',viewport.offsetTop+'px');
 }
 for(const type of ['resize','scroll'])viewport?.addEventListener(type,fit);
 function open(event){
  if(dialog.open||document.querySelector('dialog:modal'))return;
  trigger=event.currentTarget;selected=null;input.value='';box.value='';clearMatches();dropdown(false);announce('');update();
  dialog.showModal();fit();choose.focus({preventScroll:true});
 }
 for(const id of ['beamHomeBack','beamHomeCommand'])$(id).onclick=open;
 choose.onclick=()=>dropdown(menu.hidden);
 $('beamCommandClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{
  dialog.style.removeProperty('--command-height');dialog.style.removeProperty('--command-top');
 });
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
 dialog.addEventListener('cancel',e=>{
  if(!menu.hidden){e.preventDefault();dropdown(false);choose.focus({preventScroll:true});}
 });
 form.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&(e.repeat||e.isComposing||e.keyCode===229)){e.preventDefault();return;}
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const buttons=[...menu.querySelectorAll('button:not(:disabled)')],at=buttons.indexOf(e.target);
  if(at<0&&e.target!==choose)return;
  e.preventDefault();dropdown(true);
  buttons[(at<0?e.key==='ArrowDown'?0:buttons.length-1:(at+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length)].focus();
 });
 input.addEventListener('input',()=>{clearMatches();announce('');update();});
 box.addEventListener('input',()=>announce(''));
 function openResult(result){
  // Close synchronously so the destination may focus its own scanner.
  const source=trigger;dialog.close();
  void Promise.resolve().then(result.open).then(opened=>{
   if(opened!==false||dialog.open||!source?.getClientRects().length)return;
   source.focus({preventScroll:true});
  }).catch(()=>{if(source?.getClientRects().length)source.focus({preventScroll:true});});
 }
 function handle(result){
  clearMatches();
  if(result.open){openResult(result);return;}
  if(result.choices){
   const count=result.choices.length;
   announce(count>12?l(`후보 ${count}건 · 검색어를 더 구체적으로 입력해 주세요.`,`${count} matches. Narrow your search.`):
    l(`후보 ${count}건 · 검수할 반품을 선택해 주세요.`,`${count} matches. Choose a return to inspect.`));
   for(const item of result.choices.slice(0,12)){
    const button=document.createElement('button'),title=document.createElement('strong'),detail=document.createElement('span');
    button.type='button';title.textContent=item.title;detail.textContent=item.detail;
    button.append(title,detail);matches.append(button);
    button.onclick=()=>{
     if(!canLeave()){announce(blocked());return;}
     handle(resolve('returns',input.value.trim(),'',item.id));
    };
   }
   matches.hidden=false;return;
  }
  const field=result.field==='box'?box:input;
  announce(result.message,field);field.focus({preventScroll:true});field.select();
 }
 input.addEventListener('keydown',event=>{
  if(event.key==='ArrowDown'&&!matches.hidden&&!event.isComposing){
   event.preventDefault();matches.querySelector('button')?.focus();
  }
  if(event.key!=='Enter'||event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||
     selected?.kind!=='inventory'||box.value.trim()||!input.value.trim()||!menu.hidden||!canLeave())return;
  if(!resolve('inventory',input.value.trim(),'').atLocation)return;
  event.preventDefault();box.focus({preventScroll:true});
  announce(l('박스라벨을 입력하거나, 비워 두고 Enter를 누르면 로케이션 전체를 열어요.',
   'Enter a carton label, or leave it blank and press Enter to open the whole location.'));
 });
 form.addEventListener('submit',event=>{
  event.preventDefault();
  if(!dialog.open||!selected||!input.value.trim()||!menu.hidden)return;
  if(!canLeave()){announce(blocked());return;}
  handle(resolve(selected.kind,input.value.trim(),selected.kind==='inventory'?box.value.trim():''));
 });
}
