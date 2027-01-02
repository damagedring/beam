import {protectedArchives} from '../../src/inspection-archive/frame.js';
import { expect,test } from '@playwright/test';

if(protectedArchives)test('offline replacement keys protect future inspections without revoking historical copies',async({browser,baseURL})=>{
 test.setTimeout(80_000); // Two independently prepared key pairs plus one writer.
 const target=new URL(baseURL);target.hostname='localhost';
 const scope='2d9c8e79-8952-4dbf-945d-c80ef6e882b3';
 const at='2026-12-13T17:00:00.000Z',run='00042';
 const projection={workflow:'b2c-intake',workId:run,runId:run,revisionId:run+':1',receipt:'DEMO-0008',completedAt:at,
   events:[[JSON.stringify([run,1]),1,'0000001',at,'Asia/Seoul',null,null]],
   items:[['0000001','SKU-0001','자가 검증 재킷','Synthetic',1,1]]};
 const contexts=[];
 async function prepare(transport){
  const context=await browser.newContext(), page=await context.newPage(),requests=[];
  contexts.push(context);
  if(transport){
   const cdp=await context.newCDPSession(page);
   await cdp.send('WebAuthn.enable');
   await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',
     transport,hasPrf:true,hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  }
  page.on('request',request=>requests.push(request.url()));
  await page.goto(target.href);
  await page.evaluate(async()=>{
   const {createLocalArchiveExchange}=await import(new URL('inspection-archive/local-exchange.js',document.baseURI));
   window.authorized=true;
   window.exchange=createLocalArchiveExchange({origin:location.origin,canUse:()=>window.authorized});
  });
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  return {page,requests,initial:requests.length};
 }
 async function holder(role,generation){
  const result=await prepare(role==='reader'?'internal':'usb');
  const info=await result.page.evaluate(async params=>{
   const key=await exchange.provision(params);
   window.separateFile=key.bytes;
   return {recipient:key.recipient,fingerprint:key.fingerprint,role:key.role,generation:key.generation};
  },{role,generation,scope});
  return {...result,info};
 }
 const enroll=(writer,reader,recovery,generation)=>writer.page.evaluate(async params=>{
   try{await exchange.enroll(params);return 'approved';}catch(error){return error.code;}
  },{scope,generation,reader:reader.info.recipient,recovery:recovery.info.recipient,
    fingerprints:{reader:reader.info.fingerprint,recovery:recovery.info.fingerprint}});
 const write=writer=>writer.page.evaluate(async record=>{
   const ready=await exchange.save({prepare:async()=>({status:'ready',record,isCurrent:async()=>true}),stillSelected:()=>true});
   return Array.from(ready.file);
  },projection);
 const open=(holder,bytes)=>holder.page.evaluate(async array=>{
   try{return await exchange.open({key:new Blob([separateFile]),file:new Blob([new Uint8Array(array)])});}
   catch(error){return {code:error.code};}
  },bytes);
 try{
  const writer=await prepare();
  const r1=await holder('reader',1),s1=await holder('recovery',1);
  const r2=await holder('reader',2),s2=await holder('recovery',2);
  expect(await enroll(writer,r1,s1,1)).toBe('approved');
  const original=await write(writer);
  expect(await open(r1,original)).toEqual({record:projection,role:'reader'});
  expect(await open(s1,original)).toEqual({record:projection,role:'recovery'});
  expect(await enroll(writer,r2,s1,2)).toBe('locked');
  expect(await enroll(writer,r2,s2,2)).toBe('approved');
  expect(await enroll(writer,r1,s1,1)).toBe('locked');
  const successor=await write(writer);
  expect(successor).not.toEqual(original);
  expect(await open(r1,successor)).toEqual({code:'locked-or-damaged'});
  expect(await open(s2,original)).toEqual({code:'locked-or-damaged'});
  expect(await open(r2,successor)).toEqual({record:projection,role:'reader'});
  expect(await open(s2,successor)).toEqual({record:projection,role:'recovery'});
  expect(await open(s1,original)).toEqual({record:projection,role:'recovery'});
  const falseFile=await r2.page.evaluate(async()=>{
   try{await exchange.open({key:new Blob([separateFile]),file:new File(['not an archive'],'invalid.beam')});}
   catch(error){return error.code;}
  });
  expect(falseFile).toBe('not-beam');
  for(const peer of [writer,r1,s1,r2,s2])expect(peer.requests).toHaveLength(peer.initial);
 }finally{
  await Promise.all(contexts.map(context=>context.close().catch(()=>{})));
 }
});
