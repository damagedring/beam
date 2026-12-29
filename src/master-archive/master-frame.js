export const maxMasterBytes=64*1024*1024;
export const maxMasterMembers=4096;
export const maxMasterMetadata=8*1024*1024;
export const maxMasterPage=50;
export const masterHeaderBytes=16;
export const scopePattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const digestPattern=/^[a-f0-9]{64}$/;
export const modes=new Set(['plain','encrypted']);
export const workflows=['outbound','inventory','returns','blind-returns','b2c-intake'];
export const fail=code=>{throw Object.assign(Error('Beam master '+code),{code});};
export const shape=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).sort().join(',')===keys;
export const safeText=(x,max)=>typeof x==='string'&&x.length>0&&x.length<=max&&x.isWellFormed()&&!x.includes('\0');
export const hashBytes=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
 n=>n.toString(16).padStart(2,'0')).join('');
export const hashBlob=async blob=>hashBytes(await blob.arrayBuffer());
export async function guard(authorize,signal){
 signal?.throwIfAborted();
 if(await authorize?.()!==true)fail('locked');
 signal?.throwIfAborted();
}

const magic=Uint8Array.of(0x42,0x45,0x41,0x4d,0x0d,0x0a,0x1a,0x0a);
const cipherBudget=256*1024;
export const maxMasterCiphertext=maxMasterBytes+cipherBudget;
export const masterFormat=Object.freeze({kind:'beam-master-archive',version:1});
export const maxMasterFileBytes=masterHeaderBytes+maxMasterCiphertext;
const check=(mode,size)=>{
 if(!modes.has(mode)||!Number.isSafeInteger(size)||size<1||
  size>(mode==='plain'?maxMasterBytes:maxMasterCiphertext))fail('bounds');
};
export async function readMasterFrame(file){
 if(!(file instanceof Blob)||file.size<masterHeaderBytes)fail('not-master');
 if(file.size>maxMasterFileBytes)fail('bounds');
 const prefix=new Uint8Array(await file.slice(0,masterHeaderBytes).arrayBuffer());
 if(!magic.every((byte,index)=>prefix[index]===byte)||prefix[10]!==2)fail('not-master');
 if(prefix[8]!==1||prefix[9]!==1||prefix[11]>1)fail('unsupported-master');
 const mode=prefix[11]===1?'encrypted':'plain';
 const size=new DataView(prefix.buffer).getUint32(12);
 check(mode,size);
 if(file.size!==masterHeaderBytes+size)fail('damaged-master');
 return {mode,body:file.slice(masterHeaderBytes)};
}
export function wrapMasterFrame(body,mode){
 if(!(body instanceof Blob))fail('invalid-master');
 check(mode,body.size);
 const prefix=new Uint8Array(masterHeaderBytes);
 prefix.set(magic);
 prefix.set([1,1,2,mode==='encrypted'?1:0],8);
 new DataView(prefix.buffer).setUint32(12,body.size);
 return new Blob([prefix,body],{type:'application/octet-stream'});
}
export function checkedMasterScope(scope){
 if(typeof scope!=='string'||!scopePattern.test(scope)||!/[1-9a-f]/.test(scope))fail('invalid-scope');
 return scope;
}
