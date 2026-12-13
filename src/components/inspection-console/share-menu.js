// The workflow captures and revalidates the share subject. This controller owns
// only the scanner-safe menu's visibility, scope label and focus return.
export function bindInspectionShareMenu({trigger,pane,closeButton,action,scopeLabel,capture,isCurrent,onAction,onStale=()=>{}}){
 let target=null;
 const close=()=>{if(pane.open)pane.close();};
 trigger.onclick=()=>{
  if(trigger.disabled||pane.open)return;
  const next=capture();
  if(!next)return;
  target=next;
  scopeLabel.textContent=next.label;
  pane.showModal();
 };
 closeButton.onclick=close;
 pane.addEventListener('close',()=>{
  if(pane.open)return;
  const closedTarget=target;target=null;
  if(closedTarget&&isCurrent(closedTarget)&&trigger.getClientRects().length&&!trigger.disabled)trigger.focus({preventScroll:true});
 });
 action.onclick=()=>{
  const selected=pane.open&&target;
  if(!selected)return;
  close();
  if(isCurrent(selected))void onAction(selected);
  else onStale(selected);
 };
 return {close,closeWhenStale(){if(pane.open&&target&&!isCurrent(target))close();}};
}
