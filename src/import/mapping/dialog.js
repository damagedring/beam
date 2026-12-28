export function createMappingDialog({document,node,t,getProfileName,getNotify,localizeError=value=>value}) {
 let active=null;
 function cancelled(changeProfile=false){
  const error=Error(t('매핑을 취소했습니다. 기존 데이터와 프로필을 유지합니다.','Mapping cancelled. Existing data and profiles retained.'));
  error.name='AbortError';
  if(changeProfile)error.changeProfile=true;
  return error;
 }
 return function modal(title,build,confirmLabel,canChangeProfile=false,profileName=getProfileName()){
  return new Promise((resolve,reject)=>{
   if(active){reject(Error('A mapping dialog is already open'));return;}
   const focus=document.activeElement;
   const dialog=node('dialog',undefined,{className:'mapping-dialog'});
   active=dialog;
   dialog.setAttribute('aria-labelledby','mappingDialogTitle');
   const heading=node('h2',title,{id:'mappingDialogTitle'});
   const note=node('p',t('현재 프로필 ','Current profile ')+profileName);
   const body=node('div');
   const errorMessage=node('p','',{className:'mapping-error'});
   const actions=node('div',undefined,{className:'mapping-actions'});
   const cancel=node('button',t('취소','Cancel'),{type:'button'});
   const confirm=node('button',confirmLabel||t('연결 확인','Confirm mapping'),{type:'button',className:'primary'});
   errorMessage.setAttribute('role','alert');
   dialog.append(heading,note,body,errorMessage,actions);
   actions.append(cancel,confirm);

   let settled=false;
   function finish(value,error){
    if(settled)return;
    settled=true;
    if(dialog.open)dialog.close();
    dialog.remove();
    active=null;
    if(focus?.isConnected)focus.focus({preventScroll:true});
    if(error)reject(error);
    else resolve(value);
   }
   if(canChangeProfile){
    const useAnother=node('button',t('다른 프로필 사용','Use a different profile'),{type:'button'});
    useAnother.onclick=()=>finish(null,cancelled(true));
    actions.prepend(useAnother);
   }
   let getValue;
   try{getValue=build(body);}
   catch(error){finish(null,error);return;}
   confirm.onclick=async()=>{
    if(confirm.disabled)return;
    confirm.disabled=true;
    try{finish(await getValue());}
    catch(error){
     if(settled)return;
     errorMessage.textContent=localizeError(error.message);
     const notify=getNotify();
     if(notify){errorMessage.classList.add('beam-notice-source');notify(localizeError(error.message),'error',false);}
    }finally{confirm.disabled=false;}
   };
   cancel.onclick=()=>finish(null,cancelled());
   dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null,cancelled());});
   dialog.addEventListener('close',()=>finish(null,cancelled()));
   document.body.append(dialog);
   try{dialog.showModal();(body.querySelector('select,input,button')||cancel).focus();}
   catch(error){finish(null,error);}
  });
 };
}
