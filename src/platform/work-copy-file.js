const maximum=32*1024*1024;

export function saveWorkCopy(format,body) {
  const blob=new Blob([JSON.stringify({format,version:1,...body})],{type:'application/json'});
  if(blob.size>maximum)throw Error('Work copy is too large');
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;
  link.download=format+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export async function readWorkCopy(file) {
  if(!(file instanceof Blob)||!file.size||file.size>maximum)throw Error('Invalid work copy size');
  const value=JSON.parse(await file.text());
  if(typeof value?.format!=='string'||value.version!==1)throw Error('Unsupported work copy');
  return value;
}
