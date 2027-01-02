import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {archiveRecipientFingerprint} from '../../src/inspection-archive/audience.js';
import {createInspectionFileCodec} from '../../src/inspection-archive/protected-file.js';
import {createHybridAgeSuite} from '../../src/inspection-archive/age-suite.js';
import {validatePortableReturns} from '../../src/inspection-archive/returns.js';
import {examples,fixtureBytes,records,scope} from '../fixtures/master-archive.mjs';

test.setTimeout(90000);

const scopeLabel='보관 작업공간 코드';
const archivePage=baseURL=>new URL('archive-reader/',baseURL.replace('127.0.0.1','localhost')).href;
const inspect=page=>page.locator('dialog[aria-labelledby=beamMasterArchiveTitle]');

for(const [locale,width,label] of [['en-US',320,'Close'],['ko-KR',390,'닫기']]){
 test(`the master archive close glyph stays inside its hit target in ${locale}`,async({browser,baseURL},info)=>{
  const page=await browser.newPage({locale,viewport:{width,height:740},hasTouch:true});
  try{
   await page.goto(archivePage(baseURL));
   const opener=page.locator('#portableReaderMaster');
   await opener.tap();
   const close=inspect(page).getByRole('button',{name:label,exact:true});
   const ink=await close.evaluate(button=>{
    const range=document.createRange();range.selectNodeContents(button);
    const bounds=range.getBoundingClientRect(),target=button.getBoundingClientRect();
    return {start:bounds.left-target.left,end:target.right-bounds.right,width:target.width};
   });
   expect(ink.width).toBeGreaterThanOrEqual(44);
   expect.soft(ink.start).toBeGreaterThanOrEqual(0);
   expect.soft(ink.end).toBeGreaterThanOrEqual(0);
   await page.screenshot({path:info.outputPath('archive-close.png')});
   await close.tap();
   await expect(inspect(page)).toBeHidden();
   await expect(opener).toBeFocused();
  }finally{await page.close();}
 });
}
const file=(value,name)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(value)});
const selectFiles=(d,values)=>d.getByLabel('추가할 제출 파일 (.beam)',{exact:true}).setInputFiles(values);
const dstatus=d=>d.locator('.beam-portable-status');
async function openView(page){
 await page.getByRole('button',{name:'통합 .beam 보관함'}).click();
 const dlg=inspect(page);
 await expect(dlg).toBeVisible();
 return dlg;
}
async function prepared(page){
 await page.getByRole('button',{name:'이 기기에 오프라인 읽기 준비'}).click();
 await expect(page.locator('#portableReaderStatus')).toContainText('이 기기에서 오프라인으로 열 수 있어요');
}
async function create(d,mode='plain'){
 await d.getByLabel(scopeLabel,{exact:true}).fill(scope);
 if(protectedArchives)await d.getByRole('combobox',{name:'통합 파일 암호화',exact:true}).selectOption(mode);
 else await expect(d.getByRole('combobox',{name:'통합 파일 암호화'})).toHaveCount(0);
 await d.getByRole('button',{name:'새 통합 보관함'}).click();
}
async function openExisting(d,value,key){
 await d.getByLabel('기존 통합 파일 (.beam)',{exact:true}).setInputFiles(file(value,'combined.beam'));
 if(key)await d.getByLabel('통합 파일 열람 키',{exact:true}).setInputFiles(key);
 await d.getByRole('button',{name:'통합 파일 열기',exact:true}).click();
}
async function download(page,action){
 const [value]=await Promise.all([page.waitForEvent('download'),action()]);
 return readFile(await value.path());
}
const findBox=d=>d.getByLabel('주문, 박스, 매장, 송장, 로케이션 검색');
const clearCounts=d=>d.locator('.beam-portable-protection');
async function addPlain(d,entries=examples){
 await selectFiles(d,entries.map(item=>file(fixtureBytes(item),item.workflow+'.beam')));
 await d.getByLabel('암호화가 꺼진 제출 파일을 이 작업공간에 배정해요').check();
 await d.getByRole('button',{name:'제출 파일 추가'}).click();
}
test('built manager imports five workflows, reopens clean offline, and hands bytes back to ordinary S2',async({browser,baseURL})=>{
 const url=archivePage(baseURL);
 const author=await browser.newContext({locale:'ko-KR'}),reader=await browser.newContext({locale:'ko-KR'});
 try{
  const p=await author.newPage();await p.goto(url);const d=await openView(p);await create(d);await addPlain(d);
  await expect(clearCounts(d)).toContainText('파일 5 · 집계 5');
  const saved=await download(p,()=>d.getByRole('button',{name:'새 통합 파일 저장'}).click());
  const page=await reader.newPage();
  await page.goto(url);await prepared(page);
  await reader.setOffline(true);await page.reload();
  const reopened=await openView(page);await openExisting(reopened,saved);
  await expect(clearCounts(reopened)).toContainText('파일 5 · 집계 0 · 확인 전 5');
  await reopened.getByRole('button',{name:'원본 무결성 확인'}).click();
  await expect(clearCounts(reopened)).toContainText('파일 5 · 집계 5');
  await expect(reopened.getByText('확인된 수량:',{exact:false})).toContainText('출고 12 EA');
  const queries=['CARTON-0001','ZONE-0001','000123','가상 블라인드점','ASN-IN-0001'];
  for(const [i,query] of queries.entries()){
   await findBox(reopened).fill(query);
   await reopened.locator('ul.beam-portable-list').filter({hasText:query}).getByRole('button',{name:new RegExp(query)}).click();
   const detail=reopened.getByRole('region',{name:'기록 상세'});
   await detail.getByRole('button',{name:'읽기 전용으로 열기'}).click();
   await expect(detail.getByText('읽기 전용 · 현재 검수나 기준데이터는 바뀌지 않아요.')).toBeVisible();
   await expect(detail.getByRole('button',{name:'목록 상세로 돌아가기'})).toBeFocused();
   await detail.getByRole('button',{name:'목록 상세로 돌아가기'}).click();
   const extracted=await download(page,()=>detail.getByRole('button',{name:'제출 원본 저장'}).click());
   expect(extracted.equals(fixtureBytes(examples[i]))).toBe(true);
   if(i===0){
    await reopened.getByRole('button',{name:'닫기',exact:true}).click();
    await page.getByRole('button',{name:'.beam 검수 기록 열기'}).click();
    const s2=page.locator('dialog[aria-labelledby=beamPortableTitle]');
    await s2.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles(file(extracted,'original.beam'));
    await s2.getByRole('button',{name:'검증하고 보기'}).click();
    await expect(s2.getByText('12 / 12 EA')).toBeVisible();
    await s2.getByRole('button',{name:'닫기',exact:true}).click();
    await openView(page);await openExisting(reopened,saved);
   }
  }
  expect(await page.evaluate(async()=>navigator.onLine)).toBe(false);
  expect(await page.evaluate(async()=>indexedDB.databases())).toEqual([]);
 }finally{await author.close();await reader.close();}
});

test('dismiss during asynchronous admission leaves the next archive form interactive',async({browser,baseURL})=>{
 const context=await browser.newContext({locale:'ko-KR'});
 try{
  const page=await context.newPage();await page.goto(archivePage(baseURL));
  const d=await openView(page);await create(d);
  await page.evaluate(()=>{
   const read=Blob.prototype.arrayBuffer;
   Blob.prototype.arrayBuffer=function(){
    if(this.size!==16)return read.call(this);
    Blob.prototype.arrayBuffer=read;
    return new Promise(resolve=>{window.allowMasterHeader=()=>resolve(read.call(this));});
   };
  });
  await addPlain(d,[examples[0]]);
  await expect(d.locator('.beam-portable-body')).toHaveAttribute('inert','');
  await page.keyboard.press('Escape');
  await expect(d).toBeHidden();
  await openView(page);
  await expect(d.getByLabel(scopeLabel,{exact:true})).toBeEditable();
  await expect(d.locator('.beam-portable-body')).not.toHaveAttribute('inert','');
  await page.evaluate(()=>window.allowMasterHeader());
  await create(d);
  await expect(clearCounts(d)).toContainText('파일 0 · 집계 0');
 }finally{await context.close();}
});

async function attachVirtual(context,page,transport){
 const cdp=await context.newCDPSession(page);
 await cdp.send('WebAuthn.enable');
 await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
  protocol:'ctap2',ctap2Version:'ctap2_1',transport,hasPrf:true,
  hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,
 }});
}
async function makeKey(page,role){
 await page.getByRole('button',{name:'열람 · 복구 키 설정'}).click();
 const s2=page.locator('dialog[aria-labelledby=beamPortableTitle]');
 await s2.getByLabel(scopeLabel).fill(scope);
 await s2.getByRole('combobox',{name:'만들 키'}).selectOption(role);
 await s2.getByRole('button',{name:'이 기기에서 키 만들기'}).click();
 const publicKey=s2.getByLabel('공개 열람 정보');
 await expect(publicKey).toBeVisible();
 const recipient=await publicKey.inputValue();
 const fingerprint=await s2.getByLabel('다른 경로로 확인할 지문').inputValue();
 const bytes=await download(page,()=>s2.getByRole('button',{name:'보호된 키 파일 저장'}).click());
 return {scope,recipient,fingerprint,key:file(bytes,role+'.beam-key')};
}
if(protectedArchives)test('built master encrypts plain and protected originals, fails closed and permits a different virtual reader offline',async({browser,baseURL})=>{
 const url=archivePage(baseURL);
 const writer=await browser.newContext({locale:'ko-KR'}),clean=await browser.newContext({locale:'ko-KR'});
 try{
  const p=await writer.newPage(),q=await clean.newPage();
  await attachVirtual(writer,p,'internal');await attachVirtual(clean,q,'usb');
  await p.goto(url);await q.goto(url);
  const reader=await makeKey(p,'reader'),recovery=await makeKey(q,'recovery');
  const s2=p.locator('dialog[aria-labelledby=beamPortableTitle]');
  expect(reader.fingerprint).toBe(await archiveRecipientFingerprint(reader.recipient,{scope,generation:1,role:'reader'}));
  await s2.getByLabel('열람 키 공개 정보',{exact:true}).fill(reader.recipient);
  await s2.getByLabel('복구 키 공개 정보',{exact:true}).fill(recovery.recipient);
  await s2.getByLabel('독립적으로 확인한 열람 지문').fill(reader.fingerprint);
  await s2.getByLabel('독립적으로 확인한 복구 지문').fill(recovery.fingerprint);
  await s2.getByRole('button',{name:'두 키 확인하고 사용'}).click();
  await expect(s2.locator('.beam-portable-status')).toContainText('선택한 완료 기록');
  await s2.getByRole('button',{name:'닫기',exact:true}).click();
  await q.locator('dialog[aria-labelledby=beamPortableTitle]').getByRole('button',{name:'닫기',exact:true}).click();
  const record=(await records())[2];
  const codec=createInspectionFileCodec({validateProjection:validatePortableReturns,suite:createHybridAgeSuite({
   readAudience:()=>({reader:reader.recipient,recovery:recovery.recipient}),
  })});
  const encrypted=await codec.seal(record,{mode:'encrypted',scope,authorize:()=>true});
  const d=await openView(p);await create(d,'encrypted');
  await addPlain(d,[examples[0]]);
  await expect(clearCounts(d)).toContainText('파일 1 · 집계 1');
  await selectFiles(d,[file(encrypted.file,'receipt.beam')]);
  await d.getByRole('button',{name:'제출 파일 추가'}).click();
  await expect(clearCounts(d)).toContainText('잠김 1');
  await d.getByLabel('제출 원본 열람 키').setInputFiles(reader.key);
  await d.getByRole('button',{name:'키로 다시 읽기'}).click();
  await expect(clearCounts(d)).toContainText('파일 2 · 집계 2');
  await expect(clearCounts(d)).toContainText('잠김 0');
  const denied=[];
  p.on('download',f=>denied.push(f));
  await d.getByRole('button',{name:'새 통합 파일 저장'}).click();
  await expect(dstatus(d)).toContainText('키를 확인');
  expect(denied).toHaveLength(0);
  await d.getByLabel('통합 파일 열람·검증 키').setInputFiles(reader.key);
  const saved=await download(p,()=>d.getByRole('button',{name:'새 통합 파일 저장'}).click());
  expect(saved[11]).toBe(1);
  expect(saved.includes(fixtureBytes(examples[0]))).toBe(false);
  expect(saved.includes(record.receipt)).toBe(false);
  expect(saved.includes(Buffer.from(encrypted.file))).toBe(false);
  await prepared(q);await clean.setOffline(true);await q.reload();
  const locked=await openView(q);
  await openExisting(locked,saved);
  await expect(dstatus(locked)).toContainText('키를 확인');
  await openExisting(locked,saved,recovery.key);
  await expect(clearCounts(locked)).toContainText('파일 2 · 집계 0 · 확인 전 2');
  await locked.getByRole('button',{name:'원본 무결성 확인'}).click();
  await expect(clearCounts(locked)).toContainText('파일 2 · 집계 2');
  await findBox(locked).fill(record.receipt);
  await locked.getByRole('button',{name:new RegExp(record.receipt)}).click();
  const region=locked.getByRole('region',{name:'기록 상세'});
  await region.getByRole('button',{name:'읽기 전용으로 열기'}).click();
  await expect(dstatus(locked)).toContainText('키를 확인');
  await locked.getByLabel('제출 원본 열람 키').setInputFiles(recovery.key);
  const recovered=await download(q,()=>region.getByRole('button',{name:'제출 원본 저장'}).click());
  expect(recovered.equals(Buffer.from(encrypted.file))).toBe(true);
 }finally{await writer.close();await clean.close();}
});

if(!protectedArchives)test('an old protected master stays locked without key controls or a replacement download',async({page,baseURL})=>{
 const {wrapMasterFrame}=await import('../../src/master-archive/master-frame.js');
 const previous=wrapMasterFrame(new Blob([fixtureBytes(examples[0])]),'encrypted');
 await page.goto(archivePage(baseURL));
 const dialog=await openView(page);
 await expect(dialog.locator('[accept=".beam-key"]')).toHaveCount(0);
 await dialog.getByLabel('기존 통합 파일 (.beam)',{exact:true}).setInputFiles(file(await previous.bytes(),'prior.beam'));
 await dialog.getByRole('button',{name:'통합 파일 열기'}).click();
 await expect(dstatus(dialog)).toHaveText('잠김');
 await expect(dialog.getByRole('button',{name:'새 통합 파일 저장'})).toHaveCount(0);
});

if(!protectedArchives)test('a legacy mixed master cannot be resaved or used to extract a locked child',async({page,baseURL})=>{
 // Frozen previous-reader output containing the public plain and encrypted Inventory examples.
 const bytes=Buffer.from(await readFile(new URL('../fixtures/master-archive-mixed.v1.b64',import.meta.url),'utf8'),'base64');
 await page.goto(archivePage(baseURL));
 const dialog=await openView(page);
 await openExisting(dialog,bytes);
 await expect(dialog).toContainText('잠긴 원본이 있어');
 await expect(dialog.getByRole('button',{name:'새 통합 파일 저장'})).toBeDisabled();
 await expect(dialog.getByRole('button',{name:'잠긴 원본 저장'})).toHaveCount(0);
 await dialog.getByRole('button',{name:'원본 무결성 확인'}).click();
 await expect(clearCounts(dialog)).toContainText('집계 1');
 await expect(clearCounts(dialog)).toContainText('잠김 1');
 await expect(dialog.getByRole('button',{name:'새 통합 파일 저장'})).toBeDisabled();
});
