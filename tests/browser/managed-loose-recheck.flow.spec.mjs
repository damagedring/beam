import { expect } from '@playwright/test';
import {chooseOutboundCarton,clickReceiptAction,enterScan,goBeamHome,loadCartons,test} from './beam-fixture.mjs';
import {combinedWorkbook,referenceSettings} from './reference-fixture.mjs';
import {cartonEvidenceWorkbook} from '../fixtures/carton-evidence-workbook.mjs';

async function prepare(page){
 const settings=await referenceSettings(page);
 if(!await settings.locator('#workPreferencesButton').isVisible())await settings.getByText('연결 프로필 관리',{exact:true}).click();
 await settings.locator('#workPreferencesButton').click();
 const prefs=page.getByRole('dialog',{name:'기본 작업 및 복구 화면'});
 await prefs.getByRole('checkbox',{name:'출고·재고 낱개 박스 관리'}).check();
 await prefs.getByRole('button',{name:'저장',exact:true}).click();
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 const normal=page.locator('#cartonScan');
 await expect(normal).toBeEnabled();
 return normal;
}

const lockStrokeFits=art=>art.evaluate(svg=>{
 const frame=svg.viewBox.baseVal;
 return [...svg.querySelectorAll('path')].every(path=>{
  const ink=path.getBBox(),radius=parseFloat(getComputedStyle(path).strokeWidth)/2;
  return ink.y-radius>=frame.y&&ink.y+ink.height+radius<=frame.y+frame.height;
 });
});

test('managed loose outbound holds normal scanning and commits the actual recheck',async({beam:page})=>{
 const normal=await prepare(page);
 await enterScan(normal,'0001234567890');
 await enterScan(normal,'NEXT BOX');
 await enterScan(normal,'0001234567890');
 await enterScan(normal,'9999999999999');
 const island=page.locator('.managed-loose-island');
 await expect(island).toBeVisible();
 await expect(island).toHaveCSS('background-color','rgb(24, 24, 24)');
 expect(await island.evaluate(e=>getComputedStyle(e,'::backdrop').backgroundColor)).toBe('rgba(147, 24, 30, 0.3)');
 const art=island.locator('.managed-loose-glyph svg');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  const [currentRaw,otherRaw]=await Promise.all([
   island.getByRole('button',{name:'현재 RAW 확인'}).boundingBox(),island.locator('.managed-loose-file').boundingBox()
  ]);
  expect.soft(otherRaw.y+otherRaw.height/2).toBeCloseTo(currentRaw.y+currentRaw.height/2,0);
  expect.soft(await lockStrokeFits(art),'lock shackle and base stroke fit inside the SVG').toBe(true);
  await page.screenshot({path:test.info().outputPath(`managed-lock-${width}.png`)});
 }
 await page.setViewportSize({width:1440,height:900});
 await expect(normal).toBeDisabled();
 await expect(page.locator('#cartonUndo')).toBeDisabled();
 await expect(page.locator('#cartonFinish')).toBeDisabled();
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await page.reload();
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await expect(island).toBeVisible();
 await expect(normal).toBeDisabled();
 await island.locator('input[type=file]').setInputFiles(combinedWorkbook({pickingName:'Alternative picking sheet',picking:[['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units'],['EVIDENCE-ORDER','CARTON-1','0001234567890','SKU-가','Original jacket','9']]}));
 await expect(page.locator('#cartonImportDialog')).toBeVisible();
 await page.locator('#cartonImportCancel').click();
 await expect(island.locator('[role=status]')).toContainText('잠금은 유지');
 await expect(normal).toBeDisabled();
 await island.locator('input[type=file]').setInputFiles(cartonEvidenceWorkbook({pack:6,quantity:9,count:1}));
 await expect(island.locator('[role=status]')).toContainText('비교 전용');
 await expect(normal).toBeDisabled();
 await island.getByRole('button',{name:'현재 RAW 확인'}).click();
 const input=island.getByRole('textbox');
 await expect(input).toBeVisible();
 const progress=island.locator('.managed-loose-count');
 await expect(progress).toHaveText('0 / 2');
 await enterScan(input,'8888888888888');
 await expect(input).toHaveAttribute('data-scan-format-warning','');
 await expect(input).toHaveCSS('background-color','rgb(185, 18, 32)');
 await page.screenshot({path:test.info().outputPath('managed-recheck-invalid.png')});
 await expect(progress).toHaveText('0 / 2');
 await enterScan(input,'0001234567890');
 await expect(progress).toHaveText('1 / 2');
 await expect(island.locator('.managed-loose-product')).toContainText('Original jacket');
 await expect(input).not.toHaveAttribute('data-scan-format-warning','');
 await page.screenshot({path:test.info().outputPath('managed-recheck-light-product.png')});
 await enterScan(input,'0001234567890');
 await expect(progress).toHaveText('1 / 2');
 await enterScan(input,'9999999999999');
 await expect(progress).toHaveText('1 / 2');
 await enterScan(input,'0001234567890');
 await expect(progress).toHaveText('1 / 2');
 await page.screenshot({path:test.info().outputPath('managed-recheck-light.png')});
 const separation=island.getByRole('button',{name:'분리 완료'});
 await separation.focus();await separation.press('Enter');await separation.press('Space');
 await expect(progress).toHaveText('1 / 2');
 await separation.click();
 await expect(island.getByRole('button',{name:'검수 계속'})).toHaveCount(0);
 const released=island.locator('.managed-loose-glyph.released svg');
 await expect(released).toBeVisible();
 expect.soft(await lockStrokeFits(released),'released lock remains inside the SVG').toBe(true);
 await expect(island).toBeHidden();
 await expect(normal).toBeEnabled();
 await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
 await expect(page.locator('#cartonHistory .loose-box-heading')).toContainText(['BOX 01','BOX 02']);
 await page.reload();
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await expect(normal).toBeEnabled();
 await expect(island).toBeHidden();
 await expect(page.locator('#inventoryUnknownCount')).toHaveText('0');
});


test('a competing durable recheck cannot unlock the stale held view',async({beam:page})=>{
 const normal=await prepare(page);
 await page.locator('#theme').click();
 await enterScan(normal,'0001234567890');
 await enterScan(normal,'9999999999999');
 const island=page.locator('.managed-loose-island');
 await expect(island).toHaveCSS('background-color','rgb(239, 239, 239)');
 await island.getByRole('button',{name:'현재 RAW 확인'}).click();
 await expect(island.getByRole('textbox')).toBeVisible();
 const other=await page.context().newPage();
 try{
  await other.goto(page.url());
  await loadCartons(other,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));
  await chooseOutboundCarton(other,'EVIDENCE-ORDER','CARTON-1');
  const second=other.locator('.managed-loose-island');
  await second.getByRole('button',{name:'현재 RAW 확인'}).click();
  await enterScan(second.getByRole('textbox'),'0001234567890');
  await enterScan(second.getByRole('textbox'),'9999999999999');
  await second.getByRole('button',{name:'분리 완료'}).click();
  await expect(second).toBeHidden();
  await expect(other.locator('#cartonScan')).toBeEnabled();
  await enterScan(island.getByRole('textbox'),'0001234567890');
  await enterScan(island.getByRole('textbox'),'9999999999999');
  await page.screenshot({path:test.info().outputPath('managed-recheck-dark.png')});
  await island.getByRole('button',{name:'분리 완료'}).click();
  await expect(island.getByRole('button',{name:'저장 다시 시도'})).toBeVisible();
  await expect(island.locator('[role=status]')).toContainText('잠금은 유지');
  await expect(normal).toBeDisabled();
 }finally{await other.close();}
});


test('managed v4 work copy restores held evidence and reconnects only its original RAW',async({beam:page},testInfo)=>{
 const original=cartonEvidenceWorkbook({pack:6,quantity:7,count:1});
 const normal=await prepare(page);
 await enterScan(normal,'0001234567890');
 await enterScan(normal,'9999999999999');
 const island=page.locator('.managed-loose-island');
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await goBeamHome(page);
 await page.locator('#beamUnfinishedWork').click();
 const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'CARTON-1'});
 const download=page.waitForEvent('download');
 await row.getByRole('button',{name:'작업 사본 저장'}).click();
 const path=testInfo.outputPath('managed-work-copy.json');
 await (await download).saveAs(path);
 await page.reload();
 await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  const store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
  return store.transact('readwrite',(records,finish)=>{
   const request=records.getAllKeys();request.onsuccess=()=>{
    for(const key of request.result)if(key.startsWith('["outbound-draft",')||key.startsWith('["outbound-actions",'))records.delete(key);
    finish();
   };
  });
 });
 await loadCartons(page,'Outbound',original);
 await goBeamHome(page);
 await page.locator('#beamUnfinishedWork').click();
 await page.locator('#beamUnfinishedFile').setInputFiles(path);
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(island).toBeVisible();
 await expect(normal).toBeDisabled();
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await page.reload();
 await page.locator('#beamUnfinishedWork').click();
 await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(island).toBeVisible();
 await expect(island.getByRole('button',{name:'현재 RAW 확인'})).toBeDisabled();
 await island.getByRole('button',{name:'나중에 확인'}).click();
 await page.locator('#cartonFile').setInputFiles(cartonEvidenceWorkbook({pack:6,quantity:9,count:1}));
 await expect(page.locator('#beamNoticeAnnounce')).toHaveText('저장된 검수와 같은 RAW를 연결하세요.');
 await page.locator('#cartonFile').setInputFiles(original);
 await expect(page.locator('#beamNoticeAnnounce')).toHaveText('검수 기준 연결 완료');
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await expect(island).toBeVisible();
 await island.getByRole('button',{name:'현재 RAW 확인'}).click();
 await enterScan(island.getByRole('textbox'),'0001234567890');
 await enterScan(island.getByRole('textbox'),'9999999999999');
 await island.getByRole('button',{name:'분리 완료'}).click();
 await expect(island).toBeHidden();
 await expect(normal).toBeEnabled();
});

const rawCandidate=(quantity=7)=>cartonEvidenceWorkbook({pack:6,quantity,count:1,additionalRows:[
 ['EVIDENCE-ORDER','CARTON-1','9999999999999','SKU-NEW','New product C','1','EACH','',''],
 ['EVIDENCE-ORDER','CARTON-2','7777777777777','SIBLING','Other carton only','9','EACH','',''],
]});

test('selected Outbound RAW reclassifies held unknown only, retains closed group, persists Finish and cold reopen',async({beam:page})=>{
 const normal=await prepare(page),island=page.locator('.managed-loose-island'),count=page.locator('#cartonInspectionCount');
 await enterScan(normal,'0001234567890');await enterScan(normal,'NEXT BOX');
 await enterScan(normal,'0001234567890');await enterScan(normal,'9999999999999');await expect(island).toBeVisible();
 const file=island.locator('input[type=file]'),use=island.getByRole('button',{name:'선택한 RAW로 재검수'});
 await file.setInputFiles(rawCandidate(9));await expect(island.locator('[role=status]')).toContainText('비교 전용');await expect(use).toBeHidden();
 await file.setInputFiles(rawCandidate());await expect(use).toBeVisible();await use.click();
 await enterScan(island.getByRole('textbox'),'7777777777777');await expect(island.locator('.managed-loose-count')).toHaveText('0 / 2');
 await enterScan(island.getByRole('textbox'),'9999999999999');await expect(island.locator('.managed-loose-product')).toContainText('New product C');
 await enterScan(island.getByRole('textbox'),'0001234567890');await expect(island).toBeHidden();await expect(normal).toBeEnabled();
 await expect(count).toContainText('3 / 8');
 const readDraft=()=>page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-outbound-drafts').transact('readonly',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>finish({entry:request.result.find(row=>row.schemaVersion===5),actions:request.result.filter(row=>row.action).map(row=>row.action)});
  });
 });
 const saved=await readDraft();expect(saved.entry.schemaVersion).toBe(5);expect(saved.entry.rows).toHaveLength(1);expect(saved.entry.scopedReference.rows).toHaveLength(2);
 const original=saved.actions.find(row=>row.kind==='scan'&&row.input==='9999999999999');expect(original.product.known).toBe(false);
 const transition=saved.actions.find(row=>row.kind==='reclassify');expect(transition.scanId).toBe(original.scanId);expect(transition.product.sku).toBe('SKU-NEW');
 expect(saved.entry.events.find(event=>event.id===original.scanId).product.known).toBe(true);
 await page.reload();await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await expect(count).toContainText('3 / 8');await expect(normal).toBeEnabled();
 await enterScan(normal,'0001234567890');await expect(count).toContainText('4 / 8');
 await clickReceiptAction(page,'#cartonFinish');
 const readComplete=()=>page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(records,finish)=>{
   const request=records.getAll();request.onsuccess=()=>finish(request.result.find(row=>row.status==='complete'&&row.scopedReference));
  });
 });
 await expect.poll(async()=>Boolean(await readComplete())).toBe(true);
 const completion=await readComplete();expect(completion.schemaVersion).toBe(5);expect(completion.evidence.version).toBe(2);expect(completion.scopedReference).toEqual(saved.entry.scopedReference);
 await page.reload();await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await expect(count).toContainText('4 / 8');await expect(normal).toBeDisabled();
});


import {readFile,writeFile} from 'node:fs/promises';
test('scoped Outbound copy restores exact evidence offline, then reconnects only original RAW',async({beam:page},testInfo)=>{
 const original=cartonEvidenceWorkbook({pack:6,quantity:7,count:1}),normal=await prepare(page),island=page.locator('.managed-loose-island'),count=page.locator('#cartonInspectionCount');
 await enterScan(normal,'0001234567890');await enterScan(normal,'9999999999999');await expect(island).toBeVisible();
 await island.locator('input[type=file]').setInputFiles(rawCandidate());await island.getByRole('button',{name:'선택한 RAW로 재검수'}).click();
 await enterScan(island.getByRole('textbox'),'0001234567890');await enterScan(island.getByRole('textbox'),'9999999999999');await expect(island).toBeHidden();
 await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'CARTON-1'}),download=page.waitForEvent('download');
 await row.getByRole('button',{name:'작업 사본 저장'}).click();
 const path=testInfo.outputPath('scoped-outbound-copy.json');await (await download).saveAs(path);
 const copy=JSON.parse(await readFile(path,'utf8'));expect(copy.draft.schemaVersion).toBe(5);expect(copy.draft.scopedReference.rows).toHaveLength(2);
 const altered=structuredClone(copy);altered.draft.scopedReference.rows.find(row=>row.sku==='SKU-NEW').qty=2;
 const modified=testInfo.outputPath('edited-scoped-outbound-copy.json');await writeFile(modified,JSON.stringify(altered));
 await page.reload();await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  const store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
  return store.transact('readwrite',(records,finish)=>{
   const request=records.getAllKeys();request.onsuccess=()=>{
    for(const key of request.result)if(key.startsWith('["outbound-draft",')||key.startsWith('["outbound-actions",'))records.delete(key);
    finish();
   };
  });
 });
 await loadCartons(page,'Outbound',original);await goBeamHome(page);await page.locator('#beamUnfinishedWork').click();
 await page.locator('#beamUnfinishedFile').setInputFiles(modified);await expect(page.locator('#beamUnfinishedStatus')).toContainText('열 수 없어요');
 await page.locator('#beamUnfinishedFile').setInputFiles(path);await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
 await expect(row.getByRole('button',{name:'이어서 작업'})).toBeVisible();
 await page.reload();await page.locator('#beamUnfinishedWork').click();await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(count).toContainText('2 / 8');await expect(page.locator('#cartonFinish')).toBeDisabled();
 await page.locator('#cartonFile').setInputFiles(rawCandidate());await expect(page.locator('#beamNoticeAnnounce')).toHaveText('저장된 검수와 같은 RAW를 연결하세요.');
 await page.locator('#cartonFile').setInputFiles(original);await expect(page.locator('#beamNoticeAnnounce')).toHaveText('검수 기준 연결 완료');
 await expect(page.locator('#cartonCurrent')).toHaveText('CARTON-1');await expect(count).toContainText('2 / 8');await expect(normal).toBeEnabled();
 await clickReceiptAction(page,'#cartonFinish');await expect(page.locator('#beamCommandCompletion')).toBeVisible();
});

test('selected Outbound RAW plan cannot release stale held tab after competing reconciliation',async({beam:page})=>{
 const normal=await prepare(page),island=page.locator('.managed-loose-island');
 await enterScan(normal,'0001234567890');await enterScan(normal,'9999999999999');await expect(island).toBeVisible();
 await island.locator('input[type=file]').setInputFiles(rawCandidate());await island.getByRole('button',{name:'선택한 RAW로 재검수'}).click();
 const other=await page.context().newPage();
 try{
  await other.goto(page.url());await loadCartons(other,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:7,count:1}));await chooseOutboundCarton(other,'EVIDENCE-ORDER','CARTON-1');
  const second=other.locator('.managed-loose-island');await second.getByRole('button',{name:'현재 RAW 확인'}).click();
  await enterScan(second.getByRole('textbox'),'0001234567890');await enterScan(second.getByRole('textbox'),'9999999999999');await second.getByRole('button',{name:'분리 완료'}).click();await expect(second).toBeHidden();
  await enterScan(island.getByRole('textbox'),'0001234567890');await enterScan(island.getByRole('textbox'),'9999999999999');
  await expect(island.getByRole('button',{name:'저장 다시 시도'})).toBeVisible();await expect(normal).toBeDisabled();
  await expect(island.locator('[role=status]')).toContainText('잠금은 유지');
  await expect(other.locator('#cartonInspectionCount')).toContainText('1 / 7');
 }finally{await other.close();}
});
