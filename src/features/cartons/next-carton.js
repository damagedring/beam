// The picker reads carton labels only; it never sends input to the item scanner.
export function bindNextCarton({$,l,resolve,openInspection,onSearch}){
 const dialog=$('outboundNextDialog'),form=$('outboundNextForm'),field=$('outboundNextLabel');
 const feedback=$('outboundNextFeedback'),submit=$('outboundNextSubmit');
 const viewport=dialog.ownerDocument.defaultView.visualViewport;
 function fit(){
  if(!dialog.open||!viewport||Math.abs(viewport.scale-1)>.02)return;
  dialog.style.setProperty('--next-visible-height',viewport.height+'px');
  dialog.style.setProperty('--next-visible-center',(viewport.offsetTop+viewport.height/2)+'px');
 }
 for(const type of ['resize','scroll'])viewport?.addEventListener(type,fit);
 let context=null,busy=false;
 function dismiss(){
  context=null;
  if(dialog.open)dialog.close();
 }
 const stay=()=>{dismiss();$('cartonBack').focus({preventScroll:true});};
 $('outboundNextClose').onclick=stay;
 $('outboundNextSearch').onclick=()=>{dismiss();onSearch();};
 dialog.addEventListener('cancel',event=>{event.preventDefault();stay();});
 form.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&(event.repeat||event.isComposing||event.keyCode===229))event.preventDefault();
 });
 field.addEventListener('input',()=>{feedback.textContent='';field.removeAttribute('aria-invalid');});
 function inform(message){
  feedback.textContent=message;field.setAttribute('aria-invalid','true');field.focus({preventScroll:true});field.select();
 }
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!context||busy||!dialog.open||!field.value.trim())return;
  const request=context,result=resolve(field.value);
  if(result.kind==='missing')return inform(l('등록된 박스 라벨이 아니에요. 라벨을 다시 확인해 주세요.','This is not a registered carton label. Check the label and try again.'));
  if(result.kind==='ambiguous')return inform(l('같은 라벨이 여러 박스에 있어요. 출고 검색에서 주문을 선택해 주세요.','Several cartons have this label. Choose the order in Outbound search.'));
  if(result.group===request.group&&result.box===request.box)return inform(l('방금 검수를 마친 박스예요. 다음 박스 라벨을 찍어 주세요.','This is the carton you just finished. Scan the next carton label.'));
  busy=true;field.readOnly=true;submit.disabled=true;
  try{
   const active=()=>context===request&&dialog.open;
   const opened=await openInspection(result.group,result.box,{active,advance:dismiss});
   if(!opened&&active())inform(l('이 박스를 열지 못했어요. 라벨을 다시 읽거나 출고 검색을 이용해 주세요.','Could not open this carton. Rescan the label or use Outbound search.'));
  }finally{
   field.readOnly=false;submit.disabled=false;busy=false;
  }
 };
 return {
  active:()=>dialog.open,
  dismiss,
  open(selection){
   context=selection;
   $('outboundNextPrevious').textContent=l('완료한 박스: ','Finished carton: ')+selection.box;
   field.value='';feedback.textContent='';field.removeAttribute('aria-invalid');
   dialog.showModal();fit();
   field.focus({preventScroll:true});
  },
 };
}
