import {leaveFinishedLauncher} from './beam-fixture.mjs';
import {expect} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir} from 'node:fs/promises';
import {buffer} from 'node:stream/consumers';
import {test,enterScan} from './beam-fixture.mjs';
import {referenceSettings,chooseReferenceFile} from './reference-fixture.mjs';
import {openHelp} from './examples-fixture.mjs';
import {workbook} from '../../src/export/physical-returns-xlsx.js';

const capturePath=process.env.BEAM45_CAPTURE, examplePath=process.env.BEAM45_WORKBOOK;
const realDemo=!!(capturePath&&examplePath), legacySku=realDemo?'RO001-BLK-IT46':'DM-044';
let frame=0;
async function clip(page,label){
 if(capturePath){
  await mkdir(capturePath,{recursive:true});
  await page.screenshot({path:capturePath+'/'+String(++frame).padStart(2,'0')+'-'+label+'.png',animations:'disabled'});
 }
}
async function finishMapping(page){
 const done=page.locator('#physicalSetupStoreStep');
 if(await done.isVisible())await done.click();
}
const reference=examplePath||fileURLToPath(new URL('../fixtures/legacy-return-stores-barcode.xlsx',import.meta.url));
async function launch(page){
 await page.locator(':is(#beamHomeCommand,#beamHomeBack,[data-launch-anchor]):visible').first().click();
 await clip(page,'launcher');
 await page.locator('#beamCommandNewTask').click();
 await clip(page,'new-work');
 await page.locator('#physicalReturnsChoose').click();
 await expect(page.locator('#physicalReturns')).toBeVisible();
}
async function profile(page,headers){
 if(realDemo){
  const help=await openHelp(page);
  await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  if(await page.locator('#beamActionConfirmation').isVisible())await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  const settings=await referenceSettings(page), details=settings.locator('#dataProfileDetails');
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await settings.locator('#physicalGradesProfileButton').click();
  const grades=page.getByRole('dialog',{name:'실물 등급'});
  await grades.getByRole('textbox',{name:'불용 등급'}).fill('0009');
  await grades.getByRole('textbox',{name:'가용 등급'}).fill('A');
  await clip(page,'grade-profile');
  await grades.getByRole('button',{name:'저장',exact:true}).click();
  await settings.locator('#dataClose').click();
  return;
 }
 const data=JSON.parse(await readFile(new URL('../../src/features/examples/cry-later-profile.json',import.meta.url),'utf8'));
 if(headers){
  const raw=data.profiles[data.active].file.raw;
  Object.assign(raw.headerNames,headers);
  raw.signature=[...new Set([...raw.signature,...Object.values(headers)])].sort();
 }
 data.profiles[data.active].physicalGrades=[{code:'0009',condition:'NON_SELLABLE'},{code:'A',condition:'SELLABLE'}];
 const settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,{name:'synthetic-field.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await page.getByRole('dialog',{name:'프로필 가져오기'}).getByRole('button',{name:'불러오기',exact:true}).click();
 await settings.locator('#dataClose').click();
}
test('launcher attaches one mapped multi-store workbook, retains evidence through reload and saves to existing Workspace',async({beam:page})=>{
 test.setTimeout(75000);
 await profile(page);
 await launch(page);
 await expect(page.locator('#physicalStore')).toBeFocused();
 await page.locator('#physicalSetupReference').setInputFiles(reference);
 await expect(page.locator('#physicalSetupStatus')).toContainText(realDemo?'매장 40':'매장 2');
 await clip(page,'stores');
 await page.locator('#physicalStore').fill('한남');
 await clip(page,'filter');
 await page.locator('#physicalStore').press('Enter');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('4 EA');
 await expect(page.locator('#physicalSetupPlanned')).not.toContainText('5 EA');
 await expect(page.locator('#physicalStore')).toHaveValue(/한남/);
 await expect(page.locator('#physicalWaybillEnter')).toBeChecked();
 await expect(page.locator('#physicalWaybill')).toBeVisible();
 await expect(page.locator('#physicalWaybill')).toHaveJSProperty('required',true);
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalActive')).toBeHidden();
 await clip(page,'expected');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalActive')).toBeVisible();
 await expect(page.locator('#physicalWaybillName')).toHaveText('ASN 없음');
 await expect(page.locator('#physicalScopeCapsule .sheet-progress-percent')).toHaveText('0%');
 await enterScan(page.locator('#physicalScan'),realDemo?'CLB00101':'00012345');
 await expect(page.locator('#physicalLastSku')).toHaveText(legacySku);
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 4 EA');
 await expect(page.locator('#physicalScopeCapsule .sheet-progress-percent')).toHaveText('25%');
 await clip(page,'first-scan');
 await page.reload();
 await launch(page);
 await page.locator('#physicalHistory summary').click();
 await clip(page,'reopen');
 await page.locator('#physicalSaved').getByRole('button',{name:/한남.*ASN 없음.*작업 중/}).click();
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 4 EA');
 await expect(page.locator('#physicalRecent')).toContainText(legacySku);
 await expect(page.locator('#physicalResumeStatus')).toContainText('이어서 검수 중');
 await expect(page.locator('#physicalScopeCapsule .sheet-progress-percent')).toHaveText('25%');
 await expect(page.locator('#physicalResumeDetails')).toContainText('기존 스캔 1건');
 await clip(page,'restored');
 await page.locator('#physicalSelectProfileGrade').click();
 await expect(page.locator('#physicalFinishGradeCode option')).toHaveText((realDemo?['프로필 등급 선택','A · 가용','0009 · 불용']:['프로필 등급 선택','0009 · 불용','A · 가용']));
 await page.locator('#physicalFinishGradeCode').selectOption('0009');
 await clip(page,'grade');
 await page.locator('#physicalFinishGradeApply').click();
 await expect(page.locator('#physicalLastGrade')).toHaveText('0009');
 await page.locator('#physicalFinish').click();
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'검수 완료',exact:true}).click();
 await leaveFinishedLauncher(page,{next:true,receipt:'한남',result:'1 EA'});
 await expect(page.getByRole('dialog',{name:'한남 검수 완료'})).toBeVisible();
 await expect(page.locator('#physicalCompletedCount')).toHaveText('1 / 4 EA');
 await expect(page.locator('#physicalCompletedDifference')).toHaveText('부족 3 EA');
 await expect(page.locator('#physicalNextWorkspace')).toBeVisible();
 await clip(page,'completed');
 await page.locator('#physicalNextWorkspace').click();
 const folder=page.locator('#workFolderDialog');
 await folder.getByRole('button',{name:'＋ 새 작업폴더'}).click();
 await folder.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('Cry Later · 12월');
 await clip(page,'file');
 await folder.getByRole('button',{name:'폴더 만들기'}).click();
 await expect(folder).toBeHidden();
 await page.locator('#physicalNextWorkspace').click();
 await expect(folder.getByRole('heading')).toHaveText('Cry Later · 12월');
 await expect(folder.getByRole('button',{name:/한남/})).toBeVisible();
 const downloadPromise=page.waitForEvent('download');
 await folder.getByRole('button',{name:'다운로드',exact:true}).click();
 expect((await downloadPromise).suggestedFilename()).toBe('Beam-Store-Return-Totals.xlsx');
 await folder.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('#physicalNextCount').click();
 await expect(page.locator('#physicalStore')).toBeVisible();
 await page.locator('#physicalStore').fill('성수');
 await page.locator('#physicalStore').press('Enter');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('5 EA');
 await expect(page.locator('#physicalWaybillEnter')).toBeChecked();
 await clip(page,'next-store');
 await page.locator('#physicalWaybill').fill('0081234567890');
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalTotal')).toHaveText('실물 0 EA / 예정 5 EA');
 await expect(page.locator('#physicalStoreName')).toHaveText('성수');
 await expect(page.locator('#physicalWaybillName')).toHaveText('0081234567890');
 await enterScan(page.locator('#physicalScan'),realDemo?'CLB00101':'DM-044');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 5 EA');
 await clip(page,'second-scan');
 await page.locator('#physicalSelectProfileGrade').click();
 await page.locator('#physicalFinishGradeCode').selectOption('A');
 await page.locator('#physicalFinishGradeApply').click();
 await page.locator('#physicalFinish').click();
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'검수 완료',exact:true}).click();
 await leaveFinishedLauncher(page,{next:true,receipt:'0081234567890',result:'1 EA'});
 await page.locator('#physicalNextWorkspace').click();
 await folder.getByRole('button',{name:'기록 담기'}).click();
 await expect(folder).toBeHidden();
 await page.locator('#physicalNextWorkspace').click();
 await expect(folder.getByRole('button',{name:/성수/})).toBeVisible();
 await expect(folder.getByRole('checkbox',{name:/전체 선택/})).toBeChecked();
 await expect(folder.locator('.work-folder-field-totals')).toHaveText('선택한 2개 매장 · 실물 / 예정 2 / 9 EA');
 await expect(folder.getByRole('radio',{name:'합산 XLSX'})).toBeChecked();
 await expect(folder.getByRole('button',{name:'다운로드',exact:true})).toHaveCount(1);
 await clip(page,'combined-folder');
 const combinedPromise=page.waitForEvent('download');
 await folder.getByRole('button',{name:'다운로드',exact:true}).click();
 const combined=await combinedPromise;
 expect(combined.suggestedFilename()).toBe('Beam-Store-Return-Totals.xlsx');
 const sheet=(await buffer(await combined.createReadStream())).toString('utf8');
 expect(sheet).toContain('한남');
 expect(sheet).toContain('성수');
 expect(sheet).toContain('0081234567890');
 expect(sheet).toContain(legacySku);
 expect(sheet).toContain('상품바코드');
 expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">'+(realDemo?'CLB00101':'00012345')+'</t>');
 await clip(page,'download');
 if(capturePath)await combined.saveAs(capturePath+'/40매장_중_검수한_두_매장.xlsx');
});

test('linked source starts and restores exactly one grade order when a store has two',async({beam:page})=>{
 const sample=process.env.BEAM_LINKED_40_WORKBOOK;
 const orderA=sample?'CL-LEG-01-01':'ORD-001',orderB=sample?'CL-LEG-01-02':'ORD-002',gradeB=sample?'0009':'B';
 await profile(page);
 await launch(page);
 await page.locator('#physicalSetupReference').setInputFiles(sample||fileURLToPath(new URL('../fixtures/legacy-return-stores-linked-valid.xlsx',import.meta.url)));
 await expect(page.locator('#physicalSetupStatus')).toContainText(sample?'매장 40':'매장 2');
 const store=page.locator('#physicalStore'),choice=page.locator('#physicalSetupOrder'),preview=page.locator('#physicalSetupPlanned');
 await store.fill('한남');await store.press('Enter');
 await expect(choice.locator('option')).toHaveText(['등급 오더 선택','A · '+orderA,gradeB+' · '+orderB]);
 await expect(page.locator('#physicalStart')).toBeDisabled();
 await choice.selectOption(orderA);await expect(preview).toContainText(sample?'4 EA':'6 EA');
 await choice.selectOption(orderB);await expect(preview).toContainText('3 EA');
 await expect(preview).not.toContainText('0008');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalWaybillName')).toHaveText(gradeB+' · '+orderB);
 await enterScan(page.locator('#physicalScan'),sample?'CLB00102':'DM-044');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 3 EA');
 await page.reload();
 await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:new RegExp('한남.*'+gradeB+'.*'+orderB)}).click();
 await expect(page.locator('#physicalWaybillName')).toHaveText(gradeB+' · '+orderB);
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 3 EA');
});

test('ASN-less import reuses the active Returns Excel headers and restores the product name',async({beam:page})=>{
 const headers={seller:'대상지점 명칭',sku:'물품 관리키',qty:'반품예정수량',name:'사내 표기',barcode:'현장 스캔키'};
 await profile(page,headers);
 await launch(page);
 const file=workbook([{name:'통합자료',header:[headers.name,headers.qty,headers.sku,headers.seller,headers.barcode],
  rows:[['가상 소프트 니트',3,'007X','한남','000391'],['가상 파우치',0,'008X','한남','000392'],['가상 벨트',7,'009X','성수','000393']],numeric:new Set([1])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'통합된 기준.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 2');
 await finishMapping(page);
 const store=page.locator('#physicalStore'),summary=page.locator('#physicalSetupPlanned');
 await store.fill('한남');await store.press('Enter');
 await expect(summary).toContainText('가상 소프트 니트');
 await expect(summary).toContainText('007X');
 await expect(summary).toContainText('0 EA');
 await expect(summary).not.toContainText('가상 벨트');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await enterScan(page.locator('#physicalScan'),'000391');
 await expect(page.locator('#physicalLastProduct')).toHaveText('가상 소프트 니트');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 3 EA');
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/한남/}).click();
 await expect(page.locator('#physicalLastProduct')).toHaveText('가상 소프트 니트');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 3 EA');
});

test('manual column mapping attaches unfamiliar headings without changing the active profile',async({beam:page})=>{
 await profile(page);
 await launch(page);
 const before=await page.evaluate(()=>Object.entries(localStorage).filter(([,v])=>v.includes('Cry Later · Demo')&&v.includes('Expected Units')));
 const file=workbook([{name:'통합자료',header:['표기값','수량값','코드값','목적지','Scan Key'],
  rows:[['수동 연결 제품',2,'000R','한남','009100'],['다른 매장 제품',5,'001R','성수','009101']],numeric:new Set([1])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'이름이 다른 대조자료.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('확실히 읽지 못했어요');
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 await expect(manual.locator('#physicalSetupMapSeller')).toBeVisible();
 await manual.locator('#physicalSetupMapSeller').selectOption('목적지');
 await manual.locator('#physicalSetupMapSku').selectOption('코드값');
 await manual.locator('#physicalSetupMapQty').selectOption('수량값');
 await manual.locator('#physicalSetupMapName').selectOption('코드값');
 await expect(manual.locator('#physicalSetupApplyMapping')).toBeDisabled();
 await manual.locator('#physicalSetupMapName').selectOption('표기값');
 await manual.locator('#physicalSetupMapBarcode').selectOption('Scan Key');
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 2');
 await finishMapping(page);
 const store=page.locator('#physicalStore');
 await store.fill('한남');await store.press('Enter');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('수동 연결 제품');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('2 EA');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await enterScan(page.locator('#physicalScan'),'009100');
 await expect(page.locator('#physicalLastProduct')).toHaveText('수동 연결 제품');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 2 EA');
 const after=await page.evaluate(()=>Object.entries(localStorage).filter(([,v])=>v.includes('Cry Later · Demo')&&v.includes('Expected Units')));
 expect(before.length).toBeGreaterThan(0);
 expect(after).toEqual(before);
});

test('manual mapping uses the selected exact heading and ignores rows containing only unrelated notes',async({beam:page})=>{
 await launch(page);
 const file=workbook([{name:'통합자료',header:['표지','참고용','','목적지'],
  rows:[['목적지','코드값','대조수량','메모'],['동쪽점→2층','SKU-223→B',2,'창고 → 매장'],
   ['','','','자료 검토 담당 메모'],...Array.from({length:3100},()=>['','','',''])],numeric:new Set()}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'selected-header.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 await manual.locator('#physicalSetupHeaderOptions').selectOption({label:'2행 · 목적지 / 코드값 / 대조수량 / 메모'});
 await manual.locator('#physicalSetupMapSeller').selectOption('목적지');
 await manual.locator('#physicalSetupMapSku').selectOption('코드값');
 await manual.locator('#physicalSetupMapQty').selectOption('대조수량');
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 1');
 await finishMapping(page);
 const store=page.locator('#physicalStore');
 await store.fill('동쪽점→2층');await store.press('Enter');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('SKU-223→B');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('2 EA');
});

test('manual mapping identifies duplicate store and SKU by row without exposing raw values',async({beam:page})=>{
 await launch(page);
 const file=workbook([{name:'통합자료',header:['목적지','코드값','대조수량','메모'],
  rows:[['비공개 가상 매장','DUP-SECRET',2,''],['비공개 가상 매장','DUP-SECRET',3,'']],numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'duplicate.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 await manual.locator('#physicalSetupMapSeller').selectOption('목적지');
 await manual.locator('#physicalSetupMapSku').selectOption('코드값');
 await manual.locator('#physicalSetupMapQty').selectOption('대조수량');
 await manual.locator('#physicalSetupApplyMapping').click();
 const status=page.locator('#physicalSetupStatus');
 await expect(status).toContainText('엑셀 3행: 앞선 행과 매장·SKU가 같아요');
 await expect(status).toContainText('통합자료 시트의 A3 / B3 ↔ A2 / B2 (2행)');
 await expect(status).not.toContainText(/비공개 가상 매장|DUP-SECRET/);
 await expect(page.locator('#physicalStart')).toBeDisabled();
});

test('a mapped Excel grade stays in the reference and never grades the physical scans',async({beam:page})=>{
 await profile(page);
 await launch(page);
 const file=workbook([{name:'통합자료',header:['목적지','코드값','대조수량','원본 구분'],
  rows:[['한남','EXCEL-GRADE-SKU',2,'0009'],['한남','EXCEL-GRADE-SKU',3,'가상 B']],numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'mapped-grade.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 for(const [role,heading] of Object.entries({Seller:'목적지',Sku:'코드값',Qty:'대조수량',Grade:'원본 구분'}))
  await manual.locator('#physicalSetupMap'+role).selectOption(heading);
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 1');
 await page.locator('#physicalSetupProfile summary').click();
 const download=page.waitForEvent('download');
 await manual.locator('#physicalSetupProfileExport').click();
 expect(JSON.parse(String(await buffer(await(await download).createReadStream()))).headers).toEqual(
  {seller:'목적지',sku:'코드값',qty:'대조수량',grade:'원본 구분'});
 const storeStep=page.locator('#physicalSetupStoreStep');
 if(await storeStep.isVisible())await storeStep.click();
 const store=page.locator('#physicalStore');
 await store.fill('한남');await store.press('Enter');
 await expect(page.locator('#physicalStart')).toBeDisabled();
 await page.locator('#physicalSetupOrder').selectOption('0009');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('0009 2 EA');
 await expect(page.locator('#physicalSetupPlanned')).not.toContainText('가상 B');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await enterScan(page.locator('#physicalScan'),'EXCEL-GRADE-SKU');
 await expect(page.locator('#physicalLastGrade')).toHaveText('');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 2 EA');
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/한남.*작업 중/}).click();
 await expect(page.locator('#physicalLastGrade')).toHaveText('');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 2 EA');
 await page.locator('#physicalResultsTrigger').press('Enter');
 await expect(page.locator('#physicalLegacyReference')).toBeHidden();
 await expect(page.locator('#physicalReferenceResults')).toBeVisible();
 await expect(page.locator('#physicalReferenceResults')).toContainText('0009 2 EA');
 await page.locator('#physicalResultsClose').click();
 await page.locator('#physicalSelectProfileGrade').click();
 await expect(page.locator('#physicalFinishGradeCode option')).toHaveText(['프로필 등급 선택','0009 · 불용','A · 가용']);
 await page.locator('#physicalFinishGradeCode').selectOption('A');
 await page.locator('#physicalFinishGradeApply').click();
 await expect(page.locator('#physicalLastGrade')).toHaveText('A');
});

test('mapping a grade does not silently combine the same store, SKU and grade',async({beam:page})=>{
 await launch(page);
 const file=workbook([{name:'통합자료',header:['목적지','코드값','대조수량','원본 등급'],
  rows:[['한남','REPEAT',2,'A'],['한남','REPEAT',3,'Ａ']],numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'ambiguous-grade.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 for(const [role,heading] of Object.entries({Seller:'목적지',Sku:'코드값',Qty:'대조수량',Grade:'원본 등급'}))
  await manual.locator('#physicalSetupMap'+role).selectOption(heading);
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('3행: 같은 매장·등급에 동일한 SKU가 두 번 있어요.');
 await expect(page.locator('#physicalStart')).toBeDisabled();
});

test('a single 2,200-row flat store workbook maps and restores the complete reference',async({beam:page})=>{
 await profile(page);
 await launch(page);
 const file=workbook([{name:'통합자료',header:['목적지','코드값','수량값','참고'],
  rows:Array.from({length:2200},(_,i)=>['한남','LARGE-'+(i+1),1,i%2?'':'메모']),numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'2200-row.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const status=page.locator('#physicalSetupStatus'), manual=page.locator('#physicalSetupManual');
 await expect(status).toContainText('확실히 읽지 못했어요');
 await manual.locator(':scope > summary').click();
 await expect(manual.locator('#physicalSetupMapSeller')).toBeVisible();
 await manual.locator('#physicalSetupMapSeller').selectOption('목적지');
 await manual.locator('#physicalSetupMapSku').selectOption('코드값');
 await manual.locator('#physicalSetupMapQty').selectOption('수량값');
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(status).toContainText('매장 1');
 await finishMapping(page);
 const store=page.locator('#physicalStore');
 await store.fill('한남');await store.press('Enter');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('2,200 EA');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await enterScan(page.locator('#physicalScan'),'LARGE-2200');
 await expect(page.locator('#physicalLastSku')).toHaveText('LARGE-2200');
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/한남.*작업 중/}).click();
 await expect(page.locator('#physicalResumeStatus')).toContainText('이어서 검수 중');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 2,200 EA');
 await expect(page.locator('#physicalLastSku')).toHaveText('LARGE-2200');
});

test('oversized store workbook reports its actual row limit instead of a mapping warning',async({beam:page})=>{
 await launch(page);
 const file=workbook([{name:'통합자료',header:['매장','SKU','확인수량'],
  rows:Array.from({length:3001},(_,i)=>['한남','LARGE-'+(i+1),1]),numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'over-limit.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('3,000행까지');
});

test('one-off column profile transfers headings without records or changing either site profile',async({beam:page,browser})=>{
 const columns={seller:'목적지',sku:'물품 식별자',qty:'대조 숫자',name:'상품 표시명'};
 const first=workbook([{name:'통합자료',header:[columns.seller,columns.sku,columns.qty,columns.name],
  rows:[['한남','CUSTOM-X9',3,'비공개 가상 품목']],numeric:new Set([2])}]);
 await launch(page);
 await page.locator('#physicalSetupReference').setInputFiles({name:'내부제목.xlsx',mimeType:first.type,buffer:Buffer.from(await first.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('확실히 읽지 못했어요');
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 await manual.locator('#physicalSetupMapSeller').selectOption(columns.seller);
 await manual.locator('#physicalSetupMapSku').selectOption(columns.sku);
 await manual.locator('#physicalSetupMapQty').selectOption(columns.qty);
 await manual.locator('#physicalSetupMapName').selectOption(columns.name);
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 1');
 await page.locator('#physicalSetupProfile summary').click();
 const download=page.waitForEvent('download');
 await manual.locator('#physicalSetupProfileExport').click();
 const contents=String(await buffer(await (await download).createReadStream()));
 expect(JSON.parse(contents)).toEqual({kind:'beam-blind-return-columns',version:1,headers:columns});
 for(const data of ['한남','CUSTOM-X9','비공개 가상 품목','내부제목','데모 작성자'])expect(contents).not.toContain(data);
 const recipient=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 try{
  const other=await recipient.newPage();
  await other.goto(page.url());
  const before=await other.evaluate(()=>JSON.stringify(Object.entries(localStorage).filter(([key])=>/profile/i.test(key))));
  await launch(other);
  const second=workbook([{name:'다른 시트',header:[columns.name,columns.sku,columns.qty,columns.seller],
   rows:[['다른 가상 품목','SECOND-A',7,'성수']],numeric:new Set([2])}]);
  await other.locator('#physicalSetupReference').setInputFiles({name:'별도.xlsx',mimeType:second.type,buffer:Buffer.from(await second.arrayBuffer())});
  await expect(other.locator('#physicalSetupStatus')).toContainText('확실히 읽지 못했어요');
  await other.locator('#physicalSetupManual > summary').click();
  await expect(other.locator('#physicalSetupMapSeller')).toBeVisible();
  await other.locator('#physicalSetupProfile summary').click();
  const load=other.locator('#physicalSetupProfileFile');
  await load.setInputFiles({name:'profile.json',mimeType:'application/json',buffer:Buffer.from(contents.replace(columns.seller,'없는 열'))});
  await expect(other.locator('#physicalSetupProfileStatus')).toContainText('열 제목이 모두 있지 않아요');
  await load.setInputFiles({name:'profile.json',mimeType:'application/json',buffer:Buffer.from(contents)});
  await expect(other.locator('#physicalSetupStatus')).toContainText('매장 1');
  await finishMapping(other);
  await other.locator('#physicalStore').fill('성수');await other.locator('#physicalStore').press('Enter');
  await expect(other.locator('#physicalSetupPlanned')).toContainText('다른 가상 품목');
  await expect(other.locator('#physicalSetupPlanned')).toContainText('7 EA');
  expect(await other.evaluate(()=>JSON.stringify(Object.entries(localStorage).filter(([key])=>/profile/i.test(key))))).toEqual(before);
 }finally{await recipient.close();}
});

test('flat Excel grade mapping needs no order number and restores the chosen grade',async({beam:page})=>{
 await page.setViewportSize({width:1024,height:600});
 await launch(page);
 const file=workbook([{name:'가상 상세',header:['매장','SKU','수량 기록','오더번호','상품 상태','상품바코드'],
  rows:[
   ['한남','SHARED-SKU',2,'','A',1234567890123],
   ['한남','SHARED-SKU',4,'미정','B',1234567890123],
   ['한남','SHARED-SKU',7,'','C',1234567890123],
   ['한남','OTHER-SKU',3,'미정','B',1234567890124],
  ],numeric:new Set([2,5])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'flat-orders.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 for(const [role,heading] of Object.entries({Seller:'매장',Sku:'SKU',Qty:'수량 기록',Grade:'상품 상태',Barcode:'상품바코드'}))
  await manual.locator('#physicalSetupMap'+role).selectOption(heading);
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 1');
 await finishMapping(page);
 const store=page.locator('#physicalStore'),choice=page.locator('#physicalSetupOrder'),preview=page.locator('#physicalSetupPlanned');
 await store.fill('한남');await store.press('Enter');
 await expect(choice.locator('option')).toHaveText(['등급 선택','A','B','C']);
 await expect(page.locator('#physicalStart')).toBeDisabled();
 await choice.selectOption('A');await expect(preview).toContainText('2 EA');
 await choice.selectOption('C');await expect(preview).toContainText('7 EA');await expect(preview).not.toContainText('OTHER-SKU');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalWaybillName')).toHaveText('C');
 await enterScan(page.locator('#physicalScan'),'1234567890123');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 7 EA');
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/한남.*C.*작업 중/}).click();
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 7 EA');
});

test('blind recent input compares legacy quantities live and restores matched, excess and unknown states',async({beam:page},info)=>{
 await launch(page);
 const file=workbook([{name:'가상 기준',header:['매장','SKU','확인수량','상품바코드'],
  rows:[['엑셀 전용 매장','CL-LEG-ONE',2,'0012345600012'],['엑셀 전용 매장','CL-LEG-UNK',null,'0012345600029']],
  numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'live-legacy-compare.xlsx',mimeType:file.type,buffer:Buffer.from(await file.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 1');
 const store=page.locator('#physicalStore');
 await store.fill('엑셀 전용');await page.locator('#physicalStoreOptions button').click();
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 const input=page.locator('#physicalScan'),recent=page.locator('#physicalRecent'),last=page.locator('#physicalLastQuantity');
 const compare=(kind)=>recent.locator('[data-reference-state="'+kind+'"]');
 await enterScan(input,'0012345600012');
 await expect(last).toHaveText('1 / 2 EA');
 await expect(compare('progress')).toHaveText('1 / 2');
 await expect(compare('progress').locator('span')).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await enterScan(input,'0012345600012');
 await expect(last).toHaveText('2 / 2 EA');
 await expect(compare('complete')).toHaveText('2 / 2');
 await expect(compare('complete').locator('span')).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(page.locator('#physicalRecentStatusHeading')).toHaveText('상태');
 const first=page.locator('#physicalRecentViewport button[data-scan-ordinal="1"]');
 await first.click();
 await expect(last).toHaveText('1 EA');
 await expect(page.locator('#physicalLastCountScope')).toHaveText('이 스캔의 수량');
 await first.press('End');
 await expect(last).toHaveText('2 / 2 EA');
 await enterScan(input,'0012345600012');
 await expect(last).toHaveText('3 / 2 EA');
 const pins=page.locator('#physicalActive .inspection-pinned-exceptions');
 const pinnedRatio=pins.locator('[data-reference-state=excess] span');
 await expect(pinnedRatio).toHaveText('3 / 2');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>pinnedRatio.evaluate(span=>{
   const b=span.getBoundingClientRect(),row=span.closest('tr').getBoundingClientRect(),shelf=span.closest('.inspection-pinned-ledger').getBoundingClientRect();
   return b.right<=Math.min(row.right,shelf.right)+1&&b.left>=Math.max(row.left,shelf.left)-1;
  })).toBe(true);
 }
 await page.setViewportSize({width:1440,height:900});
 await expect(page.locator('#physicalPrimaryActions')).toHaveAttribute('data-quantity-excess','');
 await enterScan(input,'0012345600029');
 await expect(page.locator('#physicalLastCountScope')).toHaveText('기준 수량 미확인');
 await expect(compare('review')).toHaveText('수량 미정');
 await enterScan(input,'VIRTUAL-NOT-IN-ANY-CATALOG');
 await expect(pins.locator('[data-reference-state=unknown]')).toHaveText('?');
 await expect(page.locator('#physicalTotal')).toContainText('초과 1 EA');
 await expect(page.locator('#physicalTotal')).toContainText('미확인 1 EA');
 await page.screenshot({path:info.outputPath('legacy-comparison-live.png')});
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/엑셀 전용 매장.*작업 중/}).click();
 await expect(pins.locator('[data-reference-state=excess]')).toHaveText('3 / 2');
 await expect(pins.locator('[data-reference-state=unknown]')).toHaveText('?');
 await expect(compare('complete')).toHaveText('2 / 2');
 await page.locator('#physicalResultsTrigger').press('Enter');
 await expect(page.locator('#physicalLegacyReference')).toBeHidden();
 await expect(page.locator('#physicalReferenceResults')).toBeVisible();
 await expect(page.locator('#physicalReferenceResults tr[data-reference-state=excess]')).toContainText('+1');
 await expect(page.locator('#physicalReferenceResults tr[data-reference-state=excess]')).toContainText('0012345600012');
 await expect(page.locator('#physicalReferenceResults tr[data-reference-state=review]')).toContainText('수량 미정');
});

test('field-style store report uses connected Cry Later catalog, then resumes the selected no-ASN return',async({beam:page})=>{
 test.setTimeout(60000);
 const help=await openHelp(page);
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 if(await page.locator('#beamActionConfirmation').isVisible())await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await launch(page);
 await page.locator('#physicalSetupReference').setInputFiles(fileURLToPath(new URL('../fixtures/legacy-return-stores-linked-field-report.xlsx',import.meta.url)));
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 40');
 const store=page.locator('#physicalStore');
 await store.fill('한남');await store.press('Enter');
 const reasons=page.locator('#physicalSetupOrder');
 await expect(reasons.locator('option')).toHaveText(['등급 오더 선택','Season Out · CL-LEG-R01-01','DP Cycle · CL-LEG-R01-02','Damaged']);
 await reasons.selectOption('CL-LEG-R01-01');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('18 EA');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('Longline Button Coat');
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalActive')).toHaveAttribute('data-reference-returns','');
 await expect(page.locator('#physicalCountSheet')).toHaveAttribute('data-console-layout','reference-returns');
 await enterScan(page.locator('#physicalScan'),'CLB00101');
 await expect(page.locator('#physicalLastSku')).toHaveText('RO001-BLK-IT46');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 18 EA');
 const widget=page.locator('#physicalPrimaryActions'),dock=page.locator('.physical-dock-zone');
 for(const [width,height] of [[1180,720],[1440,900],[1024,600],[390,844]]){
  await page.setViewportSize({width,height});
  await expect(widget).toHaveCSS('position','fixed');
  await expect.poll(async()=>{
   const [a,b]=await Promise.all([widget.boundingBox(),dock.boundingBox()]);
   if(!a||!b)return false;
   const onScreen=a.x>=0&&a.x+a.width<=width&&a.y>=height/2&&a.y+a.height<=height;
   if(width>=1061)return onScreen&&a.x>=b.x+b.width-1&&height-a.y-a.height<32;
   return onScreen&&a.y+a.height<=b.y;
  }).toBe(true);
  await expect(page.locator('#physicalScan')).toBeInViewport();
  if(width>=960){
   await expect.poll(async()=>{
    const [list,header,readout,widget,row]=await Promise.all([
     page.locator('#physicalRecentViewport').boundingBox(),page.locator('#physicalRecentScope').boundingBox(),
     page.locator('#physicalLast').boundingBox(),page.locator('#physicalPrimaryActions').boundingBox(),
     page.locator('#physicalRecent [data-sequence-row] .sheet-name').first().boundingBox()
    ]);
    if(!list||!header||!readout||!widget||!row||row.width<100)return false;
    return header.x>=readout.x+readout.width-1&&Math.abs(list.y-readout.y)<=20&&list.y+list.height<=widget.y-8;
   }).toBe(true);
  }else{
   const [card,ledger,count,finish]=await Promise.all([
    page.locator('#physicalLast').boundingBox(),page.locator('#physicalRecentScope').boundingBox(),
    page.locator('#physicalTotal').boundingBox(),page.locator('#physicalFinish').boundingBox()
   ]);
   expect(card.width).toBeGreaterThan(width-24);
   const [sku,product]=await Promise.all([page.locator('#physicalLastSku').boundingBox(),page.locator('#physicalLastProduct').boundingBox()]);
   expect(sku.y+sku.height).toBeLessThanOrEqual(product.y);
   expect(card.y+card.height).toBeLessThanOrEqual(ledger.y);
   expect(count.x+count.width).toBeLessThanOrEqual(finish.x);
  }
 }
 await page.setViewportSize({width:1180,height:720});
 const receipt=page.locator('#physicalResultsPopover'), trigger=page.locator('#physicalResultsTrigger');
 await trigger.click();
 await expect(receipt.getByText('Results',{exact:true})).toBeVisible();
 await expect(page.locator('#physicalLegacyForm')).toBeHidden();
 const counts=page.locator('#physicalReferenceResults');
 await expect(counts.getByRole('row',{name:/Longline Button Coat.*CLB00101.*RO001-BLK-IT46/})).toContainText('부족');
 await page.locator('#physicalReferenceFilter').selectOption('ok');
 await expect(counts).toContainText('일치한 품목이 없어요.');
 await page.locator('#physicalReferenceFilter').selectOption('mismatch');
 await expect(counts).toContainText('CLB00101');
 await expect(counts).toContainText('기준 엑셀: legacy-return-stores-linked-field-report.xlsx');
 if(process.env.BEAM_RESULTS_CAPTURE)await page.screenshot({path:process.env.BEAM_RESULTS_CAPTURE});
 await page.keyboard.press('Escape');
 await expect(receipt).toBeHidden();
 await expect(trigger).toBeFocused();
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/한남.*Season Out.*CL-LEG-R01-01/}).click();
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 18 EA');
});

test('connecting Cry Later after scanning refreshes pinned product names without reclassifying saved scans',async({beam:page})=>{
 test.setTimeout(60000);
 await profile(page);
 await launch(page);
 await page.locator('#physicalSetupReference').setInputFiles(fileURLToPath(new URL('../fixtures/legacy-return-stores-linked-field-report.xlsx',import.meta.url)));
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 40');
 const store=page.locator('#physicalStore');
 await store.fill('삼성');await store.press('Enter');
 await page.locator('#physicalSetupOrder').selectOption('Damaged');
 await page.locator('#physicalWaybill').fill('1234123411234');
 await page.locator('#physicalStart').click();
 await enterScan(page.locator('#physicalScan'),'CLB00301');
 const pin=page.locator('#physicalActive .inspection-pinned-exceptions [data-sequence-row]');
 await expect(pin).toContainText('CLB00301');
 await expect(pin).not.toContainText('Crisp Poplin Shirt');
 await expect(page.locator('#physicalReferencePercent')).toHaveText('0%');
 const settings=await referenceSettings(page);
 await chooseReferenceFile(page,settings,fileURLToPath(new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url)));
 await expect(page.locator('#beamRawAnnounce')).toContainText('기준 데이터 연결 완료');
 if(await settings.isVisible())await settings.locator('#dataClose').click();
 await expect(pin).toHaveCount(1);
 await expect(pin).toContainText('Crisp Poplin Shirt / Off White / 2');
 await expect(pin.getByLabel('미확인 바코드')).toBeVisible();
 await expect(page.locator('#physicalReferencePercent')).toHaveText('0%');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1 EA / 예정 11 EA · 미확인 1 EA');
 await page.reload();await launch(page);
 await page.locator('#physicalHistory summary').click();
 await page.locator('#physicalSaved').getByRole('button',{name:/삼성.*Damaged/}).click();
 // This preview doesn't keep the RAW in browser storage across a page load.
 await expect(pin).toContainText('CLB00301');
 const restoredSettings=await referenceSettings(page);
 await chooseReferenceFile(page,restoredSettings,fileURLToPath(new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url)));
 await expect(page.locator('#beamRawAnnounce')).toContainText('기준 데이터 연결 완료');
 if(await restoredSettings.isVisible())await restoredSettings.locator('#dataClose').click();
 await expect(pin).toContainText('Crisp Poplin Shirt / Off White / 2');
 await expect(page.locator('#physicalReferencePercent')).toHaveText('0%');
});
