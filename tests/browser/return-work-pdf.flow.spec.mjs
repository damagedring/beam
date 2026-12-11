import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { openWorkFolderManager,test } from './beam-fixture.mjs';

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
    await page.locator('#beamHomeBack').click();
    if(!await page.locator('#beamHome').isVisible())await page.locator('#beamHomeBack').click();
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
