// Bound one ASN-less reference consistently from import to recovery and portable export.
export const legacyReturnWorkbookRowLimit=3000;

// A scan owns its values. Field IDs survive renaming and reordering. The
// site's physical grade stays in the original grade and grade-sheet slots.
/**
 * @param {unknown} values
 * @returns {values is Record<string,{name:string,value:string}> | undefined}
 */
export function validEntryValues(values){
 if(values===undefined)return true;
 return values!==null&&typeof values==='object'&&!Array.isArray(values)&&Object.keys(values).length<=128&&
  Object.entries(values).every(([id,v])=>/^f-[a-z0-9-]{1,64}$/i.test(id)&&Object.keys(v??{}).sort().join(',')==='name,value'&&typeof v?.name==='string'&&
   v.name.length>0&&v.name.length<=80&&typeof v.value==='string'&&v.value.length<=2048&&
   [v.name,v.value].every(s=>s.isWellFormed()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(s)));
}
