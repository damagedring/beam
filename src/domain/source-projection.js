// Source rows are deliberately session-only. No workbook values are added to
// inspection backups, local checkpoints, recovery or provider payloads.
const metadata=new WeakMap(),cartonLines=new WeakMap();
const text=value=>value==null?'':String(value);
export function sourceCapture(header,roles={}){
 return {headers:Array.from(header,text),roles:{...roles},valid:true,cells:0,chars:0,omitted:false};
}
export function captureSourceRow(row,source,values,number){
 const width=Math.max(source.headers.length,values.length);
 // Bound the extra local view only; importing/inspecting continues normally.
 if(source.valid){
  source.cells+=width;
  source.chars+=values.reduce((n,v)=>n+text(v).length,0);
  if(source.cells>1_000_000||source.chars>32_000_000||width>1024)source.valid=false;
 }
 if(source.valid)while(source.headers.length<width)source.headers.push('');
 metadata.set(row,source.valid?{source,cells:Array.from(values,v=>v===null?null:text(v)),number}:null);
}
export function sourceFromRow(row,record,fallback,number){
 if(metadata.has(row))metadata.set(record,metadata.get(row));
 else if(fallback){captureSourceRow(row,fallback,row,number);metadata.set(record,metadata.get(row));}
 return record;
}
export const sourceRow=record=>{const value=metadata.get(record);return value?.source.valid?value:null;};
export const keepCartonSource=(index,lines)=>{cartonLines.set(index,lines);return index;};
export const cartonSource=index=>cartonLines.get(index)??[];

// Only known product/planned-quantity labels may accompany a local normalized
// recovery baseline. They are display metadata, never reference values or proof.
const recoveredLabels=new WeakMap();
const labelRoles=['sku','barcode','name','brand','qty'];
const safeLabel=value=>typeof value==='string'&&value.length>0&&value.length<=96&&value.isWellFormed()&&/^[\p{L}\p{N} _./()\-·]+$/u.test(value)&&/\p{L}/u.test(value)&&!/[0-9]{7,}|[0-9]{2,4}[- ][0-9]{3,4}[- ][0-9]{4}/u.test(value);
export function checkedRecoveredHeaderLabels(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!labelRoles.includes(k)||!safeLabel(value[k])))return null;
 return Object.fromEntries(labelRoles.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
}
export function mappedRecoveryLabels(records){
 let agreed=null;const visited=new Set();
 for(const row of records){
  const source=sourceRow(row)?.source,stored=recoveredLabels.get(row),identity=source??stored;
  if(!identity)return null;if(visited.has(identity))continue;visited.add(identity);
  const labels=source?Object.fromEntries(labelRoles.flatMap(role=>safeLabel(source.headers[source.roles[role]])?[[role,source.headers[source.roles[role]]]]:[])):stored;
  if(!labels)return null;
  if(!agreed)agreed={...labels};else for(const role of Object.keys(agreed))if(agreed[role]!==labels[role])delete agreed[role];
 }
 return agreed&&Object.keys(agreed).length?agreed:null;
}
export function attachRecoveredHeaderLabels(records,value){
 const labels=checkedRecoveredHeaderLabels(value);if(!labels)return false;
 for(const row of records)if(row&&typeof row==='object')recoveredLabels.set(row,labels);
 return true;
}
