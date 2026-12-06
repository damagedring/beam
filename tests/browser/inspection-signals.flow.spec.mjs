import { expect } from '@playwright/test';
import { enterScan, openReturnsFixtureOrder, returnsInspection, test } from './beam-fixture.mjs';
import { chooseReferenceFile, referenceSettings } from './reference-fixture.mjs';

test('a possible Returns mix appears in the top bar and clears on undo', async ({beam:page}, info) => {
  const item={seller:'Fictional store',sku:'A',barcode:'0012345678901',name:'Jacket',returnChannel:'b2b'};
  const raw=[
    {...item,receipt:'DEMO-001',external:'EX-01',returnTracking:'1111-2222-3333',qty:3},
    {...item,receipt:'DEMO-002',external:'EX-02',qty:2},
  ];
  await page.locator('#backup').setInputFiles({name:'fictional-mix.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
  await openReturnsFixtureOrder(page);
  const mix = page.locator('#beamNoticeSlot #returnMixNotice');
  const scanner = page.locator('#barcode');
  await expect(page.locator('#beamNoticeSlot')).not.toContainText(/수동 연결|자동 연결/);
  await expect(mix).toBeHidden();
  for (let i=0;i<3;i++) await enterScan(scanner,'0012345678901');
  await expect(mix).toBeHidden(); // The SKU exists in another ASN, but this one is not over.
  await enterScan(scanner,'0012345678901');
  await expect(mix).toBeVisible();
  await expect(mix).toHaveAttribute('data-tone','warning');
  const recent=page.locator('#scanActivity tr[data-mix-candidate]');
  await expect(recent).toHaveCount(1);
  const high='rgb(247, 252, 161)';
  const status=recent.locator('[data-cell-state=excess]');
  await expect(status).toHaveAttribute('aria-label',/다른 ASN 혼입 가능성/);
  await expect(status).toHaveCSS('background-color',high);
  await recent.locator('.sheet-name').hover();
  await expect(status).toHaveCSS('background-color',high);
  await expect(page.locator('#rows [data-results-delta=over] .results-delta')).toHaveCSS('background-color','rgb(232, 232, 232)');
  await page.screenshot({path:info.outputPath('returns-mix-recent-desktop.png')});
  await page.locator('#theme').click();
  await page.setViewportSize({width:390,height:844});
  await expect(recent).toHaveCSS('background-color',high);
  await expect(status).toHaveCSS('color','rgb(21, 21, 21)');
  await page.screenshot({path:info.outputPath('returns-mix-recent-mobile-dark.png')});
  await expect(page.locator("#returnProgressNotice")).toBeHidden();
  await expect(mix).toContainText('다른 ASN에 포함된 제품이 섞였을 수 있어요.');
  await expect(page.locator('#excess')).toHaveText('1');
  await expect(page.locator('#orderTabs [aria-current=true]')).toHaveAttribute('data-order-tab','DEMO-001');
  await page.locator('#undo').click();
  await expect(mix).toBeHidden();
  await expect(recent).toHaveCount(0);
  await expect(page.locator('#excess')).toHaveText('0');
});

test('lemon information fill and gray Returns overage triangle render in the active capsule', async ({beam:page}) => {
  await returnsInspection(page,{singleOrder:true});
  const capsule = page.locator('#orderTabs [aria-current=true]');
  const paper=page.locator('.return-active-sheet .return-scope-progress');
  const warning=paper.locator('#returnProgressMarkers button');
  const scan=page.locator('#barcode');
  await enterScan(scan,'0012345678901');
  await page.locator('#theme').click();
  await expect(page.locator('#lastScanned')).toHaveCSS('--scan-folder-paper','rgb(253 253 253)');
  const paperCorner=()=>page.locator('#lastScanned').evaluate(el=>getComputedStyle(el,'::before').borderTopRightRadius);
  expect(await paperCorner()).toBe('13px');
  const shoulder=await page.locator('#lastScanned').evaluate(el=>getComputedStyle(el,'::after').clipPath);
  expect(shoulder.match(/Q/g)).toHaveLength(3);
  await expect(page.locator('#lastScannedBarcode')).toHaveCSS('color','rgb(253, 253, 253)');
  await expect(page.locator('#lastScannedProgress')).toHaveCSS('color','rgb(22, 22, 22)');
  const band=page.locator('#lastScannedProgressGroup');
  await expect(band).toHaveCSS('background-color','rgb(247, 252, 161)');
  expect((await band.boundingBox()).height).toBeGreaterThanOrEqual(52);
  await page.locator('#theme').click();
  expect(await paperCorner()).toBe('13px');
  await expect(paper).toHaveCSS('background-image',/rgb\(247, 252, 161\)/);
  await expect(warning).toBeHidden();
  for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
  await expect(capsule.locator('.sheet-progress-percent')).toHaveText('133%');
  await expect(paper).toHaveCSS('background-image',/rgb\(232, 232, 232\)/);
  await expect(band).toHaveCSS('background-color','rgb(232, 232, 232)');
  await expect(warning).toBeVisible();
  await expect(page.locator('#returnMixNotice')).toBeHidden();
  await page.locator('#theme').click();
  await expect(paper).toHaveCSS('background-image',/rgb\(48, 48, 48\)/);
  await expect(band).toHaveCSS('background-color','rgb(48, 48, 48)');
  await page.locator('#undo').click();
  await expect(warning).toBeHidden();
});

test('phone ASN count uses the top notice slot with no spare header row',async({beam:page})=>{
 await page.setViewportSize({width:390,height:844});
 await returnsInspection(page);
 const count=page.locator('#beamNoticeSlot #asnCoverageQuantity'),heading=page.locator('#beamWorkName');
 await expect(count).toBeVisible();
 await expect(page.locator('header #asnCoverageQuantity')).toHaveCount(0);
 const header=await page.locator('body>header').boundingBox();
 expect((await heading.boundingBox()).y-header.y-header.height).toBeLessThan(16);
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(count).toContainText('정상 1');
 await page.locator('#beamBack').click();
 await expect(count).toBeHidden();
});

test('reference errors use the common red top notice in both themes',async({beam:page})=>{
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await chooseReferenceFile(page,await referenceSettings(page),{
   name:'invalid.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('not a workbook'),
  });
  const notice=page.locator('#beamNoticeStrip');
  await expect(notice).toHaveAttribute('data-scope','ui');
  await expect(notice).toHaveAttribute('data-tone','error');
  const face=notice.locator('.beam-notice-face:not(.beam-notice-next)');
  await expect(face).toHaveCSS('background-color','rgb(224, 29, 47)');
  await expect(face).toHaveCSS('color','rgb(255, 255, 255)');
 }
});
