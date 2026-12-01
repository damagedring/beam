import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readDriveReference} from '../drive-export/core.mjs';
const defaults={id:'FILE_1',accessToken:'synthetic',resourceKey:'KEY_2'};
const xlsx='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function mock({name='Fictional.xlsx',mime=xlsx,defined=21*1024*1024,actual=defined,canDownload=true}={}){
 const calls=[];
 return {calls,request:async(url,options)=>{
  calls.push({url,options});
  if(url.includes('fields='))return Response.json({id:defaults.id,name,trashed:false,capabilities:{canDownload},size:String(defined),mimeType:mime});
  return new Response(new ReadableStream({start(stream){
   for(let offset=0;offset<actual;offset+=1024*1024)stream.enqueue(new Uint8Array(Math.min(1024*1024,actual-offset)));
   stream.close();
  }}));
 }};
}
test('downloads only the picked Excel blob at realistic RAW size',async()=>{
 const {calls,request}=mock();
 const result=await readDriveReference({...defaults,request});
 assert.equal(result.name,'Fictional.xlsx');assert.equal(result.bytes.byteLength,21*1024*1024);
 assert.equal(calls.length,2);
 for(const {url,options} of calls){
  assert.match(url,/^https:\/\/www.googleapis.com\/drive\/v3\/files\/FILE_1\?supportsAllDrives=true&/);
  assert.equal(options.headers['X-Goog-Drive-Resource-Keys'],'FILE_1/KEY_2');
  assert.equal(options.redirect,'error');
 }
});
test('supports profiles; refuses a native Sheet, denied or oversized files before requesting bytes',async()=>{
 const allowed=mock({name:'Fictional.json',mime:'application/json',defined:20});
 assert.equal((await readDriveReference({...defaults,request:allowed.request})).name,'Fictional.json');
 for(const config of [{mime:'application/vnd.google-apps.spreadsheet'},{canDownload:false},{defined:31*1024*1024},{name:'path\\source.xlsx'},{name:'too-large.json',mime:'application/json',defined:2_000_001}]){
  const {calls,request}=mock(config);
  await assert.rejects(readDriveReference({...defaults,request}),/invalid-reference-file/);
  assert.equal(calls.length,1);
 }
});
test('refuses an incomplete or oversized response even after acceptable metadata',async()=>{
 for(const actual of [9,11]){
  const {request}=mock({defined:10,actual});
  await assert.rejects(readDriveReference({...defaults,request}),/file-size-changed/);
 }
});
