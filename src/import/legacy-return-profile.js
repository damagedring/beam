import {MappingCore} from './mapping/profiles.js';

const kind='beam-blind-return-columns';
const required=['seller','sku','qty'], optional=['name','barcode','grade','order'], roles=[...required,...optional];
export const legacyReturnProfileMaxBytes=16*1024;

function validateHeaders(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(key=>!roles.includes(key)))return null;
 const out={};
 for(const key of roles){
  const value=Object.hasOwn(v,key)?v[key]:'';
  if(value===''&&!required.includes(key))continue;
  if(typeof value!=='string'||value.length<1||value.length>160||!value.isWellFormed()||
     /[\x00-\x1f\x7f]/u.test(value)||!MappingCore.comparableHeader(value))return null;
  out[key]=value;
 }
 return new Set(Object.values(out).map(MappingCore.comparableHeader)).size===Object.keys(out).length?out:null;
}

export function readLegacyReturnProfile(text){
 try{
  if(new TextEncoder().encode(text).length>legacyReturnProfileMaxBytes)return null;
  const v=JSON.parse(text);
  if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='headers,kind,version'||v.kind!==kind||v.version!==1)return null;
  return validateHeaders(v.headers);
 }catch{return null;}
}

export function writeLegacyReturnProfile(headers){
 const validated=validateHeaders(headers);
 return validated?JSON.stringify({kind,version:1,headers:validated},null,2)+'\n':null;
}
