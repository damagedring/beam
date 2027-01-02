import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect,test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { workbook, attachReference, openIntake } from './intake-fixture.mjs';
import { enterScan } from './beam-fixture.mjs';

const openFolders=async(page)=>{
 await page.locator('#beamWorkFolder').press('Enter');
 await expect(page.locator('#workFolderDialog')).toBeVisible();
 return page.locator('#workFolderDialog');
};
const portable=page=>page.locator('.beam-portable-dialog');
const settings=async(page)=>{
 const folders=await openFolders(page);
 await folders.getByRole('button',{name:'검수 보관 파일 설정'}).click();
 return portable(page);
};
const save=async(page,dialog,label,info)=>{
 const downloadEvent=page.waitForEvent('download',{timeout:12_000}).catch(error=>error);
 await dialog.getByRole('button',{name:label,exact:true}).click();
 const download=await downloadEvent;
 if(download instanceof Error)throw Error('Expected archive download: '+await dialog.getByRole('status').last().textContent(),{cause:download});
 const path=info.outputPath(download.suggestedFilename());
 await download.saveAs(path);
 return {name:download.suggestedFilename(),path};
};


for(const mode of protectedArchives?['encrypted','plain']:['plain'])test('selected '+mode+' Intake archive retains 101 equal-time scans across source and cold reader pages',async({browser,baseURL},info)=>{
 test.setTimeout(120_000); // Separate from the existing five-workflow budget; 101 native UI submissions.
 const launch=new URL(baseURL);launch.hostname='localhost';
 const offlineUrl=new URL('archive-reader/',launch).href;
 const contexts=[];
 const at='2026-04-20T02:30:00.000Z';
 const plain=mode==='plain';
 const codes=Array.from({length:101},(_,n)=>n%2?'0000003':'0000001');
 if(plain)[codes[1],codes[2]]=[codes[2],codes[1]]; // A-B-A vs A-A-B, identical totals and timestamps.
 async function start(transport,viewport={width:1440,height:900},standalone=false){
  const context=await browser.newContext({locale:'ko-KR',timezoneId:'Asia/Seoul',viewport,reducedMotion:'reduce'});
  contexts.push(context);
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>requests.push(request.url()));
  if(transport){
   const cdp=await context.newCDPSession(page);
   await cdp.send('WebAuthn.enable');
   await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
    protocol:'ctap2',ctap2Version:'ctap2_1',transport,hasPrf:true,
    hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,
   }});
  }
  await page.goto(standalone?offlineUrl:launch.href);
  await expect(page.locator(standalone?'#portableReaderOpen':'#beamHome')).toBeVisible();
  return {context,page,errors,requests,standalone};
 }
 async function provision(device,scope,role){
  const {page}=device;
  if(device.standalone)await page.locator('#portableReaderSettings').click();
  const dialog=device.standalone?portable(page):await settings(page);
  await dialog.getByLabel('보관 작업공간 코드').fill(scope);
  await dialog.getByLabel('만들 키').selectOption(role);
  await dialog.getByRole('button',{name:'이 기기에서 키 만들기'}).click();
  await expect(dialog.getByLabel('공개 열람 정보')).toBeVisible();
  const recipient=await dialog.getByLabel('공개 열람 정보').inputValue();
  const fingerprint=await dialog.getByLabel('다른 경로로 확인할 지문').inputValue();
  const file=await save(page,dialog,'보호된 키 파일 저장',info);
  expect(file.name).toMatch(/^beam-(reader|recovery)-[a-f0-9]{12}\.beam-key$/);
  expect((await readFile(file.path,'utf8'))).not.toContain('AGE-SECRET-KEY');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
  if(!device.standalone)await page.locator('#workFolderClose').click();
  return {recipient,fingerprint,file};
 }
 async function authorize(device,dialog,a,b){
  await dialog.getByLabel('열람 키 공개 정보',{exact:true}).fill(a.recipient);
  await dialog.getByLabel('복구 키 공개 정보',{exact:true}).fill(b.recipient);
  await dialog.getByLabel('독립적으로 확인한 열람 지문').fill(a.fingerprint);
  await dialog.getByLabel('독립적으로 확인한 복구 지문').fill(b.fingerprint);
  await dialog.getByRole('button',{name:'두 키 확인하고 사용'}).click();
  await expect(dialog.getByRole('status')).toHaveText('이 탭에서 선택한 완료 기록을 내보낼 수 있어요.');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
  await device.page.locator('#workFolderClose').click();
 }

 try{
  const writer=await start(),reader=plain?null:await start('internal');
  const offline=await start(plain?null:'usb',{width:390,height:844},true);
  let recoveryKey;
  if(!plain){
   const dialog=await settings(writer.page);
   await dialog.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await dialog.getByRole('button',{name:'새 작업공간 코드'}).click();
   const scope=await dialog.getByLabel('보관 작업공간 코드').inputValue();
   const readerKey=await provision(reader,scope,'reader');
   recoveryKey=await provision(offline,scope,'recovery');
   expect(readerKey.recipient).not.toBe(recoveryKey.recipient);
   await authorize(writer,dialog,readerKey,recoveryKey);
  }
  // Only Date is fixed; real input events, DOM, timers, ScopedHistoryDirectory and IndexedDB are used.
  const {page}=writer;
  await page.clock.setFixedTime(new Date(at));
  await attachReference(page,...workbook(undefined,false,undefined,'original',[51,50]));
  await openIntake(page);
  const scan=page.locator('#returnIntakeScan');
  await enterScan(scan,'001234');
  await expect(page.locator('#returnIntakeProgress')).toContainText('0 / 101 EA');
  for(const [index,code] of codes.entries()){
   await enterScan(scan,code);
   // Intake intentionally rejects a scan arriving before its prior durable write has settled.
   if(index<100)await expect(page.locator('#returnIntakeProgress')).toHaveText((index+1)+' / 101 EA');
  }
  await expect(page.locator('#returnIntakeNotice')).toContainText('입고 기록 완료');
  await leaveFinishedLauncher(page,{next:true,result:'101 / 101 EA'});

  await expect(page.locator('#returnIntakeHistory')).toHaveAttribute('open','');
  const matching=page.locator('#returnIntakeLog details').filter({has:page.locator('summary').getByText('ORDER-0',{exact:true})});
  await expect(matching).toHaveCount(1);
  await matching.locator('summary').click();
  const liveRows=matching.locator('ol > li');
  await expect(liveRows).toHaveCount(100);
  expect(await liveRows.evaluateAll(lines=>lines.map(line=>line.value))).toEqual(Array.from({length:100},(_,n)=>101-n));
  await matching.getByRole('button',{name:'이전 스캔 더 보기'}).click();
  await expect(liveRows).toHaveCount(101);
  expect(await liveRows.evaluateAll(lines=>lines.map(line=>[
   line.value,line.textContent.match(/\b000000[13]\b/)?.[0],line.querySelector('time').dateTime,
  ]))).toEqual(codes.map((code,n)=>[n+1,code,at]).reverse());

  const snapshot=()=>page.evaluate(async()=>{
   const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
   return createIndexedRecoveryStore(undefined,'beam-b2c-return-intake').transact('readonly',(records,finish)=>{
    const request=records.getAll();request.onsuccess=()=>finish(request.result);
   });
  });
  const saved=await snapshot();
  expect(saved.filter(entry=>entry.kind==='event')).toHaveLength(101);
  await page.evaluate(()=>{
   window.archiveProofIntakeWrites=[];
   for(const method of ['add','put','delete','clear']){
    const original=IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method]=function(...args){
     if(this.transaction.db.name==='beam-b2c-return-intake')window.archiveProofIntakeWrites.push(method);
     return original.apply(this,args);
    };
   }
  });
  await matching.getByRole('button',{name:'이 검수만 내보내기'}).click();
  const file=await save(page,portable(page),'.beam 파일 저장',info);
  expect(file.name).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
  expect((await readFile(file.path))[11]).toBe(plain?0:1);
  expect(await snapshot()).toEqual(saved);
  expect(await page.evaluate(()=>window.archiveProofIntakeWrites)).toEqual([]);

  await offline.page.locator('#portableReaderPrepare').click();
  await expect(offline.page.locator('#portableReaderStatus')).toContainText('이 기기에서 오프라인으로 열 수 있어요.');
  await offline.context.setOffline(true);
  await offline.page.goto('about:blank');
  expect((await offline.page.goto(offlineUrl)).fromServiceWorker()).toBe(true);
  expect(await offline.page.evaluate(()=>indexedDB.databases())).toEqual([]);
  const initial=offline.requests.length;
  await offline.page.locator('#portableReaderOpen').click();
  const vault=portable(offline.page);
  await vault.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles(file.path);
  const keyField=vault.getByLabel('보호된 키 파일 (.beam-key)',{exact:true});
  if(plain)await expect(keyField).toBeHidden();
  else await keyField.setInputFiles(recoveryKey.file.path);
  await vault.getByRole('button',{name:plain?'검증하고 보기':'잠금 해제하고 보기'}).click();
  await expect(vault.getByRole('heading',{name:'완료 당시 검수 기록'})).toBeVisible();
  await expect(vault.getByText('ORDER-0',{exact:true})).toBeVisible();
  await expect(vault.getByText('101 / 101 EA',{exact:true})).toBeVisible();
  await expect(vault.locator('li small')).toHaveText([
   /PRODUCT-A.*0000001.*예정 51 EA.*실물 51 EA/, /PRODUCT-B.*0000003.*예정 50 EA.*실물 50 EA/,
  ]);
  await expect(vault.locator('.beam-portable-body')).not.toContainText(/ORDER-1|Mailer|PKG002/);
  await vault.getByRole('button',{name:'스캔 기록',exact:true}).click();
  const list=vault.locator('ol > li');
  const next=vault.getByRole('button',{name:'다음',exact:true});
  for(const start of [0,50,100]){
   if(start)await next.click();
   const expected=codes.slice(start,start+50).map((code,i)=>[
    start+i+1,(code==='0000001'?'Original jacket':'Original cap')+' · '+code+' · 1 EA',at,
   ]);
   await expect(list).toHaveCount(expected.length);
   expect(await list.evaluateAll(lines=>lines.map(line=>[line.value,line.querySelector('strong').textContent,
    line.querySelector('time').dateTime]))).toEqual(expected);
  }
  await expect(next).toBeDisabled();
  expect(await offline.page.evaluate(()=>indexedDB.databases())).toEqual([]);
  expect(offline.requests).toHaveLength(initial);
  expect(await snapshot()).toEqual(saved);
  expect(await page.evaluate(()=>window.archiveProofIntakeWrites)).toEqual([]);
  for(const device of [writer,reader,offline].filter(Boolean))expect(device.errors).toEqual([]);
 }finally{
  await Promise.all(contexts.map(context=>context.close().catch(()=>{})));
 }
});
