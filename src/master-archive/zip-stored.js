// A ZIP32 STORE subset: owned names only, no ZIP64, flags, extras, links,
// compression, comments, data descriptors or multiple disks. No extraction
// to a filesystem. Catalog reads do not materialize member bodies.
import {fail,maxMasterBytes,maxMasterMembers} from './master-frame.js';
const localSignature=0x04034b50, centralSignature=0x02014b50, endSignature=0x06054b50;
const localBytes=30,centralBytes=46,endBytes=22,chunkBytes=256*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const legalName=/^(?:master\.json|journal\.json|catalog\.json|objects\/[a-f0-9]{64}\.beam)$/;
const table=Uint32Array.from({length:256},(_,value)=>{
 for(let i=0;i<8;i++)value=(value>>>1)^(value&1?0xedb88320:0);
 return value>>>0;
});
const bytesOf=(blob,start,end)=>blob.slice(start,end).arrayBuffer().then(value=>new Uint8Array(value));
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
const u16=(d,n)=>d.getUint16(n,true);
const u32=(d,n)=>d.getUint32(n,true);
const set16=(d,n,value)=>d.setUint16(n,value,true);
const set32=(d,n,value)=>d.setUint32(n,value,true);
const output=(type,length)=>{
 const bytes=new Uint8Array(length),d=view(bytes);
 set32(d,0,type);
 return {bytes,d};
};
export async function zipCrc(blob,signal){
 let crc=0xffffffff;
 for(let offset=0;offset<blob.size;offset+=chunkBytes){
  signal?.throwIfAborted();
  const bytes=await bytesOf(blob,offset,Math.min(blob.size,offset+chunkBytes));
  for(const b of bytes)crc=(crc>>>8)^table[(crc^b)&255];
 }
 signal?.throwIfAborted();
 return (crc^0xffffffff)>>>0;
}
export function storedZipSize(entries){
 if(!entries.size||entries.size>maxMasterMembers+3)fail('bounds');
 let bytes=endBytes;
 for(const [name,size] of entries){
  if(!legalName.test(name)||!Number.isSafeInteger(size)||size<1||size>maxMasterBytes)fail('invalid-entry');
  // Every admitted name is ASCII. The ZIP writer emits each name twice.
  bytes+=localBytes+centralBytes+2*name.length+size;
 }
 if(bytes>maxMasterBytes)fail('bounds');
 return bytes;
}
export async function writeStoredZip(entries,{signal}={}){
 storedZipSize(new Map([...entries].map(([name,blob])=>[name,blob instanceof Blob?blob.size:0])));
 const locals=[],dir=[];
 let offset=0,dirSize=0;
 for(const [name,blob] of entries){
  const nameBytes=encoder.encode(name),crc=await zipCrc(blob,signal);
  const {bytes:local,d:l}=output(localSignature,localBytes+nameBytes.length);
  const {bytes:central,d:c}=output(centralSignature,centralBytes+nameBytes.length);
  set16(l,4,20);set16(c,4,20);set16(c,6,20);
  // Fixed DOS date 1980-01-01; inspection dates are in the catalog.
  set16(l,12,33);set16(c,14,33);
  set32(l,14,crc);set32(c,16,crc);
  set32(l,18,blob.size);set32(l,22,blob.size);
  set32(c,20,blob.size);set32(c,24,blob.size);
  set16(l,26,nameBytes.length);set16(c,28,nameBytes.length);
  set32(c,42,offset);
  local.set(nameBytes,localBytes);central.set(nameBytes,centralBytes);
  offset+=local.length+blob.size;dirSize+=central.length;
  locals.push(local,blob);dir.push(central);
 }
 const {bytes:end,d}=output(endSignature,endBytes);
 set16(d,8,entries.size);set16(d,10,entries.size);
 set32(d,12,dirSize);set32(d,16,offset);
 signal?.throwIfAborted();
 return new Blob([...locals,...dir,end]);
}
function centralEntry(bytes,cursor){
 const d=view(bytes.subarray(cursor));
 if(d.byteLength<centralBytes||u32(d,0)!==centralSignature||u16(d,4)!==20||
   u16(d,6)!==20||u32(d,8)!==0||u16(d,12)!==0||u16(d,14)!==33||
   u32(d,30)!==0||u32(d,34)!==0||u32(d,38)!==0)fail('invalid-directory');
 const size=u32(d,20),nameLength=u16(d,28);
 const next=cursor+centralBytes+nameLength;
 if(!size||size!==u32(d,24)||nameLength>80||next>bytes.length)fail('invalid-directory');
 const raw=bytes.subarray(cursor+centralBytes,next);
 if(raw.some(x=>x>127))fail('invalid-directory');
 const name=decoder.decode(raw);
 if(!legalName.test(name))fail('invalid-directory');
 return {name,size,offset:u32(d,42),crc:u32(d,16),nameLength,next};
}
export async function readStoredZip(blob,{signal,observe}={}){
 if(!(blob instanceof Blob)||blob.size>endBytes+maxMasterBytes||blob.size<=endBytes)fail('invalid-directory');
 const read=async(start,end,active=signal)=>{
  active?.throwIfAborted();
  observe?.(end-start);
  const bytes=await bytesOf(blob,start,end);
  active?.throwIfAborted();
  return bytes;
 };
 const end=view(await read(blob.size-endBytes,blob.size));
 const count=u16(end,10),length=u32(end,12),offset=u32(end,16);
 if(u32(end,0)!==endSignature||u32(end,4)!==0||u16(end,8)!==count||!count||
   count>maxMasterMembers+3||u16(end,20)!==0||length>count*(centralBytes+80)||
   offset+length+endBytes!==blob.size||blob.size>maxMasterBytes)fail('invalid-directory');
 const directory=await read(offset,offset+length);
 const entries=new Map();
 let cursor=0,expectedOffset=0;
 for(let i=0;i<count;i++){
  const item=centralEntry(directory,cursor);cursor=item.next;
  const data=item.offset+localBytes+item.nameLength;
  if(item.offset!==expectedOffset||data+item.size>offset||entries.has(item.name))fail('invalid-directory');
  expectedOffset=data+item.size;
  entries.set(item.name,{...item,data});
 }
 if(cursor!==length||expectedOffset!==offset)fail('invalid-directory');
 async function member(name,{check=true,signal:active}={}){
  const item=entries.get(name);
  if(!item)fail('missing-member');
  const local=await read(item.offset,item.data,active??null),d=view(local);
  if(u32(d,0)!==localSignature||u16(d,4)!==20||u32(d,6)!==0||u16(d,10)!==0||
    u16(d,12)!==33||u32(d,14)!==item.crc||u32(d,18)!==item.size||u32(d,22)!==item.size||
    u16(d,26)!==item.nameLength||u16(d,28)!==0||decoder.decode(local.subarray(localBytes))!==name)fail('damaged-member');
  const body=blob.slice(item.data,item.data+item.size);
  if(check){
   observe?.(body.size);
   if(await zipCrc(body,active)!==item.crc)fail('damaged-member');
  }
  return body;
 }
 return {names:()=>Array.from(entries.keys()),size:name=>entries.get(name)?.size,member};
}
