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
