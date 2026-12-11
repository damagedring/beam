export const workDetailLimits = Object.freeze({workName:80, workWaybill:64});

export function validWorkDetails(work) {
  return Object.entries(workDetailLimits).every(([key,max])=>{
    const value=work[key];
    return value===undefined || typeof value==='string' && value.length<=max &&
      value===value.trim() && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
  });
}
