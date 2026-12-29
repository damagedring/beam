import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {clickReceiptAction, goBeamHome, test, enterScan, openReturnsFixtureOrder, seedOtherPhysicalCounts } from './beam-fixture.mjs';

const waybill = '00012345678901234567';
const sku = '0000456';
async function importFixture(page) {
  const raw = [{ receipt: 'TEST-1', seller: 'Fictional store', returnTracking: '1111-2222-3333', barcode: 'ITEM-1', sku, name: 'Jacket', qty: 4, expectedInventoryStatus:'SELLABLE' }];
  const catalog = [{ sku, barcode: 'ITEM-1', name: 'Jacket' }, { sku: 'PACK', barcode: 'PACK-1', name: 'Packaging', intakeItemType: 'PACKAGING' }];
  await page.locator('#backup').setInputFiles({ name:'fictional-work.json', mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:catalog,loc:[]},scans:[]})) });
  await expect(page.locator('#beamQuery')).toBeVisible();
}
async function addGrade(page, code, condition) {
  await page.locator('#physicalAddGrade').click();
  await page.locator('#physicalCondition').selectOption(condition);
  await page.locator('#physicalGrade').fill(code);
  await page.locator('#physicalGradeForm button').click();
  await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText(code);
  await expect(page.locator('#physicalScan')).toBeFocused();
}
test('physical Returns keeps counted grades and full XLSX identifiers independent of any ASN', async ({ beam: page }, testInfo) => {
  await importFixture(page);
  await seedOtherPhysicalCounts(page, 'Test & Store', sku);
  await page.setViewportSize({ width:390, height:844 });
  await enterScan(page.locator('#beamQuery'), waybill);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  const dialog = page.locator('#physicalReturns');
  const inspection = page.locator('#physicalActive');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#physicalWaybill')).toHaveValue(waybill);
  await page.locator('#physicalStore').fill('Test & Store');
  await page.getByRole('button',{name:'Test & Store',exact:true}).click();
  await expect(page.locator('#physicalExport')).toBeDisabled();
  await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(inspection).toBeVisible();
  await expect(page.locator('#beamSearch')).toBeHidden();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#beamBack')).toBeVisible();
  await expect(page.locator('#physicalScan')).toBeEditable();
  await addGrade(page, '001-A', 'SELLABLE');
  const bounds = await inspection.boundingBox();
  expect(bounds.width).toBeGreaterThan(360);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await expect(page.locator('#physicalScan')).toBeInViewport();
  const field = page.locator('#physicalScan');
  const status = page.locator('#physicalNotice');
  const dock = page.locator('.physical-dock-zone');
  const dockBefore = await field.boundingBox();
  for (let i=0;i<3;i++) {
    await enterScan(field,'ITEM-1');
    await expect(page.locator('#physicalTotal')).toContainText(String(i+1));
  }
  await expect(status).toBeEmpty();
  await expect(status).toBeHidden();
  await expect(dock).toHaveCSS('background-image', 'none');
  await expect(dock).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect((await field.boundingBox()).y).toBeCloseTo(dockBefore.y);
  await enterScan(field,'PACK-1');
  await expect(status).toBeVisible();
  await expect(status).toContainText('포장재');
  await addGrade(page, '002-D', 'NON_SELLABLE');
  await enterScan(field,'ITEM-1');
  await expect(page.locator('#physicalTotal')).toContainText('4');
  await expect(page.locator('#physicalRows')).toContainText(sku);
  await expect(page.locator('#physicalRows')).toContainText('002-D · × 1');
  const waybillHeader = page.locator('.physical-waybill-header');
  await expect(waybillHeader).toContainText('Test & Store');
  await expect(waybillHeader).toContainText(waybill);
  await expect(waybillHeader.locator('button')).toHaveCount(0);
  await expect(waybillHeader.locator('#physicalReviewStatus')).toBeHidden();
  await expect(page.locator('.inspection-results-progress #physicalTotal')).toHaveText('실물 4개');
  await expect(inspection.locator('#physicalCountSheet #physicalFinish')).toBeEnabled();
  expect((await waybillHeader.boundingBox()).y + (await waybillHeader.boundingBox()).height)
    .toBeLessThanOrEqual((await page.locator('#physicalSheets').boundingBox()).y);
  await page.screenshot({path:testInfo.outputPath('phone.png')});
  await page.setViewportSize({width:320,height:568});
  await expect(field).toBeInViewport();
  expect(await inspection.evaluate(d => d.scrollWidth)).toBeLessThanOrEqual(await inspection.evaluate(d => d.clientWidth));
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.screenshot({path:testInfo.outputPath('small-dark.png')});
  await field.fill('PENDING-SCAN');
  await page.locator('#beamBack').click();
  await expect(inspection).toBeVisible();
  await expect(field).toHaveValue('PENDING-SCAN');
  await expect(status).toContainText('스캔 입력을 기록한 뒤 이동');
  await field.clear();
  await page.locator('#beamBack').click();
  await expect(inspection).toBeHidden();
  await expect(page.locator('#physicalReturnsLaunch')).toBeFocused();
  await page.reload();
  await importFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Test');
  await page.getByRole('button',{name:'Test & Store',exact:true}).click();
  await page.locator('#physicalWaybill').fill(waybill);
  await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
  await expect(page.locator('#physicalTotal')).toContainText('4');
  await page.locator('#physicalSheets button[data-grade="001-A"]').click();
  await expect(page.locator('#physicalRows')).toContainText('001-A · × 3');
  await expect(page.locator('#physicalRows .physical-row > strong')).not.toContainText('002-D');
  await expect(page.locator('#physicalLastProduct')).toHaveText('Jacket');
  await expect(page.locator('#physicalSheets [aria-pressed=true]')).toHaveAttribute('data-grade','001-A');
  await page.setViewportSize({ width:1440, height:900 });
  await page.screenshot({path:testInfo.outputPath('desktop.png')});
  await clickReceiptAction(page,'#physicalFinish');
  await expect(page.locator('#beamCommandCompletion')).toContainText('4 EA');
  await page.locator('#beamCommandFinishedNext').click();
  await expect(inspection).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#physicalWaybill')).toBeFocused();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#physicalExport').click()]);
  const bytes = [...await readFile(await download.path())];
  const contents = await page.evaluate(async bytes => {
    const { createWorkbookSource } = await import(new URL('import/workbook-source.js',document.baseURI));
    const source = createWorkbookSource(new File([new Uint8Array(bytes)],'return-counts.xlsx'));
    const reader = await source.openRead({language:'en',MetadataParser:DOMParser});
    const sheet = await reader.xml('xl/worksheets/sheet1.xml');
    return [...sheet.getElementsByTagNameNS('*','row')].map(row => [...row.children].map(cell => cell.textContent));
  },bytes);
  expect(contents).toEqual([
    ['매장명','반송장번호','SKU','제품등급','실물수량'],
    ['Test & Store',waybill,sku,'001-A','3'],
    ['Test & Store',waybill,sku,'002-D','1'],
  ]);
  const xml = Buffer.from(bytes).toString();
  expect(xml).toContain('<c r="E2" t="n"><v>3</v></c>');
  expect(xml).toContain('<c r="B2" t="inlineStr">');
  expect(xml).toContain('<c r="C2" t="inlineStr">');
  await page.locator('#physicalHistory summary').click();
  await page.locator('#physicalSaved').getByRole('button',{name:new RegExp(waybill)}).click();
  await expect(inspection).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#physicalRows')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#physicalFinish')).toBeHidden();
  const share=page.locator('#physicalShareDialog');
  await page.locator('#physicalExportCurrent').click();
  await expect(share).toContainText(waybill);
  await share.getByRole('button',{name:/이 검수 XLSX 저장/}).press('Enter');
  await expect(share).toBeVisible();
  await share.getByRole('button',{name:'닫기'}).click();
  await expect(page.locator('#physicalExportCurrent')).toBeFocused();
  await page.locator('#physicalExportCurrent').click();
  const [single] = await Promise.all([
    page.waitForEvent('download'), share.getByRole('button',{name:/이 검수 XLSX 저장/}).click(),
  ]);
  expect([...await readFile(await single.path())]).toEqual(bytes);
  await expect(page.locator('#physicalTotal')).toHaveText('실물 4개');
  await page.locator('#physicalExportCurrent').click();
  const [historyDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#physicalScanXlsx').click()]);
  const historyBytes=[...await readFile(await historyDownload.path())];
  const historyRows=await page.evaluate(async bytes=>{
   const {createWorkbookSource}=await import(new URL('import/workbook-source.js',document.baseURI));
   const reader=await createWorkbookSource(new File([new Uint8Array(bytes)],'history.xlsx')).openRead({language:'en',MetadataParser:DOMParser});
   const sheet=await reader.xml('xl/worksheets/sheet1.xml');
   return [...sheet.getElementsByTagNameNS('*','row')].map(row=>[...row.children].map(cell=>cell.textContent));
  },historyBytes);
  expect(historyRows.slice(1).map(row=>[row[4],row[5],row[8]])).toEqual([[sku,'1','001-A'],[sku,'1','001-A'],[sku,'1','001-A'],[sku,'1','002-D']]);
  await page.locator('.inspection-table-toggle:visible').click();
  const sourceGrid=page.locator('#physicalActiveSourceTable');
  await expect(sourceGrid).toBeVisible();
  await expect(sourceGrid.locator('[data-table-row]')).toHaveCount(4);
  await expect(sourceGrid.locator('.inspection-table-column>span')).toContainText(['상품 코드','기록 수량','등급']);
  await expect(sourceGrid.locator('.inspection-table-source-note')).toContainText('보존된 검수 필드');
  await sourceGrid.locator('[role=grid]').press('Escape');
  await expect(sourceGrid).toBeHidden();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 4개');
  await page.locator('#beamBack').click();
  await openReturnsFixtureOrder(page);
  await expect(page.locator('#barcode')).toBeEnabled();
});

test('imports only a deliberately chosen matching inspection, dedupes retries and requires grade review', async ({ beam: page }, testInfo) => {
  await importFixture(page);
  await openReturnsFixtureOrder(page);
  for (let n=0;n<2;n++) await enterScan(page.locator('#barcode'),'ITEM-1');
  await expect(page.locator('#scanActivity')).toContainText(sku);
  await goBeamHome(page, 'keyboard');
  await page.locator('#beamCommandBrowse').press('Space');
  const query = page.locator('#beamQuery');
  await expect(query).toBeVisible();
  await query.fill('1111-2222-3333');
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await expect(page.locator('#physicalStore')).toBeFocused();
  await page.locator('#physicalStore').fill('Fic');
  const suggested = page.locator('#physicalStoreOptions').getByRole('button',{name:'Fictional store',exact:true});
  await expect(suggested).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('store-suggestions.png')});
  expect((await suggested.boundingBox()).y).toBeGreaterThan((await page.locator('#physicalStore').boundingBox()).y);
  await suggested.click();
  await expect(page.locator('#physicalWaybill')).toBeFocused();
  await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
  await page.locator('#physicalImport summary').click();
  for (let n=0;n<2;n++) {
    await page.locator('#physicalImportChoice').selectOption('TEST-1');
    await page.locator('#physicalImportSubmit').click();
    if (!n) {
      await expect(page.locator('#physicalTotal')).toContainText('2');
      await page.locator('#physicalImport summary').click();
    } else await expect(page.locator('#physicalNotice')).toContainText('새로 가져올 스캔이 없어요');
  }
  await page.locator('#physicalFinish').click();
  await expect(page.locator('#physicalNotice')).toContainText('SKU와 등급');
  await addGrade(page, '002-D', 'NON_SELLABLE');
  await page.locator('#physicalSheets button[data-grade=""]').click();
  await page.locator('#physicalResultsTrigger').click();
  const row = page.locator('#physicalRows .physical-row');
  await row.locator('summary').click();
  await row.getByLabel('제품 등급').selectOption('002-D');
  await row.getByLabel('수정할 수량').fill('1');
  await row.getByRole('button',{name:'수정 저장'}).click();
  await expect(page.locator('#physicalRows')).toContainText('002-D · × 1');
  await expect(page.locator('#physicalRows')).toContainText('등급 미확인 · × 1');
  await expect(page.locator('#physicalTotal')).toContainText('2');
  await page.locator('#beamBack').click();
  await openReturnsFixtureOrder(page);
  await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(2);
});

test('the shared return add entry stays at bottom right and returns focus after closing', async ({ beam: page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.locator('#beamCommandBrowse').click();
  const fab = page.getByRole('button',{name:'반품 작업 추가'});
  await expect(fab).toBeVisible();
  await expect(fab).toHaveText('');
  const rect = await fab.boundingBox();
  expect(rect.width).toBe(52);
  expect(rect.height).toBe(52);
  expect(390 - rect.x - rect.width).toBeCloseTo(14);
  expect(844 - rect.y - rect.height).toBeCloseTo(14);
  await fab.click();
  await page.locator('#physicalReturnsChoose').click();
  await expect(page.locator('#physicalReturns')).toBeVisible();
  await page.locator('#physicalClose').click();
  await expect(fab).toBeFocused();
  await page.getByRole('button',{name:'B2C',exact:true}).click();
  await expect(fab).toBeVisible();
});

test('physical Returns mobile scan dock stays on screen while a long ledger scrolls', async ({ beam: page }, testInfo) => {
  await page.setViewportSize({width:390,height:620});
  await importFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Fictional');
  await page.getByRole('button',{name:'Fictional store',exact:true}).click();
  await page.locator('#physicalWaybill').fill(waybill);
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  const dock = page.locator('#physicalScanForm');
  const scroller = page.locator('html');
  const outline = async () => {
    const rect = await dock.boundingBox();
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(600); expect(rect.y + rect.height).toBeLessThanOrEqual(620);
    return rect.y + rect.height;
  };
  const initialBottom = await outline();
  await expect(page.locator('#physicalReturns')).toBeHidden();
  expect((await page.locator('#physicalActive').boundingBox()).width).toBe(376);
  expect(await scroller.evaluate(e => e.scrollTop)).toBe(0);
  await addGrade(page, '01', 'SELLABLE');
  const field = page.locator('#physicalScan');
  for (let i=0;i<8;i++) {
    await enterScan(field,'UNLISTED-'+i);
    await expect(page.locator('#physicalTotal')).toContainText(`실물 ${i+1}개`);
  }
  await scroller.evaluate(e => {e.scrollTop=e.scrollHeight;});
  expect(await scroller.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
  expect(await outline()).toBeCloseTo(initialBottom,0);
  await expect(page.locator('#physicalActive .physical-dock-zone')).toHaveCSS('position','fixed');
  await page.screenshot({path:testInfo.outputPath('mobile-scrolled.png')});
  await page.locator('#physicalUndo').click();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 7개');
  await page.setViewportSize({width:390,height:420});
  await expect.poll(async () => {
    const rect = await dock.boundingBox();
    return rect.y + rect.height;
  }).toBeLessThanOrEqual(420);
  await expect(field).toBeInViewport();
  await page.screenshot({path:testInfo.outputPath('mobile-short-viewport.png')});
});

test.describe('touch viewport',()=>{
  test.use({viewport:{width:393,height:760},isMobile:true,hasTouch:true});
  test('physical Returns setup stays inside a shrunken or panned viewport',async({beam:page},testInfo)=>{
    await importFixture(page);
    const dialog=page.locator('#physicalReturns');
    const close=page.locator('#physicalClose');
    const resize=rect=>page.evaluate(rect=>{
      for(const [key,value] of Object.entries(rect)){
        Object.defineProperty(window.visualViewport,key,{configurable:true,get:()=>value});
      }
      window.visualViewport.dispatchEvent(new Event('resize'));
      window.visualViewport.dispatchEvent(new Event('scroll'));
    },rect);
    const assertVisibleBounds=async(x,y,width,height)=>{
      await expect.poll(async()=>{
        const rect=await dialog.boundingBox(), button=await close.boundingBox();
        return rect.x>=x+10 && rect.x+rect.width<=x+width-10 && rect.y>=y+10 &&
          rect.y+rect.height<=y+height-10 && button.x+button.width<=x+width-10;
      }).toBe(true);
    };
    await resize({offsetLeft:19,offsetTop:38,width:307,height:385,scale:1.24});
    await page.locator('#physicalReturnsLaunch').click();
    await page.locator('#physicalReturnsChoose').click();
    await assertVisibleBounds(19,38,307,385);
    await expect(page.locator('#physicalReturnsTitle')).toBeFocused();
    for(const id of ['physicalWaybillGate','physicalHistory','physicalExport'])await expect(page.locator('#'+id)).toBeHidden();
    await expect(page.locator('#physicalStore')).toHaveCSS('font-size','16px');
    await page.locator('#physicalStore').fill('Fictional');
    await page.getByRole('button',{name:'Fictional store',exact:true}).click();
    await expect(page.locator('#physicalWaybill')).toBeFocused();
    await expect(page.locator('#physicalWaybill')).toHaveCSS('font-size','16px');
    await expect(page.locator('#physicalHistory')).toBeVisible();
    await expect(page.locator('#physicalExport')).toBeVisible();
    await resize({offsetLeft:7,offsetTop:75,width:370,height:280,scale:1});
    await assertVisibleBounds(7,75,370,280);
    await page.screenshot({path:testInfo.outputPath('visible-viewport-setup.png')});
    await page.locator('#physicalStore').fill('');
    await expect(page.locator('#physicalStore')).toBeVisible();
    for(const id of ['physicalWaybillGate','physicalHistory','physicalExport'])await expect(page.locator('#'+id)).toBeHidden();
    await page.screenshot({path:testInfo.outputPath('store-only-setup.png')});
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#physicalReturnsLaunch')).toBeFocused();
    await resize({offsetLeft:0,offsetTop:0,width:393,height:760,scale:1});
    await page.locator('#physicalReturnsLaunch').click();
    await page.locator('#physicalReturnsChoose').click();
    await assertVisibleBounds(0,0,393,760);
  });
});

for (const mobile of [false, true]) {
  test.describe(mobile ? 'touch viewport' : 'desktop viewport', () => {
    test.use(mobile ? { viewport:{width:390,height:844}, isMobile:true, hasTouch:true } : {});
    test('can type and record a product before choosing a grade', async ({beam:page}) => {
      await importFixture(page);
      await page.locator('#physicalReturnsLaunch').click();
      await page.locator('#physicalReturnsChoose').click();
      await page.locator('#physicalStore').fill('Fic');
      await page.getByRole('button',{name:'Fictional store',exact:true}).click();
      await page.locator('#physicalWaybill').fill(waybill);
      await page.locator('#physicalWaybillForm button[type=submit]').click();
      const input = page.locator('#physicalScan');
      await expect(input).toBeInViewport();
      await expect(input).toBeEditable();
      if (mobile) await input.tap(); else await input.click();
      await expect(input).toBeFocused();
      await page.keyboard.type('ITEM-1');
      await expect(input).toHaveValue('ITEM-1');
      if (mobile) await page.locator('#physicalScanSubmit').tap(); else await page.keyboard.press('Enter');
      await expect(page.locator('#physicalRecent tr')).toHaveCount(1);
      await expect(page.locator('#physicalLastProduct')).toHaveText('Jacket');
      await expect(page.locator('#physicalRows')).toContainText('등급 미확인');
      await page.locator('#physicalFinish').click();
      await expect(page.locator('#physicalActive')).toBeVisible();
      await expect(page.locator('#physicalNotice')).toContainText('등급');
      await addGrade(page,'001-A','SELLABLE');
      await page.locator('#physicalSheets button[data-grade=""]').click();
      await page.locator('#physicalResultsTrigger').click();
      const row=page.locator('#physicalRows .physical-row');
      await row.locator('summary').click();
      await row.locator('select').selectOption('001-A');
      await row.getByRole('button',{name:'수정 저장'}).click();
      await expect(row).toContainText('001-A · × 1');
      await clickReceiptAction(page,'#physicalFinish');
      await leaveFinishedLauncher(page,{next:true,result:'1 EA'});
      await expect(page.locator('#physicalActive')).toBeHidden();
    });
  });
}

test('blind scan admission retains 64 failed writes in order and requires rescan of the refused input', async ({beam:page})=>{
  await importFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Fictional store');
  await page.getByRole('button',{name:'Fictional store',exact:true}).click();
  await page.locator('#physicalWaybill').fill(waybill);
  await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
  await addGrade(page,'001-A','SELLABLE');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    window.blockPhysical=true;
    IDBObjectStore.prototype.put=function(value,...args){
      if(window.blockPhysical&&value?.kind==='physical-return-count'&&value.events.length)
        throw new DOMException('Simulated local store capacity during queued writes','QuotaExceededError');
      return original.call(this,value,...args);
    };
    const field=document.getElementById('physicalScan');
    for(let i=0;i<65;i++){
      field.value='BULK-PROBE-'+i;
      field.form.requestSubmit();
    }
  });
  await expect(page.locator('#physicalNotice')).toContainText('기록하지 않았어요');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 0개');
  await expect(page.locator('#physicalRetry')).toBeVisible();
  await page.locator('#beamBack').click();
  await expect(page.locator('#physicalActive')).toBeVisible();
  await page.evaluate(()=>window.blockPhysical=false);
  await page.locator('#physicalRetry').click();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 64개');
  await expect(page.locator('#physicalRetry')).toBeHidden();
  await expect(page.locator('#physicalNotice')).toContainText('다시 찍어 주세요');
  await enterScan(page.locator('#physicalScan'),'BULK-PROBE-64');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 65개');
  await page.reload();
  const evidence=await page.evaluate(async waybill=>{
    const {createPhysicalCountStore,scopedPhysicalCountKey}=await import(new URL('features/returns/physical-count-store.js',document.baseURI));
    const record=await createPhysicalCountStore().read(scopedPhysicalCountKey(waybill));
    return {ids:new Set(record.events.map(event=>event.id)).size,codes:record.events.map(event=>event.code),
      grades:[...new Set(record.events.map(event=>event.grade))],units:record.events.reduce((sum,event)=>sum+event.qty,0)};
  },waybill);
  expect(evidence).toEqual({ids:65,codes:Array.from({length:65},(_,i)=>'BULK-PROBE-'+i),grades:['001-A'],units:65});
});
