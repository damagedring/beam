export function bindPhysicalFinishGrade({$,l,node,getProfile,active,onApply,openDialog}){
 const dialog=$('physicalFinishGrade'),field=$('physicalFinishGradeCode');
 function open(){
  const record=active();
  if(!record||record.finishedAt||dialog.open)return;
  const options=getProfile();
  field.replaceChildren(node('option',l('프로필 등급 선택','Select profile grade')));field.firstChild.value='';
  for(const {code,condition} of options){
   const choice=node('option',code+' · '+(condition==='SELLABLE'?l('가용','Sellable'):l('불용','Non-sellable')));
   choice.value=code;field.append(choice);
  }
  $('physicalGradeUnavailable').hidden=options.length>0;
  $('physicalFinishGradeApply').disabled=true;field.disabled=!options.length;
  field.onchange=()=>{$('physicalFinishGradeApply').disabled=!field.value;};
  $('physicalFinishGradeForm').onsubmit=event=>{
   event.preventDefault();
   if(active()!==record)return dialog.close();
   const selection=getProfile().find(({code})=>code===field.value);
   if(!selection)return;
   dialog.close();onApply(record,selection);
  };
  openDialog('physicalFinishGrade','physicalFinish','physicalFinishGradeTitle');
 }
 $('physicalFinishGradeClose').onclick=()=>dialog.close();
 return {open};
}
function sum(values) {
 let total=0;
 for(const value of values){total+=value;if(!Number.isSafeInteger(total))return null;}
 return total;
}
export function physicalPlannedTotal(reference){
 const rows=reference?.rows;
 return rows?.length&&rows.every(row=>row.checked!==null)?sum(rows.map(row=>row.checked)):null;
}
