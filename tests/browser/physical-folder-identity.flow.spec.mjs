import {expect} from '@playwright/test';
import {openWorkFolderManager, test} from './beam-fixture.mjs';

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
  const ungraded=page.locator('#physicalRows .physical-row').filter({hasText:'등급 미확인'});
  await ungraded.locator('summary').click();
  await ungraded.getByLabel('제품 등급').selectOption(code);
  if(units)await ungraded.getByLabel('수정할 수량').fill(units);
  await ungraded.getByRole('button',{name:'수정 저장'}).click();
  await expect(page.locator('#physicalRows .physical-row > strong')).toContainText([new RegExp(code+' · ×')]);
}

test('a finished split count files and exports without duplicating its selected original scan',async({beam:page})=>{
  await page.locator('#backup').setInputFiles({name:'source-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await page.locator('#beamHomeBack').click();
  await page.getByRole('button',{name:/Returns/}).press('Space');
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
  await page.locator('#physicalFinish').click();
  await expect(page.locator('#physicalReturns')).toBeVisible();
  await page.locator('#physicalClose').click();
  await page.locator('#beamHomeBack').click();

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
