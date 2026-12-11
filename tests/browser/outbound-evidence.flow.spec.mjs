import { expect } from '@playwright/test';
import { cartonEvidenceWorkbook } from '../fixtures/carton-evidence-workbook.mjs';
import { clickReceiptAction, chooseOutboundCarton, enterScan, loadCartons, test } from './beam-fixture.mjs';

const group='EVIDENCE-ORDER', caseCode='CASE-0006';
const first='CARTON-1', second='CARTON-2';
const openHistory=async(page,label)=>{
 const screen=page.locator('#workFolderDialog');
 await page.locator('#beamWorkFolder').press('Enter');
 await screen.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
 await screen.getByRole('button',{name:new RegExp(group+' · '+label)}).click();
 return screen;
};
async function full(page){
 await page.locator('#cartonScanCase').click();
 await expect(page.locator('#cartonScanCase')).toHaveAttribute('aria-pressed','true');
}
async function finish(page, difference=false){
 await clickReceiptAction(page,'#cartonFinish');
 if(difference)await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await expect(page.locator('#cartonFeedback')).toHaveText(difference?'실물 확인 완료 · 차이 처리 필요':'검수를 완료했어요.');
}
async function getDraft(page){
 return page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  const storage=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
  return storage.transact('readonly',(records,done)=>{
   const request=records.getAll();
   request.onsuccess=()=>done(request.result.find(entry=>entry.actionManifest)??null);
  });
 });
}

test('two recorded FULL sixes and original comparison survive a replacement with pack eight',async({beam:page},info)=>{
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook());
 await chooseOutboundCarton(page,group,first);
 await full(page);
 const field=page.locator('#cartonScan');
 await enterScan(field,caseCode);
 await enterScan(field,caseCode);
 await finish(page);
 await page.reload();
 let archive=await openHistory(page,first);
 await expect(archive.getByText('예정 12 · 실물 12',{exact:true})).toBeVisible();
 await expect(archive.getByText('Original jacket',{exact:true})).toBeVisible();
 await expect(archive.getByText(/검증 기준 6 EA/)).toBeVisible();
 await archive.getByRole('button',{name:'작업 이력'}).press('Enter');
 await expect(archive.getByText(/FULL · 6 EA/)).toHaveCount(2);
 await expect(archive.locator('article strong')).toHaveText([/#1 · 스캔/,/#2 · 스캔/]);
 await expect(page.locator('#cartonScan')).toBeHidden();
 await page.keyboard.press('Escape');
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:8,quantity:16,name:'Current jacket'}));
 await chooseOutboundCarton(page,group,second);
 await full(page);
 await enterScan(field,caseCode);
 await expect(page.locator('#cartonRows')).toContainText('Current jacket');
 await expect(page.locator('#cartonCount')).toContainText('8 / 전체 예정 16 EA');
 await page.locator('#cartonBack').click();
 await page.locator('#beamHomeBack').click();
 archive=await openHistory(page,first);
 await expect(archive.getByText('예정 12 · 실물 12',{exact:true})).toBeVisible();
 await archive.getByRole('button',{name:'작업 이력'}).click();
 await expect(archive.getByText(/FULL · 6 EA/)).toHaveCount(2);
 await page.screenshot({path:info.outputPath('outbound-action-history-desktop.png'),animations:'disabled'});
 await page.keyboard.press('Escape');
 await page.locator('#theme').click();
 await page.setViewportSize({width:390,height:844});
 archive=await openHistory(page,first);
 await archive.getByRole('button',{name:'작업 이력'}).click();
 await expect(archive.getByText(/FULL · 6 EA/)).toHaveCount(2);
 await expect(archive.locator('.work-folder-body')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.screenshot({path:info.outputPath('outbound-action-history-phone-dark.png'),animations:'disabled'});
 await page.keyboard.press('Escape');
 await page.locator('#beamHomeOutbound').click();
 await chooseOutboundCarton(page,group,second);
 await expect(page.locator('#cartonCount')).toContainText('8 / 전체 예정 16 EA');
});

test('correction, undo and failed Finish retain one attempt and exact durable chronology',async({beam:page})=>{
 const workbook=cartonEvidenceWorkbook();
 await loadCartons(page,'Outbound',workbook);
 await chooseOutboundCarton(page,group,first);
 await full(page);
 await enterScan(page.locator('#cartonScan'),caseCode);
 await expect.poll(async()=>(await getDraft(page))?.actionManifest.count).toBe(1);
 const before=await getDraft(page);
 await page.locator('#cartonHistory').getByRole('button',{name:/박스당 수량 수정/}).click();
 const units=page.locator('#cartonHistory').getByRole('textbox',{name:'박스당 수량'});
 await units.fill('4');await units.press('Enter');
 await enterScan(page.locator('#cartonScan'),caseCode);
 await page.locator('#cartonUndo').click();
 await expect.poll(async()=>(await getDraft(page))?.actionManifest.count).toBe(4);
 expect((await getDraft(page)).jobId).toBe(before.jobId);
 await page.reload();await loadCartons(page,'Outbound',workbook);await chooseOutboundCarton(page,group,first);
 await expect(page.locator('#cartonCount')).toContainText('4 / 전체 예정 12 EA');
 await page.evaluate(()=>{
  const original=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...rest){
   const request=original.call(this,value,...rest);
   if(value.kind==='inspection-action-page'&&this.transaction.db.name==='beam-inspection-completions'){
    IDBObjectStore.prototype.put=original;
    const transaction=this.transaction;
    Object.defineProperty(transaction,'error',{value:new DOMException('Synthetic local device quota','QuotaExceededError')});
    queueMicrotask(()=>transaction.abort());
   }
   return request;
  };
 });
 await clickReceiptAction(page,'#cartonFinish');
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await expect(page.locator('#cartonFeedback')).toContainText('기기 저장 공간이 부족해 완료하지 못했어요');
 expect((await getDraft(page)).jobId).toBe(before.jobId);
 await finish(page,true);
 await page.reload();
 const archive=await openHistory(page,first);
 await expect(archive.getByText('예정 12 · 실물 4',{exact:true})).toBeVisible();
 await archive.getByRole('button',{name:'작업 이력'}).click();
 await expect(archive.locator('article strong')).toHaveText([/#1 · 스캔/,/#2 · 수량 수정/,/#3 · 스캔/,/#4 · 되돌림/]);
 await expect(archive.getByText(/스캔 #1 · 6 → 4 EA/)).toBeVisible();
 await expect(archive.getByText(/스캔 #3 · 6 → 0 EA/)).toBeVisible();
});

test('a missing draft action keeps valid effective scans and repairs only that revision',async({beam:page})=>{
 const workbook=cartonEvidenceWorkbook();
 await loadCartons(page,'Outbound',workbook);
 await chooseOutboundCarton(page,group,first);
 await full(page);
 for(let n=0;n<2;n++)await enterScan(page.locator('#cartonScan'),caseCode);
 await expect.poll(async()=>(await getDraft(page))?.actionManifest.count).toBe(2);
 const before=await getDraft(page);
 await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  const store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
  await store.transact('readwrite',(records,finish)=>{
   const request=records.getAll();
   request.onsuccess=()=>{
    const last=request.result.find(row=>row.key.startsWith('["outbound-actions",')&&row.action?.sequence===2);
    if(!last){records.transaction.abort();return;}
    records.delete(last.key);finish();
   };
  });
 });
 await page.reload();await loadCartons(page,'Outbound',workbook);await chooseOutboundCarton(page,group,first);
 await expect(page.locator('#cartonCount')).toContainText('12 / 전체 예정 12 EA');
 await page.locator('#cartonUndo').click();
 await full(page);
 await enterScan(page.locator('#cartonScan'),caseCode);
 await expect.poll(async()=>(await getDraft(page))?.actionManifest.partial).toBe(true);
 const recovered=await getDraft(page);
 expect(recovered.jobId).toBe(before.jobId);
 expect(recovered.revision).not.toBe(before.revision);
 expect(recovered.events).toHaveLength(2);
 await finish(page);
 await page.reload();
 const archive=await openHistory(page,first);
 await expect(archive.getByText('예정 12 · 실물 12',{exact:true})).toBeVisible();
 await archive.getByRole('button',{name:'작업 이력'}).click();
 await expect(archive.getByText(/일부 작업 이력만 저장됐어요/)).toBeVisible();
 await expect(archive.locator('article strong')).toHaveText([/#1 · 스캔/,/#2 · 되돌림/,/#3 · 스캔/]);
});
