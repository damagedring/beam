import {leaveFinishedLauncher} from './beam-fixture.mjs';
import {expect} from '@playwright/test';
import {clickReceiptAction, goBeamHome, openWorkFolderManager, test} from './beam-fixture.mjs';

const tracking='1111-2222-3333';
const waybill='111122223333';
const original={
  version:1,searchMode:'b2b',workNumber:1,currentBatch:'source-work',receipt:'ASN-1',
  data:{
    raw:[{receipt:'ASN-1',seller:'Test Store',storeCode:'007',returnTracking:tracking,barcode:'ITEM-1',sku:'SKU-1',qty:4}],
    sku:[{sku:'SKU-1',barcode:'ITEM-1',name:'Jacket'}],loc:[],
  },
  scans:[{id:'source-scan',batch:'source-work',receipt:'ASN-1',kind:'barcode',barcode:'ITEM-1',qty:4,at:'2026-04-20T02:30:00.000Z'}],
  pending:[],
};

async function addGrade(page,code,condition) {
  await page.locator('#physicalAddGrade').click();
  await page.locator('#physicalCondition').selectOption(condition);
  await page.locator('#physicalGrade').fill(code);
  await page.locator('#physicalGradeForm button').click();
  await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText(code);
}

async function correct(page,code,units) {
  await page.locator('#physicalResultsTrigger').click();
  const ungraded=page.locator('#physicalRows .physical-row').filter({hasText:'등급 미확인'});
  await ungraded.locator('summary').click();
  await ungraded.getByLabel('제품 등급').selectOption(code);
  if(units)await ungraded.getByLabel('수정할 수량').fill(units);
  await ungraded.getByRole('button',{name:'수정 저장'}).click();
  await expect(page.locator('#physicalRows .physical-row > strong')).toContainText([new RegExp(code+' · ×')]);
}

test('a finished split count files and exports without duplicating its selected original scan',async({beam:page})=>{
  await page.locator('#backup').setInputFiles({name:'source-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await goBeamHome(page);
  await page.locator('#beamCommandBrowse').press('Space');
  await page.locator('#beamQuery').fill(tracking);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Test');
  await page.locator('#physicalStoreOptions').getByRole('button',{name:'Test Store',exact:true}).click();
  await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작'}).click();
  await page.locator('#physicalImport summary').click();
  await page.locator('#physicalImportChoice').selectOption('ASN-1');
  await page.locator('#physicalImportSubmit').click();
  await expect(page.locator('#physicalTotal')).toContainText('4');
  await page.locator('#physicalImport summary').click();
  await page.locator('#physicalImportChoice').selectOption('ASN-1');
  await page.locator('#physicalImportSubmit').click();
  await expect(page.locator('#physicalNotice')).toContainText('새로 가져올 스캔이 없어요');
  await addGrade(page,'A','SELLABLE');
  await addGrade(page,'D','NON_SELLABLE');
  await page.locator('#physicalSheets button[data-grade=""]').click();
  await correct(page,'A','3');
  await correct(page,'D');
  await expect(page.locator('#physicalRows')).toContainText('A · × 3');
  await expect(page.locator('#physicalRows')).toContainText('D · × 1');
  await clickReceiptAction(page,'#physicalFinish');
  await leaveFinishedLauncher(page,{next:true,result:'4 EA'});
  await expect(page.locator('#physicalReturns')).toBeVisible();
  await page.locator('#physicalClose').click();
  await goBeamHome(page);

  const dlg=page.locator('#workFolderDialog');
  await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('실물 등급 분할');
  const source=dlg.getByRole('checkbox',{name:/ASN-1/});
  await source.check();
  await dlg.getByRole('checkbox',{name:new RegExp(waybill)}).check();
  const create=dlg.getByRole('button',{name:'폴더 만들기'});
  await create.click();
  await expect(dlg.getByRole('status')).toContainText('원본이나 그 스캔을 가져온 반송장 기록 중 하나만 선택');
  await source.uncheck();
  await create.click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
  await expect(dlg.getByText('확정 수량 · 4 / 4 Units')).toBeVisible();
  await expect(dlg.getByText('SKU-1 · A · 3 Units')).toBeVisible();
  await expect(dlg.getByText('SKU-1 · D · 1 Units')).toBeVisible();
  const result=await page.evaluate(async()=>{
    const load=path=>import(new URL(path,document.baseURI));
    const {createReturnWorkStore,exportReturnWork}=await load('features/returns/work-management.js');
    const {defaultInspectionWorkspace}=await load('platform/inspection-completion-record.js');
    const {createWorkbookSource}=await load('import/workbook-source.js');
    const store=createReturnWorkStore(defaultInspectionWorkspace);
    const [entry]=await store.list();
    const folder=await store.read(entry.id);
    const layout={header:['SKU','Quantity','Grade'],columns:{sku:0,qty:1,returnReasonCode:2}};
    const blob=exportReturnWork(folder.selection,folder.decisions,layout,true);
    const workbook=await createWorkbookSource(new File([blob],'completed.xlsx')).openRead({MetadataParser:DOMParser,language:'en'});
    const order=await workbook.xml('xl/worksheets/sheet1.xml');
    return {
      sourceIds:folder.selection.observations.map(e=>e.sourceScanId),
      eventIds:new Set(folder.selection.observations.map(e=>e.id)).size,
      rows:[...order.getElementsByTagNameNS('*','row')].slice(1).map(row=>[...row.children].map(cell=>cell.textContent)),
    };
  });
  expect(result).toEqual({sourceIds:['source-scan','source-scan'],eventIds:2,rows:[['SKU-1','3','A'],['SKU-1','1','D']]});
});

for(const phone of [false,true])test.describe(phone?'Blind correction mobile':'Blind correction desktop',()=>{
 if(phone)test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
test('existing Blind folder exports only latest completion after draft resume and reload',async({beam:page})=>{
 test.setTimeout(60000);
 const loadCase=async()=>{
  await page.locator('#backup').setInputFiles({name:'source-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await goBeamHome(page);
  if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
 };
 await loadCase();
 await page.evaluate(async()=>{
  const {createPhysicalCountStore}=await import(new URL('features/returns/physical-count-store.js',document.baseURI));
  const {newPhysicalCount}=await import(new URL('features/returns/physical-count-model.js',document.baseURI));
  const at='2026-04-20T02:30:00.000Z',base=newPhysicalCount('111122223333','Test Store');
  const events=Array.from({length:4},(_,i)=>({id:'physical_'+i,code:'ITEM-1',sku:'SKU-1',grade:'A',qty:1,at}));
  await createPhysicalCountStore().save({...base,gradeSheets:[{code:'A',condition:'SELLABLE'}],events,finishedAt:at},null);
 });
 const dlg=page.locator('#workFolderDialog');
 await openWorkFolderManager(page);
 await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
 await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('Blind snapshot');
 await dlg.getByRole('checkbox',{name:/111122223333/}).check();
 await dlg.getByRole('button',{name:'폴더 만들기'}).click();
 await expect(dlg.getByRole('button',{name:'합산 확인'})).toBeVisible();
 const openBlind=async()=>{
  await page.locator('#beamCommandBrowse').press('Space');
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Test');
  await page.locator('#physicalStoreOptions').getByRole('button',{name:'Test Store',exact:true}).click();
  const history=page.locator('#physicalHistory');
  if((await history.getAttribute('open'))===null)await history.locator('summary').click();
  await history.getByRole('button',{name:/111122223333/}).click();
 };
 await page.reload();
 await loadCase();
 await openBlind();
 await expect(page.locator('#physicalTotal')).toContainText('4');
 await page.locator('#physicalReopen').click();
 await expect(page.locator('#physicalTotal')).toContainText('4');
 await page.locator('#physicalUndo').click();
 await expect(page.locator('#physicalTotal')).toContainText('3');
 // The outbound/inventory Clear action shares an object store, not a scope, with Blind.
 await page.evaluate(async()=>{
  const {createInspectionCompletionStore}=await import(new URL('platform/inspection-completions.js',document.baseURI));
  await createInspectionCompletionStore().clear();
 });
 await page.reload();
 await loadCase();
 await openWorkFolderManager(page);
 await expect(dlg.getByRole('button',{name:/Blind snapshot/})).toHaveCount(1);
 await page.reload();
 await loadCase();
 await openBlind();
 await expect(page.locator('#physicalTotal')).toContainText('3');
 await expect(page.locator('#physicalScan')).toBeEditable();
 await expect(page.locator('#physicalReopen')).toBeHidden();
 await clickReceiptAction(page,'#physicalFinish');
 await leaveFinishedLauncher(page,{next:true,result:'3 EA'});
 await expect(page.locator('#physicalReturns')).toBeVisible();
 await page.locator('#physicalClose').click();
 await page.reload();
 await loadCase();
 await page.evaluate(()=>{window.print=()=>{document.body.dataset.printRequested='yes';};});
 await openWorkFolderManager(page);
 await dlg.getByRole('button',{name:/Blind snapshot/}).click();
 await dlg.getByRole('button',{name:'합산 확인'}).click();
 await expect(dlg.getByText('재검수 최신본 · 폴더에 담은 원본 기록은 그대로 보관돼요.')).toBeVisible();
 const pending=page.waitForEvent('download');
 await dlg.getByRole('button',{name:'스캔 합산 XLSX 저장'}).click();
 const blob=await(await pending).createReadStream();
 const chunks=[];
 for await(const chunk of blob)chunks.push(chunk);
 const xml=Buffer.concat(chunks).toString('utf8').split('xl/worksheets/sheet1.xml').find(part=>part.startsWith('<?xml'));
 expect(xml).toContain('<c r="H2" t="n"><v>3</v></c>');
 await dlg.getByRole('button',{name:'작업 합산 PDF 저장·인쇄'}).click();
 await expect(page.locator('#printReport [data-return-work-total]')).toHaveText('3 EA');
 const snapshot=await page.evaluate(async()=>{
  const {createReturnWorkStore}=await import(new URL('features/returns/work-management.js',document.baseURI));
  const {defaultInspectionWorkspace}=await import(new URL('platform/inspection-completion-record.js',document.baseURI));
  const repo=createReturnWorkStore(defaultInspectionWorkspace),entry=(await repo.list()).find(x=>x.name==='Blind snapshot');
  return (await repo.read(entry.id)).selection.observations.reduce((sum,e)=>sum+e.qty,0);
 });
 expect(snapshot).toBe(4);
 await page.reload();
 await loadCase();
 await openBlind();
 await expect(page.locator('#physicalTotal')).toContainText('3');
 await page.locator('#physicalRevisionHistory summary').click();
 await page.locator('#physicalRevisionList button').click();
 await expect(page.locator('#physicalTotal')).toContainText('4');
 await expect(page.locator('#physicalReopen')).toBeHidden();
 await expect(page.locator('#physicalRecount')).toBeHidden();
 await page.reload();
 await loadCase();
 await openBlind();
 const recount=page.locator('#physicalRecount'),confirm=page.locator('#beamActionConfirmation');
 await recount.click();
 await expect(confirm).toContainText('이전 완료본은 보관');
 await confirm.getByRole('button',{name:'취소',exact:true}).click();
 await expect(page.locator('#physicalTotal')).toContainText('3');
 await recount.click();
 await confirm.getByRole('button',{name:'확인',exact:true}).click();
 await expect(page.locator('#physicalTotal')).toContainText('0');
 await expect(page.locator('#physicalFinish')).toBeDisabled();
 await page.reload();
 await loadCase();
 await openBlind();
 await expect(page.locator('#physicalTotal')).toContainText('0');
 await expect(page.locator('#physicalScan')).toBeEditable();
 await expect(page.locator('#physicalRecount')).toBeHidden();
 await expect(page.locator('#physicalReopen')).toBeHidden();
 await expect(page.locator('#physicalFinish')).toBeDisabled();
});
});
