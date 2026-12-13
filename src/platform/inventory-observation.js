// This is evidence about when Beam admitted an input, not a claim about the
// worker's original physical scan. In a paste, only the import time is known.
const clock = value => Number.isSafeInteger(value)&&Math.abs(value)<=8.64e15;
const datum = (value,limit) => typeof value==='string'&&value.isWellFormed()&&value.length<=limit;
const object = value => value&&typeof value==='object'&&!Array.isArray(value);
let timezone;
export function validInventoryObservation(value,at){
 if(!object(value)||Object.keys(value).sort().join(',')!=='importId,importRow,method,physicalAt,product,recordedAt,result,timeZone'||
    !clock(at)||value.recordedAt!==at||
    !['accepted','excess','unexpected'].includes(value.result)||
    !datum(value.timeZone,64)||!/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(value.timeZone))return false;
 const paste=value.method==='paste';
 if(paste?(value.physicalAt!==null||typeof value.importId!=='string'||!(/^[a-f0-9-]{36}$/u.test(value.importId))||!Number.isSafeInteger(value.importRow)||value.importRow<1||value.importRow>1_000_000):
    (!['field','camera'].includes(value.method)||value.importId!==null||value.importRow!==null||value.physicalAt!==(value.method==='camera'?at:null)))return false;
 if(value.product===null)return value.result==='unexpected';
 return value.result!=='unexpected'&&object(value.product)&&Object.keys(value.product).sort().join(',')==='barcode,name,sku'&&
   datum(value.product.sku,200)&&datum(value.product.barcode,200)&&datum(value.product.name,1000)&&
   !!(value.product.sku||value.product.barcode);
}

export function captureInventoryObservation(event,source){
 const paste=Number.isSafeInteger(source?.pasteRow);
 const result={method:paste?'paste':source==='camera'?'camera':'field',recordedAt:event.at,physicalAt:source==='camera'?event.at:null,
  importId:paste?source.pasteId:null,importRow:paste?source.pasteRow:null,timeZone:timezone??=(Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'),result:event.result,
  product:event.key===null?null:{sku:event.sku||'',barcode:event.barcode||'',name:event.name||''}};
 return validInventoryObservation(result,event.at)?result:undefined;
}

export function sameInventoryObservation(left,right){
 if(!left||!right)return left===right;
 return left.method===right.method&&left.recordedAt===right.recordedAt&&left.physicalAt===right.physicalAt&&
  left.importId===right.importId&&left.importRow===right.importRow&&left.timeZone===right.timeZone&&left.result===right.result&&
  left.product?.sku===right.product?.sku&&left.product?.barcode===right.product?.barcode&&left.product?.name===right.product?.name;
}
