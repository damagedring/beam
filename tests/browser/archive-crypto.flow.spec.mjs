import {protectedArchives} from '../../src/inspection-archive/frame.js';
import { expect,test } from '@playwright/test';
import {readFileSync} from 'node:fs';

const {beamReleaseLabel}=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));

if(protectedArchives)test('built offline archive transport unlocks with independently prepared browser PRF credentials',async({browser,baseURL})=>{
 const launch=new URL(baseURL);
 // localhost is the prepared secure-context origin used on both peers.
 launch.hostname='localhost';
 const root=new URL(launch);
 const states=[];
 async function setup(transport,role){
  const context=await browser.newContext(),page=await context.newPage(),requests=[];
  states.push(context);
  const cdp=await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
   protocol:'ctap2',ctap2Version:'ctap2_1',transport,hasPrf:true,
   hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,
  }});
  page.on('request',request=>requests.push(request.url()));
  await page.goto(root.href);
  await expect(page).toHaveTitle('Beam '+beamReleaseLabel);
  await page.evaluate(async()=>{
   const load=path=>import(new URL(path,document.baseURI));
   const [vault,age,codec]=await Promise.all([
    load('inspection-archive/passkey-vault.js'),load('inspection-archive/age-suite.js'),
    load('inspection-archive/protected-file.js'),
   ]);
   window.portableProof={...vault,...age,...codec};
  });
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  const initialRequests=requests.length;
  const key=await page.evaluate(async role=>{
   const vault=portableProof.createArchivePasskeyVault({origin:location.origin});
   const authority={scope:'synthetic-00017',generation:1,role,authorize:()=>true};
   const keyFile=await vault.provision(authority);
   window.portableSession={vault,authority,keyFile};
   return keyFile;
  },role);
  return {context,page,key,requests,initialRequests};
 }
 try{
  const primary=await setup('internal','reader'),recovery=await setup('usb','recovery');
  expect(primary.key.credential).not.toBe(recovery.key.credential);
  expect(primary.key.recipient).not.toBe(recovery.key.recipient);
  expect(JSON.stringify(recovery.key)).not.toContain('AGE-SECRET-KEY');
  const record={workId:'fake-00017',events:['00001','00002','00001'],caption:'가상 검수'};
  const encrypted=await primary.page.evaluate(async ({a,b,record})=>{
   const validateProjection=value=>value.workId==='fake-00017', authorize=()=>true;
   const writer=portableProof.createInspectionFileCodec({
    suite:portableProof.createHybridAgeSuite({readAudience:()=>({reader:a,recovery:b})}),validateProjection,
   });
   const result=await writer.seal(record,{authorize,scope:'synthetic-00017'});
   const {vault,authority,keyFile}=portableSession;
   const reader=portableProof.createInspectionFileCodec({
    suite:portableProof.createHybridAgeSuite(await vault.unlock(keyFile,{...authority,recipient:a})),validateProjection,
   });
   const opened=await reader.open(new Blob([result.file]),{authorize,scope:authority.scope});
   vault.lock();
   return {file:Array.from(result.file),filename:result.filename,opened};
  },{a:primary.key.recipient,b:recovery.key.recipient,record});
  expect(encrypted.filename).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
  expect(encrypted.opened.record).toEqual(record);
  expect(primary.requests).toHaveLength(primary.initialRequests);
  await primary.context.close();
  const recovered=await recovery.page.evaluate(async bytes=>{
   const {vault,authority,keyFile}=portableSession;
   const suite=portableProof.createHybridAgeSuite(await vault.unlock(keyFile,{...authority,recipient:keyFile.recipient}));
   const reader=portableProof.createInspectionFileCodec({suite,validateProjection:value=>value.workId==='fake-00017'});
   const result=await reader.open(new Blob([new Uint8Array(bytes)]),{authorize:authority.authorize,scope:authority.scope});
   vault.lock();
   return result;
  },encrypted.file);
  expect(recovered).toEqual(encrypted.opened);
  expect(recovery.requests).toHaveLength(recovery.initialRequests);
 }finally{
  await Promise.all(states.map(context=>context.close().catch(()=>{})));
 }
});
