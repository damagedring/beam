import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect,test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { workbook as intakeWorkbook, attachReference, openIntake } from './intake-fixture.mjs';
import { cartonEvidenceWorkbook } from '../fixtures/carton-evidence-workbook.mjs';
import { combinedWorkbook } from './reference-fixture.mjs';
import { clickReceiptAction, chooseInventoryScope, chooseOutboundCarton, enterScan, goBeamHome, loadCartons, returnsInspection } from './beam-fixture.mjs';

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

for(const mode of protectedArchives?['encrypted','plain']:['plain'])test('all five '+mode+' inspection files open in independently prepared offline browser profiles',async({browser,baseURL},info)=>{
 test.setTimeout(120_000); // Seven isolated profiles, two WebAuthn ceremonies and five real app inputs.
 const plain=mode==='plain';
 const launch=new URL(baseURL);launch.hostname='localhost';
 const offlineUrl=new URL('archive-reader/',launch).href;
 const contexts=[], blindWaybill='00012345678901234567',blindSku='0000456';
 async function grade(page,code,condition){
  await page.locator('#physicalAddGrade').click();
  await page.locator('#physicalCondition').selectOption(condition);
  await page.locator('#physicalGrade').fill(code);
  await page.locator('#physicalGradeForm button').click();
  await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText(code);
 }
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
  if(!device.standalone)await dialog.getByLabel('암호화',{exact:true}).selectOption('encrypted');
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
  if(!plain){
   await dialog.getByLabel('열람 키 공개 정보',{exact:true}).fill(a.recipient);
   await dialog.getByLabel('복구 키 공개 정보',{exact:true}).fill(b.recipient);
   await dialog.getByLabel('독립적으로 확인한 열람 지문').fill(a.fingerprint);
   await dialog.getByLabel('독립적으로 확인한 복구 지문').fill(b.fingerprint);
   await dialog.getByRole('button',{name:'두 키 확인하고 사용'}).click();
   await expect(dialog.getByRole('status')).toHaveText('이 탭에서 선택한 완료 기록을 내보낼 수 있어요.');
  }
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
  await device.page.locator('#workFolderClose').click();
 }
 async function openLiveChooser(page){
  const opener=page.locator('#fileMenuButton');
  await opener.click();
  await page.locator('#beamOpenPortableArchive').click();
  return opener;
 }
 async function observeReadOnlyDatabase(page){
  return page.evaluate(async()=>{
   const names=(await indexedDB.databases()).map(entry=>entry.name).sort();
   if (!Array.isArray(window.writeRequests))for(const operation of ['add','put','delete','clear']){
    const original=IDBObjectStore.prototype[operation];
    IDBObjectStore.prototype[operation]=function(...args){writeRequests.push([this.transaction.db.name,this.name,operation]);return original.apply(this,args);};
   }
   window.writeRequests=[];
   return names;
  });
 }
 async function assertReadOnlyDatabase(page,names){
  await expect.poll(()=>page.evaluate(async()=>[(await indexedDB.databases()).map(entry=>entry.name).sort(),writeRequests])).toEqual([names,[]]);
 }
 async function openArchive(device,file,key,screenshot,options={}){
  const {context,page,requests}=device;
  let opener;
  if(options.live){
   opener=await openLiveChooser(page);
  }else if(device.standalone){
   opener=page.locator('#portableReaderOpen');
   await opener.click();
  }else{
   const folders=await openFolders(page);
   opener=folders.getByRole('button',{name:'보관 검수 파일 열기'});
   await opener.click();
  }
  const dialog=portable(page);
  await expect(dialog.getByText(/기준데이터를 연결하지 않아도/)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  const initial=requests.length;
  const writeIsNotExpected=await observeReadOnlyDatabase(page);
  await dialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles(file.path);
  const keyInput=dialog.getByLabel('보호된 키 파일 (.beam-key)',{exact:true});
  if(plain)await expect(keyInput).toBeHidden();
  else await keyInput.setInputFiles(key.path);
  await dialog.getByRole('button',{name:plain?'검증하고 보기':'잠금 해제하고 보기'}).click();
  await expect(dialog.getByRole('heading',{name:'완료 당시 검수 기록'})).toBeVisible();
  if(plain){
   await expect(dialog.getByText('암호화 꺼짐',{exact:true})).toBeVisible();
   await expect(dialog.getByText(/작성자|출처/).first()).toBeVisible();
  }
  if(!plain&&screenshot==='portable-outbound-while-working.png'){
   const begin=dialog.getByRole('button',{name:'암호화하지 않은 사본 만들기'});
   await begin.click();
   const save=dialog.getByRole('button',{name:'사본 저장',exact:true});
   await expect(save).not.toBeFocused();
   const downloads=[];
   const capture=download=>downloads.push(download);
   page.on('download',capture);
   await save.focus();
   await page.keyboard.type('0000456');
   await page.keyboard.press('Enter');
   await page.keyboard.press('Space');
   await expect(dialog.locator('.beam-portable-status')).toBeEmpty();
   expect(downloads).toHaveLength(0);
   page.off('download',capture);
   await dialog.getByRole('button',{name:'취소',exact:true}).click();
  }
  const intake=options.intake===true, inventory=options.inventory===true, tandem=options.asn===true, blind=options.blind===true;
  const scope=blind?'Blind Studio · '+blindWaybill:tandem?'Fictional store · TEST-1':intake?'RET-101':
   inventory?'LOC-ARCHIVE · Location 전체':'EVIDENCE-ORDER · CARTON-1';
  await expect(dialog.getByText(scope,{exact:true})).toBeVisible();
  await expect(dialog.getByText(blind?'실물 2 EA':tandem?'2 / 3 EA':intake?'2 / 2 EA':inventory?'3 / 1 EA':'12 / 12 EA',{exact:true})).toBeVisible();
  if(blind){
   await expect(dialog.getByText(blindSku,{exact:true})).toHaveCount(2);
   await expect(dialog.getByText('가용 001-A · 1 EA',{exact:true})).toBeVisible();
   await expect(dialog.getByText('불용 002-D · 1 EA',{exact:true})).toBeVisible();
   await expect(dialog.locator('.beam-portable-body')).not.toContainText(/TEST-1|일치|0 EA|9999-CANARY/);
  }else await expect(dialog.getByText(tandem?'Field jacket':intake?'Field jacket':inventory?'원래 제품':'Original jacket',{exact:true})).toBeVisible();
  if(tandem){
   await expect(dialog.getByRole('heading',{name:'기록된 후속 조치'})).toBeVisible();
   await expect(dialog.locator('.beam-portable-follow-up li strong')).toHaveText(['고객사 전달','기존 전산 확정','재고 조정 요청','재고 조정 확인']);
  }
  if(intake)await expect(dialog.locator('.beam-portable-body')).not.toContainText(/Mailer|Intake Demo|77 Fiction Road|010-0000-1234|RET-102/);
  await dialog.getByRole('button',{name:'스캔 기록',exact:true}).click();
  await expect(dialog.locator('ol > li')).toHaveCount(inventory?3:2);
  await expect(dialog.locator('ol > li strong')).toHaveText(blind?[/0000456.*001-A.*1 EA/, /0000456.*002-D.*1 EA/]:
   tandem?Array(2).fill(/SKU-A.*1 EA.*TEST-1/):intake?[/Field jacket.*0000001.*1 EA$/, /Field jacket.*0000001.*1 EA$/]:
   inventory?[/붙여넣기.*원래 제품.*1 EA$/, /붙여넣기.*원래 제품.*초과$/, /미확인 상품.*예정 외$/]:[/FULL · 6 EA$/, /FULL · 6 EA$/]);
  if(inventory){
   await expect(dialog.locator('ol > li small')).toHaveText([/^원본 행 1 · /,/^원본 행 3 · /,/^원본 행 4 · /]);
   const times=await dialog.locator('ol time').evaluateAll(nodes=>nodes.map(node=>node.dateTime));
   expect(new Set(times).size).toBe(1);
   await expect(dialog.getByText(/실제 스캔 시간이 없어요/)).toBeVisible();
   await expect(dialog.locator('.beam-portable-body')).not.toContainText('PRIVATE-UNRECOGNIZED');
  }
  expect(await dialog.locator('ol > li').evaluateAll(nodes=>nodes.map(node=>node.value))).toEqual(inventory?[1,2,3]:[1,2]);
  await assertReadOnlyDatabase(page,writeIsNotExpected);
  if(options.live){
   await page.keyboard.type('CASE-0006');await page.keyboard.press('Enter');
   await expect(page.locator('#cartonCount')).toContainText('8 / 전체 예정 16 EA');
  }else await expect(page.locator('#cartonScan')).toBeHidden();
  expect(requests).toHaveLength(initial);
  if(screenshot)await page.screenshot({path:info.outputPath(mode+'-'+screenshot),animations:'disabled'});
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
 }
 try{
  const writer=await start(),reader=await start(plain?undefined:'internal'),recovery=await start(plain?undefined:'usb',{width:390,height:844},true);
  const incoming=await settings(writer.page);
  let scope,a,b;
  await expect(incoming.getByLabel('암호화',{exact:true})).toHaveValue('plain');
  if(!plain){
   await incoming.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await incoming.getByRole('button',{name:'새 작업공간 코드'}).click();
   scope=await incoming.getByLabel('보관 작업공간 코드').inputValue();
   a=await provision(reader,scope,'reader');b=await provision(recovery,scope,'recovery');
   expect(a.recipient).not.toBe(b.recipient);
  }
  await authorize(writer,incoming,a,b);
  await loadCartons(writer.page,'Outbound',cartonEvidenceWorkbook());
  await chooseOutboundCarton(writer.page,'EVIDENCE-ORDER','CARTON-1');
  await writer.page.locator('#cartonScanCase').click();
  await expect(writer.page.locator('#cartonScanCase')).toHaveAttribute('aria-pressed','true');
  for(let n=0;n<2;n++)await enterScan(writer.page.locator('#cartonScan'),'CASE-0006');
  await clickReceiptAction(writer.page,'#cartonFinish');
  await expect(writer.page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await leaveFinishedLauncher(writer.page,{next:true,receipt:'CARTON-1'});
  await expect(writer.page.locator('#outboundNextDialog')).toBeVisible();
  await writer.page.locator('#outboundNextSearch').click();
  await expect(writer.page.locator('#outboundNextDialog')).toBeHidden();
  await goBeamHome(writer.page);
  const folders=await openFolders(writer.page);
  await folders.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
  await folders.getByRole('button',{name:/EVIDENCE-ORDER · CARTON-1/}).click();
  await folders.getByRole('button',{name:'이 검수만 내보내기'}).click();
  const file=await save(writer.page,portable(writer.page),'.beam 파일 저장',info);
  expect(file.name).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
  const rawFile=await readFile(file.path);
  if(!plain)for(const forbidden of ['EVIDENCE-ORDER','CARTON-1','Original jacket','CASE-0006',a.recipient,b.recipient])expect(rawFile.includes(forbidden)).toBe(false);
  const intakeWriter=await start(),intakeSettings=await settings(intakeWriter.page);
  if(!plain){
   await intakeSettings.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await intakeSettings.getByLabel('보관 작업공간 코드').fill(scope);
  }
  await authorize(intakeWriter,intakeSettings,a,b);
  await attachReference(intakeWriter.page,...intakeWorkbook());
  await openIntake(intakeWriter.page);
  const field=intakeWriter.page.locator('#returnIntakeScan');
  await enterScan(field,'001234');
  await expect(intakeWriter.page.locator('#returnIntakeProgress')).toContainText('0 / 2 EA');
  await enterScan(field,'PKG002');
  await expect(intakeWriter.page.locator('#returnIntakeNotice')).toContainText('포장재는 건너뛰었어요');
  await enterScan(field,'0000001');
  // Intake deliberately refuses scans during a pending save; verify the first
  // transaction advanced progress before submitting the next physical unit.
  await expect(intakeWriter.page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  await expect(intakeWriter.page.locator('#returnIntake')).toHaveAttribute('aria-busy','false');
  await enterScan(field,'0000001');
  await expect(intakeWriter.page.locator('#returnIntakeNotice')).toContainText('입고 기록 완료');
  await expect(intakeWriter.page.locator('#returnIntakeTarget')).toHaveText('반송장번호 스캔');
  await leaveFinishedLauncher(intakeWriter.page,{next:true,result:'2 / 2 EA'});
  const history=intakeWriter.page.locator('#returnIntakeHistory');
  await expect(history).toHaveAttribute('open','');
  await history.locator('#returnIntakeLog details > summary').filter({hasText:'RET-101'}).click();
  await history.getByRole('button',{name:'이 검수만 내보내기'}).click();
  const intake=await save(intakeWriter.page,portable(intakeWriter.page),'.beam 파일 저장',info);
  expect(intake.name).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
  expect(intake.name).not.toBe(file.name);
  const rawIntake=await readFile(intake.path);
  for(const forbidden of ['RET-101','001234','Field jacket','Intake Demo','PKG002'])expect(rawIntake.includes(forbidden)).toBe(false);

  const inventoryWriter=await start(),inventorySettings=await settings(inventoryWriter.page);
  if(!plain){
   await inventorySettings.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await inventorySettings.getByLabel('보관 작업공간 코드').fill(scope);
  }
  await authorize(inventoryWriter,inventorySettings,a,b);
  const inventoryWorkbook=combinedWorkbook({inventory:[
   ['Location','Carton ID','Barcode','SKU','Product Name','Brand','Quantity'],
   ['LOC-ARCHIVE','0007','0000000000001','SKU-0001','원래 제품','Synthetic',1],
   ['LOC-UNSELECTED','0008','0000000000002','OUTSIDE_SCOPE','UNSELECTED_CANARY','Synthetic',1],
  ]});
  await loadCartons(inventoryWriter.page,'Inventory',inventoryWorkbook,'Inventory Cartons');
  await chooseInventoryScope(inventoryWriter.page,'LOC-ARCHIVE');
  await clickReceiptAction(inventoryWriter.page,'#cartonPasteScans');
  await inventoryWriter.page.locator('#inventoryScanPasteInput').fill('0000000000001\n\n0000000000001\nPRIVATE-UNRECOGNIZED');
  await inventoryWriter.page.locator('#inventoryScanPasteApply').click();
  await expect(inventoryWriter.page.locator('#inventoryScanPasteDialog')).toBeHidden();
  await clickReceiptAction(inventoryWriter.page,'#cartonFinish');
  await expect(inventoryWriter.page.locator('#cartonFeedback')).toHaveText('실물 확인 완료 · 차이 처리 필요');
  await leaveFinishedLauncher(inventoryWriter.page,{receipt:'LOC-ARCHIVE'});
  await inventoryWriter.page.locator('#cartonBack').click();
  await goBeamHome(inventoryWriter.page);
  const inventoryFolders=await openFolders(inventoryWriter.page);
  await inventoryFolders.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
  await inventoryFolders.getByRole('button',{name:/LOC-ARCHIVE/}).click();
  await inventoryFolders.getByRole('button',{name:'이 검수만 내보내기'}).click();
  const inventoryFile=await save(inventoryWriter.page,portable(inventoryWriter.page),'.beam 파일 저장',info);
  expect(inventoryFile.name).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
  const rawInventory=await readFile(inventoryFile.path);
  for(const forbidden of ['LOC-ARCHIVE','PRIVATE-UNRECOGNIZED','UNSELECTED_CANARY','LOC-UNSELECTED'])expect(rawInventory.includes(forbidden)).toBe(false);

  const asnWriter=await start(),asnSettings=await settings(asnWriter.page);
  if(!plain){
   await asnSettings.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await asnSettings.getByLabel('보관 작업공간 코드').fill(scope);
  }
  await authorize(asnWriter,asnSettings,a,b);
  await returnsInspection(asnWriter.page,{singleOrder:true});
  for(const code of ['0012345678901','SKU-A'])await enterScan(asnWriter.page.locator('#barcode'),code);
  await clickReceiptAction(asnWriter.page,'#confirmInspection');
  await asnWriter.page.locator('#confirmDifferenceAccept').click();
  await expect(asnWriter.page.locator('#confirmInspection')).toBeHidden();
  const returnCheckpoint=()=>asnWriter.page.evaluate(async()=>{
   const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
   const checkpoint=await createIndexedRecoveryStore().read('v2:returns');
   const work=checkpoint&&JSON.parse(checkpoint.text)?.envelope?.work;
   return {archive:work?.confirmations?.find(value=>value.receipt==='TEST-1')?.archive,
     steps:work?.audit?.filter(value=>value.action?.startsWith('return-discrepancy:')).length??0};
  });
  await expect.poll(async()=>(await returnCheckpoint()).archive?.events?.length).toBe(2);
  const sealed=(await returnCheckpoint()).archive;
  // Unified entry stores SKU text in the same source field as barcodes.
  expect(sealed.events.map(({barcode,sku,quantity})=>[barcode,sku,quantity])).toEqual([
   ['0012345678901','',1],['','SKU-A',1],
  ]);
  await leaveFinishedLauncher(asnWriter.page);
  await clickReceiptAction(asnWriter.page,'#returnReview');
  const review=asnWriter.page.locator('#discrepancyReviewDialog');
  for(const stage of ['reported','confirmed-original','adjustment-requested','adjusted'])await review.locator('[data-review-step="'+stage+'"]').click();
  await expect(review.locator('#discrepancyReviewStatus')).toContainText('최종 완료');
  await review.locator('#discrepancyReviewClose').click();
  await expect.poll(async()=>(await returnCheckpoint()).steps).toBe(4);
  expect((await returnCheckpoint()).archive).toEqual(sealed);
  await clickReceiptAction(asnWriter.page,'#asnShare');
  await asnWriter.page.locator('#asnPortableExport').click();
  const asnFile=await save(asnWriter.page,portable(asnWriter.page),'.beam 파일 저장',info);

  const blindWriter=await start(),blindSettings=await settings(blindWriter.page);
  if(!plain){
   await blindSettings.getByLabel('암호화',{exact:true}).selectOption('encrypted');
   await blindSettings.getByLabel('보관 작업공간 코드').fill(scope);
  }
  await authorize(blindWriter,blindSettings,a,b);
  await blindWriter.page.locator('#backup').setInputFiles({name:'blind-synthetic.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({version:1,data:{raw:[{receipt:'UNSELECTED-ASN',seller:'Blind Studio',
    returnTracking:'9999-CANARY',barcode:'BLIND-TEST-PRODUCT',sku:blindSku,name:'Current label only',qty:4}],
    sku:[{sku:blindSku,barcode:'BLIND-TEST-PRODUCT',name:'Current label only'}],loc:[]},scans:[]}))});
  await expect(blindWriter.page.locator('#beamQuery')).toBeVisible();
  await blindWriter.page.locator('#physicalReturnsLaunch').click();
  await blindWriter.page.locator('#physicalReturnsChoose').click();
  await blindWriter.page.locator('#physicalStore').fill('Blind Studio');
  await blindWriter.page.locator('#physicalStore').press('Enter');
  await blindWriter.page.locator('#physicalWaybill').fill(blindWaybill);
  await blindWriter.page.locator('#physicalWaybillForm button[type=submit]').click();
  const blindField=blindWriter.page.locator('#physicalScan');
  for(const [code,condition] of [['001-A','SELLABLE'],['002-D','NON_SELLABLE']]){
   await grade(blindWriter.page,code,condition);
   await enterScan(blindField,'BLIND-TEST-PRODUCT');
  }
  await expect(blindWriter.page.locator('#physicalTotal')).toHaveText('실물 2개');
  await clickReceiptAction(blindWriter.page,'#physicalFinish');
  await leaveFinishedLauncher(blindWriter.page,{next:true,result:'2 EA'});
  await expect(blindWriter.page.locator('#physicalWaybill')).toBeFocused();
  await enterScan(blindWriter.page.locator('#physicalWaybill'),blindWaybill);
  await expect(blindWriter.page.locator('#physicalReviewStatus')).toHaveText('검수 완료');
  await blindWriter.page.locator('#physicalExportCurrent').click();
  await blindWriter.page.locator('#physicalPortableExport').click();
  const blindFile=await save(blindWriter.page,portable(blindWriter.page),'.beam 파일 저장',info);
  for(const [entry,canaries] of [[asnFile,['TEST-1','Fictional store','0012345678901']],
    [blindFile,[blindWaybill,'Current label only','9999-CANARY','UNSELECTED-ASN']]]){
   expect(entry.name).toMatch(/^inspection-[a-f0-9]{32}\.beam$/);
   const bytes=await readFile(entry.path);
   for(const forbidden of canaries)expect(bytes.includes(forbidden)).toBe(false);
  }
  // Read by the file's mode even when future exports have the opposite preference.
  const readerSettings=await settings(reader.page);
  if(!protectedArchives)await reader.page.evaluate(()=>localStorage.setItem('beam-inspection-archive-protection-v1',JSON.stringify({mode:'encrypted',revision:'legacy'})));
  else await readerSettings.getByLabel('암호화',{exact:true}).selectOption(plain?'encrypted':'plain');
  await readerSettings.getByRole('button',{name:'닫기',exact:true}).click();
  await reader.page.locator('#workFolderClose').click();
  for(const [selected,visible,excluded] of [
   [file,'Original jacket',['CARTON-2']],
   [intake,'RET-101',['Mailer','Intake Demo','77 Fiction Road','010-0000-1234','RET-102']],
   [inventoryFile,'LOC-ARCHIVE',['PRIVATE-UNRECOGNIZED','UNSELECTED_CANARY','LOC-UNSELECTED']],
   [asnFile,'TEST-1',[]],
   [blindFile,blindWaybill,['Current label only','9999-CANARY','UNSELECTED-ASN']],
  ]){
   const bytes=await readFile(selected.path);
   expect([...bytes.subarray(8,12)]).toEqual([1,1,1,plain?0:1]);
   if(plain){
    // Inspect the actual unencrypted bytes, not compressed-string absence.
    const expanded=inflateSync(bytes.subarray(32),{maxOutputLength:1024*1024}).toString('utf8');
    expect(expanded).toContain(visible);
    for(const canary of excluded)expect(expanded).not.toContain(canary);
   }
  }
  await openArchive(reader,file,a?.file,'portable-outbound-desktop.png');
  await reader.page.locator('#workFolderClose').click();
  await reader.context.setOffline(false);
  const changedPlan=cartonEvidenceWorkbook({pack:8,quantity:16,name:'Current jacket'});
  await loadCartons(reader.page,'Outbound',changedPlan);
  await chooseOutboundCarton(reader.page,'EVIDENCE-ORDER','CARTON-2');
  const liveField=reader.page.locator('#cartonScan');
  await reader.page.locator('#cartonScanCase').click();
  await enterScan(liveField,'CASE-0006');
  await expect(reader.page.locator('#cartonCount')).toContainText('8 / 전체 예정 16 EA');
  const activeDraft=()=>reader.page.evaluate(async()=>{
   const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
   const store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
   return store.transact('readonly',(records,finish)=>{
    const request=records.getAll();request.onsuccess=()=>finish(request.result.find(row=>row.box==='CARTON-2'&&row.actionManifest)??null);
   });
  });
  // The old motion/focus state may coexist with its own allowed pending save.
  // Wait for the already admitted scan to commit, then forbid archive writes.
  await expect.poll(async()=>(await activeDraft())?.actionManifest.count).toBe(1);
  const before=await activeDraft();
  const liveView=()=>reader.page.evaluate(()=>({
   scope:document.getElementById('cartonCurrent').textContent,
   mode:document.getElementById('cartonScanCase').getAttribute('aria-pressed'),
   tab:document.body.dataset.beamView,
   local:Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)]),
   session:Object.keys(sessionStorage).sort().map(key=>[key,sessionStorage.getItem(key)]),
  }));
  const originalLive=await liveView();
  const unchangedLive=async()=>{
   expect(await activeDraft()).toEqual(before);
   expect(await liveView()).toEqual(originalLive);
   await expect(reader.page.locator('#cartonCount')).toContainText('8 / 전체 예정 16 EA');
  };
  await reader.page.waitForLoadState('networkidle');
  await reader.context.setOffline(true);
  const liveNetworkStart=reader.requests.length;
  const names=await observeReadOnlyDatabase(reader.page);
  // Cancel a populated chooser and fail a tampered file against genuine app
  // unlock. Neither UI state may render archived evidence or route a scan.
  const closeTarget=await openLiveChooser(reader.page);
  let archiveDialog=portable(reader.page);
  await archiveDialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles(file.path);
  if(!plain)await archiveDialog.getByLabel('보호된 키 파일 (.beam-key)',{exact:true}).setInputFiles(a.file.path);
  await reader.page.keyboard.press('Escape');
  await expect(closeTarget).toBeFocused();
  await unchangedLive();
  await openLiveChooser(reader.page);
  archiveDialog=portable(reader.page);
  const tampered=Buffer.from(rawFile);
  tampered[tampered.length-1]^=1;
  await archiveDialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles({name:'modified-fixture.beam',mimeType:'application/octet-stream',buffer:tampered});
  if(!plain)await archiveDialog.getByLabel('보호된 키 파일 (.beam-key)',{exact:true}).setInputFiles(a.file.path);
  await archiveDialog.getByRole('button',{name:plain?'검증하고 보기':'잠금 해제하고 보기'}).click();
  await expect(archiveDialog.getByRole('status')).toHaveText(protectedArchives?'파일을 확인할 수 없어요. 파일과 키를 다시 확인해 주세요.':'파일을 확인할 수 없어요. 원본 파일을 다시 선택해 주세요.');
  await expect(archiveDialog.getByRole('heading',{name:'완료 당시 검수 기록'})).toHaveCount(0);
  await expect(archiveDialog.locator('.beam-portable-body')).not.toContainText('Original jacket');
  await reader.page.keyboard.press('Escape');
  await expect(closeTarget).toBeFocused();
  await assertReadOnlyDatabase(reader.page,names);
  await unchangedLive();

  // A live, unrelated carton stays selected while the prepared reader opens
  // each of the five archive workflows, including a repeated open of Outbound.
  for(const [selected,opts,screenshot] of [[file,{},'portable-outbound-while-working.png'],
   [intake,{intake:true}],[inventoryFile,{inventory:true}],[asnFile,{asn:true}],[blindFile,{blind:true}],[file,{}]]){
   await openArchive(reader,selected,a?.file,screenshot,{...opts,live:true});
   await unchangedLive();
  }
  expect(reader.requests).toHaveLength(liveNetworkStart);
  await enterScan(liveField,'CASE-0006');
  await expect(reader.page.locator('#cartonCount')).toContainText('16 / 전체 예정 16 EA');
  await expect.poll(async()=>(await activeDraft())?.actionManifest.count).toBe(2);
  await writer.context.close();await intakeWriter.context.close();await inventoryWriter.context.close();await asnWriter.context.close();await blindWriter.context.close();await reader.context.close();
  // The distinct cold-reader profile never opened the workbench and starts a
  // completely new document from its installed static cache with WAN disabled.
  await recovery.page.locator('#portableReaderPrepare').click();
  await expect(recovery.page.locator('#portableReaderStatus')).toContainText('이 기기에서 오프라인으로 열 수 있어요.');
  const cacheBefore=await recovery.page.evaluate(async()=>{
   const ids=await caches.keys();
   return Promise.all(ids.map(async id=>[id,(await (await caches.open(id)).keys()).map(req=>new URL(req.url).pathname).sort()]));
  });
  expect(cacheBefore).toHaveLength(1);
  expect(cacheBefore[0][1]).toContain('/beam/archive-reader/index.html');
  expect(cacheBefore[0][1]).not.toContain('/beam/app.js');
  expect(cacheBefore[0][1]).not.toContain('/beam/index.html');
  expect(await recovery.page.evaluate(()=>indexedDB.databases())).toEqual([]);
  await recovery.context.setOffline(true);
  await recovery.page.goto('about:blank');
  const cold=await recovery.page.goto(offlineUrl);
  expect(cold.fromServiceWorker()).toBe(true);
  await expect(recovery.page.locator('#portableReaderStatus')).toContainText('이 기기에서 오프라인으로 열 수 있어요.');
  await openArchive(recovery,file,b?.file,'portable-outbound-phone.png');
  await openArchive(recovery,intake,b?.file,'portable-intake-phone.png',{intake:true});
  await openArchive(recovery,inventoryFile,b?.file,'portable-inventory-phone.png',{inventory:true});
  await openArchive(recovery,asnFile,b?.file,'portable-returns-phone.png',{asn:true});
  await openArchive(recovery,blindFile,b?.file,'portable-blind-phone.png',{blind:true});
  expect(await recovery.page.evaluate(()=>indexedDB.databases())).toEqual([]);
  expect(await recovery.page.evaluate(async()=>Promise.all((await caches.keys()).map(async id=>
   [id,(await (await caches.open(id)).keys()).map(req=>new URL(req.url).pathname).sort()])))).toEqual(cacheBefore);
  for(const device of [writer,intakeWriter,inventoryWriter,asnWriter,blindWriter,reader,recovery])expect(device.errors).toEqual([]);
 }finally{
  await Promise.all(contexts.map(context=>context.close().catch(()=>{})));
 }
});
