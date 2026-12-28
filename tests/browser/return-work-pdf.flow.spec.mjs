import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { goBeamHome, clickReceiptAction,leaveFinishedLauncher,openWorkFolderManager,test } from './beam-fixture.mjs';

const at='2026-04-20T02:30:00Z';
const raw=['A','B'].map(receipt=>({receipt:'ASN-'+receipt,external:'REF-'+receipt,seller:'Fixture store',
  returnTracking:'ASN-TRACK-'+receipt,barcode:'0001',sku:'SKU-A',name:'Field jacket',qty:8,returnChannel:'b2b'}));
const scan=(id,receipt,barcode,qty=1)=>({id,receipt,barcode,qty,at,batch:'fixture-job',boxLabel:'BOX-031'});
const reassigned=scan('physical-once','ASN-B','0001',2);
const fixture={version:1,workNumber:1,currentBatch:'fixture-job',searchMode:'b2b',receipt:'ASN-A',store:'Fixture store',
  workName:'Shelf recount',workWaybill:'00003150',orderTabs:['ASN-A','ASN-B'],data:{
    raw,sku:[{sku:'SKU-A',barcode:'0001'},{sku:'SKU-PACK',barcode:'0002',intakeItemType:'PACKAGING'}],loc:[]},
  scans:[scan('in-a','ASN-A','0001'),reassigned,scan('not-product','ASN-A','0002',5)],
  audit:[{id:'observed-once',receipt:'ASN-A',at,action:'스캔',events:[{...reassigned,receipt:'ASN-A'}]}],
};
for(const phone of [false,true])test.describe(phone?'phone':'desktop',()=>{
  if(phone)test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  test('a work PDF counts reassigned scans once and matches the XLSX draft',async({beam:page},info)=>{
    await page.evaluate(()=>{window.print=()=>{document.body.dataset.printRequested='yes';};});
    await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
    await expect(page.locator('#barcode')).toBeEnabled();
    await goBeamHome(page);
    if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
    await openWorkFolderManager(page);
    const folder=page.locator('#workFolderDialog');
    const action=(name)=>folder.getByRole('button',{name,exact:typeof name==='string'});
    await action(/미분류 작업/).click();
    await folder.getByRole('checkbox',{name:/Shelf recount/}).check();
    await action('폴더에 담기').click();
    await action(/새 작업폴더/).click();
    await folder.getByRole('textbox',{name:'폴더 이름'}).fill('Field sample');
    await action('폴더 만들기').click();
    await action('합산 확인').click();
    const pending=page.waitForEvent('download');
    await action('스캔 합산 XLSX 저장').click();
    const workbook=(await buffer(await (await pending).createReadStream())).toString('utf8');
    const draft=workbook.split('xl/worksheets/sheet1.xml').find(part=>part.startsWith('<?xml'));
    expect(draft).toContain('<c r="H2" t="n"><v>3</v></c>');
    if(process.env.BEAM_WORK_PDF_CAPTURE)await page.screenshot({path:info.outputPath('work-pdf-action.png')});
    await action('작업 합산 PDF 저장·인쇄').click();
    await expect(page.locator('body')).toHaveAttribute('data-print-requested','yes');
    const paper=page.locator('#printReport .pr-work-return');
    await expect(paper.locator('[data-return-work-total]')).toHaveText('3 EA');
    await expect(paper).toContainText('00003150');
    await expect(paper).toContainText('Shelf recount');
    await expect(paper).toContainText('제외 수량 · 5');
    await expect(paper).not.toContainText('ASN-TRACK-A');
    await expect(paper).not.toContainText('SKU-PACK');
    const different=paper.locator('tbody tr').filter({hasText:'REF-A'}).filter({hasText:'REF-B'});
    await expect(different.locator('td')).toHaveText(['SKU-A미검토','박스 · BOX-031','ASN-A외부 ID · REF-A','ASN-B외부 ID · REF-B','2']);
    await expect(action('작업 합산 PDF 저장·인쇄')).toBeEnabled();
    if(process.env.BEAM_WORK_PDF_CAPTURE)await page.pdf({path:info.outputPath('work-totals.pdf'),preferCSSPageSize:true});
  });
});

test('work PDF rechecks the persisted selected folder after fonts are ready',async({beam:page,context})=>{
  await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await expect(page.locator('#barcode')).toBeEnabled();
  await goBeamHome(page);
  if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
  await openWorkFolderManager(page);
  const folder=page.locator('#workFolderDialog');
  const action=(name)=>folder.getByRole('button',{name,exact:typeof name==='string'});
  await action(/미분류 작업/).click();
  await folder.getByRole('checkbox',{name:/Shelf recount/}).check();
  await action('폴더에 담기').click();
  await action(/새 작업폴더/).click();
  await folder.getByRole('textbox',{name:'폴더 이름'}).fill('Freshness fixture');
  await action('폴더 만들기').click();
  await action('합산 확인').click();

  await page.evaluate(()=>{
    window.print=()=>{document.body.dataset.printRequested='yes';};
    const ready=new Promise(resolve=>{window.releaseWorkPdfFonts=resolve;});
    Object.defineProperty(document.fonts,'ready',{configurable:true,get(){
      document.body.dataset.workPdfWaiting='yes';return ready;
    }});
  });
  await action('작업 합산 PDF 저장·인쇄').click();
  await expect(page.locator('body')).toHaveAttribute('data-work-pdf-waiting','yes');
  await expect(page.locator('#printReport .pr-work-return')).toHaveCount(0);
  const other=await context.newPage();
  try {
    await other.clock.setFixedTime(new Date(at));
    await other.goto(page.url());
    expect(await other.evaluate(async()=>{
      const load=path=>import(new URL(path,document.baseURI));
      const {createReturnWorkStore}=await load('features/returns/work-management.js');
      const {defaultInspectionWorkspace}=await load('platform/inspection-completion-record.js');
      const repo=createReturnWorkStore(defaultInspectionWorkspace);
      const header=(await repo.list()).find(row=>row.name==='Freshness fixture');
      const current=await repo.read(header.id);
      const selection={...current.selection,observations:current.selection.observations.filter(scan=>scan.id!=='physical-once')};
      return repo.save({...current,selection},current.revision);
    })).toBe(true);
    await page.evaluate(()=>window.releaseWorkPdfFonts());
    await expect(folder.getByRole('status')).toContainText('다른 창에서 이 폴더를 변경했어요.');
    await expect(page.locator('body')).not.toHaveAttribute('data-print-requested','yes');
    await expect(page.locator('#printReport .pr-work-return')).toHaveCount(0);
  } finally { await other.close(); }
});

test('reinspection never exports a pending correction or changes the sibling ASN in the same work', async ({beam:page}) => {
  const batch='same-job', scans=[
    {id:'a-1',receipt:'ASN-A',barcode:'0001',qty:1,at,batch},
    {id:'b-1',receipt:'ASN-B',barcode:'0001',qty:1,at,batch},
    {id:'a-2',receipt:'ASN-A',barcode:'0001',qty:1,at,batch},
  ];
  await page.locator('#backup').setInputFiles({name:'correction-fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({ ...fixture, currentBatch:batch, scans, audit:[], pending:[] }))});
  await expect(page.locator('#actual')).toHaveText('2');
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  await expect(page.locator('#barcode')).toBeDisabled();
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
  await leaveFinishedLauncher(page,{receipt:'Fixture store',identifier:'REF-A'});
  await clickReceiptAction(page,'#returnRecheck');
  await page.locator('#returnRecheckStart').click();
  await page.locator('#undo').click();
  await expect(page.locator('#returnCorrectionTotal')).toHaveText('1 EA');
  await page.locator('#returnRecheckClose').click();

  const folder=page.locator('#workFolderDialog');
  const action=(name)=>folder.getByRole('button',{name,exact:typeof name==='string'});
  const openFolders=async()=>{
    await goBeamHome(page);
    if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
    await openWorkFolderManager(page);
  };
  const verifyExports=async quantity=>{
    await page.evaluate(()=>{window.print=()=>{document.body.dataset.printRequested='yes';};});
    await action('합산 확인').click();
    const pending=page.waitForEvent('download');
    await action('스캔 합산 XLSX 저장').click();
    const workbook=(await buffer(await (await pending).createReadStream())).toString('utf8');
    const sheet=workbook.split('xl/worksheets/sheet1.xml').find(part=>part.startsWith('<?xml'));
    expect(sheet).toContain('<c r="H2" t="n"><v>'+quantity+'</v></c>');
    await action('작업 합산 PDF 저장·인쇄').click();
    const paper=page.locator('#printReport .pr-work-return');
    await expect(paper.locator('[data-return-work-total]')).toHaveText(quantity+' EA');
    await expect(paper.locator('tbody tr').filter({hasText:'REF-B'}).locator('td').last()).toHaveText('1');
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  };

  await openFolders();
  await action(/미분류 작업/).click();
  await folder.getByRole('checkbox',{name:/Shelf recount/}).check();
  await action('폴더에 담기').click();
  await action(/새 작업폴더/).click();
  await folder.getByRole('textbox',{name:'폴더 이름'}).fill('One linked work');
  await action('폴더 만들기').click();
  await verifyExports(3);
  await action('홈으로 돌아가기').click();
  await page.locator('#beamCommandBrowse').click();
  await page.locator('#beamQuery').fill('ASN-TRACK-A');
  await page.locator('#beamQuery').press('Enter');
  await expect(page.locator('#actual')).toHaveText('2');
  await clickReceiptAction(page,'#returnRecheck');
  await expect(page.locator('#returnCorrectionTotal')).toHaveText('1 EA');
  await page.locator('#returnCorrectionFinish').click();
  await expect(page.locator('#actual')).toHaveText('1');
  await expect(page.locator('#workTabs button')).toHaveCount(1);
  await leaveFinishedLauncher(page,{receipt:'Fixture store',identifier:'REF-A'});
  await openFolders();
  await action(/One linked work/).click();
  await verifyExports(2);
});


test('a work with held pending scans explicitly refuses correction instead of creating a new work', async ({beam:page}) => {
  const batch='pending-job';
  const held={id:'held-item',barcode:'0003',qty:1,at,batch,holdOrigin:'ASN-A',
    holdForStore:JSON.stringify(['Fixture store','','']),scanOutcome:'held'};
  const assigned={id:'assigned-item',receipt:'ASN-A',barcode:'0001',qty:1,at,batch};
  await page.locator('#backup').setInputFiles({name:'pending-correction-fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...fixture,currentBatch:batch,scans:[assigned],audit:[],pending:[held]}))});
  await expect(page.locator('#actual')).toHaveText('1');
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  await expect(page.locator('#barcode')).toBeDisabled();
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
  await leaveFinishedLauncher(page,{receipt:'Fixture store',identifier:'REF-A'});
  await clickReceiptAction(page,'#returnRecheck');
  await expect(page.locator('#returnCorrectionNotice')).toContainText('보류된 스캔');
  await expect(page.locator('#returnRecheckStart')).toBeHidden();
  await expect(page.locator('#returnRecountStart')).toBeHidden();
  await expect(page.locator('#workTabs button')).toHaveCount(1);
});
