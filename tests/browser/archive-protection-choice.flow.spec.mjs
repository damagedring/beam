import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {leaveFinishedLauncher} from './beam-fixture.mjs';
import {expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {bech32} from '@scure/base';
import {identityToRecipient} from 'age-encryption';
import {archiveRecipientFingerprint} from '../../src/inspection-archive/audience.js';
import {createHybridAgeSuite} from '../../src/inspection-archive/age-suite.js';
import {createInspectionFileCodec} from '../../src/inspection-archive/protected-file.js';
import {validatePortableOutbound} from '../../src/inspection-archive/outbound.js';
import {cartonEvidenceWorkbook} from '../fixtures/carton-evidence-workbook.mjs';
import {chooseOutboundCarton,clickReceiptAction,enterScan,goBeamHome,loadCartons,test} from './beam-fixture.mjs';

const scope='2d9c8e79-8952-4dbf-945d-c80ef6e882b3';
const key='beam-inspection-archive-protection-v1';
const example=role=>bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',
 createHash('sha256').update('Beam public wire conformance v1 / '+role).digest()).toUpperCase();

if(protectedArchives)test('displayed Encryption On never silently saves Off, and conversion preserves the original',async({beam:page},info)=>{
 const [reader,recovery]=await Promise.all([identityToRecipient(example('reader')),identityToRecipient(example('recovery'))]);
 const [first,second]=await Promise.all([
  archiveRecipientFingerprint(reader,{scope,role:'reader',generation:1}),
  archiveRecipientFingerprint(recovery,{scope,role:'recovery',generation:1}),
 ]);
 const archive=page.locator('.beam-portable-dialog'),folders=page.locator('#workFolderDialog');
 const close=async()=>archive.getByRole('button',{name:'닫기',exact:true}).click();
 const mode=archive.getByLabel('암호화',{exact:true});
 await page.locator('#beamWorkFolder').press('Enter');
 await folders.getByRole('button',{name:'검수 보관 파일 설정'}).click();
 await expect(mode).toHaveValue('plain');
 await mode.selectOption('encrypted');
 await archive.getByLabel('보관 작업공간 코드').fill(scope);
 await archive.getByLabel('열람 키 공개 정보',{exact:true}).fill(reader);
 await archive.getByLabel('복구 키 공개 정보',{exact:true}).fill(recovery);
 await archive.getByLabel('독립적으로 확인한 열람 지문').fill(first);
 await archive.getByLabel('독립적으로 확인한 복구 지문').fill(second);
 await archive.getByRole('button',{name:'두 키 확인하고 사용'}).click();
 await expect(archive.getByRole('status')).toContainText('선택한 완료 기록');
 await close();await page.locator('#workFolderClose').click();

 await loadCartons(page,'Outbound',cartonEvidenceWorkbook());
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await page.locator('#cartonScanCase').click();
 for(let i=0;i<2;i++)await enterScan(page.locator('#cartonScan'),'CASE-0006');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await leaveFinishedLauncher(page,{next:true});
 await page.locator('#outboundNextSearch').click();
 await goBeamHome(page);
 await page.locator('#beamWorkFolder').press('Enter');
 await folders.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
 await folders.getByRole('button',{name:/EVIDENCE-ORDER · CARTON-1/}).click();
 await folders.getByRole('button',{name:'이 검수만 내보내기'}).click();
 await expect(mode).toHaveValue('encrypted');
 const downloads=[];
 page.on('download',file=>downloads.push(file));
 const save=archive.getByRole('button',{name:'.beam 파일 저장',exact:true});
 await expect(save).toBeEnabled();
 await page.screenshot({path:info.outputPath('archive-on-desktop.png'),animations:'disabled'});
 // Synchronous storage visibility before an event refreshes the rendered mode.
 // This reproduces the same read-before-render timing without timing sleeps.
 await save.evaluate((button,key)=>{
  localStorage.setItem(key,JSON.stringify({mode:'plain',revision:'foreign-tab-choice'}));
  button.click();
 },key);
 await expect(archive.getByRole('status')).toContainText('암호화 설정이 바뀌었어요');
 expect(downloads).toHaveLength(0);
 await expect(mode).toHaveValue('plain');
 await expect(archive.getByText('암호화 꺼짐 · 이 파일을 가진 사람은 누구나 읽을 수 있어요.')).toBeVisible();
 await page.screenshot({path:info.outputPath('archive-off-desktop.png'),animations:'disabled'});
 const [plainDownload]=await Promise.all([page.waitForEvent('download'),save.click()]);
 const plain=await readFile(await plainDownload.path());
 expect(plain[11]).toBe(0);
 await mode.selectOption('encrypted');
 await close();await page.keyboard.press('Escape');
 const menu=page.locator('#fileMenuButton');
 await menu.click();await page.locator('#beamOpenPortableArchive').click();
 await archive.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles({
  name:plainDownload.suggestedFilename(),mimeType:'application/octet-stream',buffer:plain});
 await expect(archive.getByLabel('보호된 키 파일 (.beam-key)',{exact:true})).toBeHidden();
 await archive.getByRole('button',{name:'검증하고 보기'}).click();
 await expect(archive.getByText('암호화 꺼짐',{exact:true})).toBeVisible();
 await expect(archive.getByText('파일은 검증했지만 작성자나 출처는 확인할 수 없어요.')).toBeVisible();
 await archive.getByRole('button',{name:'암호화한 사본 만들기'}).click();
 await expect(archive.getByText(new RegExp(first.slice(0,12)))).toBeVisible();
 await archive.getByRole('button',{name:'취소',exact:true}).click();
 expect(downloads).toHaveLength(1);
 await archive.getByRole('button',{name:'암호화한 사본 만들기'}).click();
 const [copyDownload]=await Promise.all([page.waitForEvent('download'),
  archive.getByRole('button',{name:'사본 저장',exact:true}).click()]);
 const copy=await readFile(await copyDownload.path());
 expect(copy[11]).toBe(1);
 expect(copyDownload.suggestedFilename()).not.toBe(plainDownload.suggestedFilename());
 const clear=createInspectionFileCodec({validateProjection:validatePortableOutbound});
 const protectedCodec=createInspectionFileCodec({validateProjection:validatePortableOutbound,
  suite:createHybridAgeSuite({recipient:reader,withIdentity:use=>use(example('reader'))})});
 const original=await clear.open(new Blob([plain]),{mode:'plain',authorize:()=>true,representation:true});
 const converted=await protectedCodec.open(new Blob([copy]),{scope,authorize:()=>true,representation:true});
 expect(converted.contentHash).toBe(original.contentHash);
 expect(converted.record).toEqual(original.record);
 expect(converted.representation.source).toEqual(original.representation);
 expect(await readFile(await plainDownload.path())).toEqual(plain);
 await page.keyboard.press('Escape');
 await expect(menu).toBeFocused();
});

if(!protectedArchives)test('an upgraded encrypted preference holds the export until a separate new plain choice',async({beam:page})=>{
 const saved=JSON.stringify({mode:'encrypted',revision:'previous-installation'});
 await page.addInitScript(({key,saved})=>{
  localStorage.setItem(key,saved);
  const {getItem,setItem}=Storage.prototype;
  const probe=window.preferenceProbe={blocked:true,writes:0,reads:0};
  Storage.prototype.getItem=function(name){
   if(this===localStorage&&name===key){
    probe.reads++;
    if(probe.blocked||probe.failAt===probe.reads)throw new DOMException('Unavailable','SecurityError');
   }
   return getItem.call(this,name);
  };
  Storage.prototype.setItem=function(name,value){
   if(this===localStorage&&name===key)probe.writes++;
   return setItem.call(this,name,value);
  };
  probe.replace=value=>{
   if(value===null)localStorage.removeItem(key);
   else setItem.call(localStorage,key,value);
   window.dispatchEvent(new StorageEvent('storage',{key}));
  };
 },{key,saved});
 await page.reload();
 await expect(page.locator('#beamHome')).toBeVisible();
 const downloads=[];
 page.on('download',file=>downloads.push(file));
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook());
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await page.locator('#cartonScanCase').click();
 for(let i=0;i<2;i++)await enterScan(page.locator('#cartonScan'),'CASE-0006');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await leaveFinishedLauncher(page,{next:true});
 await page.locator('#outboundNextSearch').click();
 await goBeamHome(page);
 await page.locator('#beamWorkFolder').press('Enter');
 const folders=page.locator('#workFolderDialog'),archive=page.locator('.beam-portable-dialog');
 const reads=await page.evaluate(()=>window.preferenceProbe.reads);
 await folders.getByRole('button',{name:'검수 보관 파일 설정'}).click();
 await expect(archive).toContainText('저장된 암호화 설정을 확인할 수 없어요. 이 창을 닫고 다시 열어 주세요.');
 await expect(archive.locator('select')).toHaveCount(0);
 expect(await page.evaluate(()=>window.preferenceProbe.reads)).toBe(reads+1);
 await archive.getByRole('button',{name:'닫기',exact:true}).click();
 await folders.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
 await folders.getByRole('button',{name:/EVIDENCE-ORDER · CARTON-1/}).click();
 const open=folders.getByRole('button',{name:'이 검수만 내보내기'});
 await open.click();
 const save=archive.getByRole('button',{name:'.beam 파일 저장',exact:true});
 const allow=archive.getByRole('button',{name:'새 파일만 암호화 없이 저장 허용'});
 const blocked=async()=>{
  await expect(save).toBeDisabled();
  await expect(allow).toBeHidden();
  await expect(archive).toContainText('암호화 설정을 확인할 수 없어요');
 };
 const replace=value=>page.evaluate(value=>window.preferenceProbe.replace(value),value);
 await blocked();
 await archive.locator('button').filter({hasText:'새 파일만'}).evaluate(button=>button.click());
 await save.evaluate(button=>button.onclick());
 await blocked();
 await page.evaluate(()=>{window.preferenceProbe.blocked=false;});
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(saved);
 for(const invalid of ['{','null','{"mode":"plain"}','{"mode":"other","revision":"x"}']){
  await replace(invalid);
  await blocked();
 }
 await replace(null);
 await expect(save).toBeEnabled();
 await expect(allow).toBeHidden();
 await page.evaluate(()=>{window.preferenceProbe.blocked=true;});
 await save.click();
 await blocked();
 await page.evaluate(()=>{window.preferenceProbe.blocked=false;});
 await replace('{"mode":"encrypted"}');
 await expect(allow).toBeVisible();
 await page.evaluate(()=>{window.preferenceProbe.blocked=true;});
 await allow.click();
 await blocked();
 await page.evaluate(()=>{window.preferenceProbe.blocked=false;});
 await replace(saved);
 await allow.click();
 await save.evaluate((button,saved)=>{
  button.click();
  window.preferenceProbe.replace(JSON.stringify({mode:'encrypted',revision:'different'}));
  window.preferenceProbe.replace(saved);
 },saved);
 await expect(archive.getByRole('status')).toContainText('암호화 설정이 바뀌었어요');
 await expect(save).toBeDisabled();
 await allow.click();
 // The click reads successfully. Only the next check during packaging fails.
 await page.evaluate(()=>{const probe=window.preferenceProbe;probe.failAt=probe.reads+2;});
 await save.click();
 await blocked();
 await expect(archive.getByRole('status')).toContainText('설정을 확인하지 못해 저장을 중단했어요');
 await expect(archive.locator('.beam-portable-body')).toHaveJSProperty('inert',false);
 expect(downloads).toHaveLength(0);
 expect(await page.evaluate(()=>window.preferenceProbe.writes)).toBe(0);
 await page.keyboard.press('Escape');
 await open.click();
 await expect(save).toBeDisabled();
 await expect(archive).toContainText('누구나 읽을 수 있어요');
 await expect(archive.locator('select,input')).toHaveCount(0);
 await allow.press('Enter');
 await expect(save).toBeDisabled();
 await allow.click();
 const event=page.waitForEvent('download');
 await save.click();
 const file=await event;
 expect((await readFile(await file.path()))[11]).toBe(0);
 expect(downloads).toHaveLength(1);
 await page.keyboard.press('Escape');
 await open.click();
 await expect(save).toBeDisabled();
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(saved);
});
