import { expect } from '@playwright/test';
import { openScopeReceipt, enterScan, openReturnsFixtureOrder, returnsInspection, test } from './beam-fixture.mjs';
import { chooseReferenceFile, referenceSettings } from './reference-fixture.mjs';

test('a possible Returns mix appears in the top bar and clears on undo', async ({beam:page}, info) => {
  await page.setViewportSize({width:1440,height:760});
  const item={seller:'Fictional store',sku:'A',barcode:'0012345678901',name:'Jacket',returnChannel:'b2b'};
  const raw=[
    {...item,receipt:'DEMO-001',external:'EX-01',returnTracking:'1111-2222-3333',qty:3},
    {...item,receipt:'DEMO-002',external:'EX-02',qty:2},
    {...item,receipt:'DEMO-003',external:'EX-03',qty:5},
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
  const transient=page.locator('#beamNoticeStrip');
  await expect(transient).toBeHidden();
  const assertTopRail=async()=>{
   const [banner,header,action]=await Promise.all([mix.boundingBox(),page.locator('body>header').boundingBox(),
    page.locator('#reviewMixAsns').boundingBox()]);
   expect(banner.width).toBeCloseTo(page.viewportSize().width,0);
   expect(banner.y+banner.height).toBeLessThanOrEqual(header.y);
   expect(action.x+action.width).toBeLessThanOrEqual(banner.x+banner.width);
   const message=mix.locator('#returnMixHint'),box=await message.boundingBox();
   await expect(message).toHaveCSS('text-align','center');
   expect(box.x+box.width).toBeLessThanOrEqual(action.x);
   if(page.viewportSize().width>760)expect(box.x+box.width/2).toBeCloseTo(banner.x+banner.width/2,0);
  };
  await assertTopRail();
  const recent=page.locator('#scanActivity tr[data-mix-candidate]');
  await expect(recent).toHaveCount(1);
  const high='rgb(247, 252, 161)';
  const status=recent.locator('[data-cell-state=excess]');
  await expect(status).toHaveAttribute('aria-label',/다른 ASN 혼입 가능성/);
  await expect(recent).toHaveCSS('background-color',high);
  await expect(status).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await recent.locator('.sheet-name').hover();
  await expect(recent).toHaveCSS('background-color',high);
  await expect(status).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const band=page.locator('#lastScannedProgressGroup');
  const coral=await band.evaluate(el=>getComputedStyle(el).backgroundColor);
  const delta=page.locator('#rows [data-results-delta=over] td').nth(4);
  await expect(delta.locator('..')).toHaveCSS('background-color',coral);
  await expect(delta).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(delta.locator('.results-delta')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  expect(coral).not.toBe(high);
  await page.screenshot({path:info.outputPath('returns-mix-recent-desktop.png')});
  await page.locator('#theme').click();
  await page.setViewportSize({width:390,height:844});
  await assertTopRail();
  await expect(recent).toHaveCSS('background-color',high);
  await expect(status).toHaveCSS('color','rgb(21, 21, 21)');
  await page.screenshot({path:info.outputPath('returns-mix-recent-mobile-dark.png')});
  await expect(page.locator("#asnProgressBar")).toHaveAttribute("aria-valuetext", /초과 1/);
  await expect(mix).toContainText('다른 ASN에 포함된 제품이 섞였을 수 있어요.');
  await expect(mix).toContainText('A · EX-02 입고 예정 2 EA');
  await expect(mix).toContainText('A · EX-03 입고 예정 5 EA');
  await expect(page.locator('#excess')).toHaveText('1');
  await expect(page.locator('#orderTabs [aria-current=true]')).toHaveAttribute('data-order-tab','DEMO-001');
  await enterScan(scanner,'0012345678901');
  const noticeText=await mix.textContent();
  expect(noticeText.match(/EX-02 입고 예정 2 EA/g)).toHaveLength(1);
  expect(noticeText.match(/EX-03 입고 예정 5 EA/g)).toHaveLength(1);
  await page.locator('#undo').click();
  await expect(mix).toBeVisible();
  await page.locator('#undo').click();
  await expect(mix).toBeHidden();
  await expect(recent).toHaveCount(0);
  await expect(page.locator('#excess')).toHaveText('0');
});

test('lemon information fill and soft coral Returns overage triangle render in the active capsule', async ({beam:page}) => {
  await returnsInspection(page,{singleOrder:true});
  const capsule = page.locator('#orderTabs [aria-current=true]');
  const paper=page.locator('.return-active-sheet .return-scope-progress');
  const warning=paper.locator('#returnProgressMarkers button');
  const scan=page.locator('#barcode');
  await enterScan(scan,'0012345678901');
  await page.locator('#theme').click();
  await expect(page.locator('#lastScanned')).toHaveCSS('--scan-folder-paper','rgb(253 253 253)');
  const paperCorner=()=>page.locator('#lastScanned').evaluate(el=>getComputedStyle(el,'::before').borderTopRightRadius);
  expect(await paperCorner()).toBe('17px');
  const shoulder=await page.locator('#lastScanned').evaluate(el=>getComputedStyle(el,'::after').clipPath);
  expect(shoulder.match(/[QC]/g)).toHaveLength(3);
  await expect(page.locator('#lastScannedBarcode')).toHaveCSS('color','rgb(253, 253, 253)');
  await expect(page.locator('#lastScannedProgress')).toHaveCSS('color','rgb(22, 22, 22)');
  const band=page.locator('#lastScannedProgressGroup');
  await expect(band).toHaveCSS('background-color','rgb(247, 252, 161)');
  expect((await band.boundingBox()).height).toBeGreaterThanOrEqual(52);
  await page.locator('#theme').click();
  expect(await paperCorner()).toBe('17px');
  await expect(paper).toHaveCSS('background-image',/rgb\(247, 252, 161\)/);
  await expect(warning).toBeHidden();
  for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
  await expect(capsule.locator('.sheet-progress-percent')).toHaveText('133%');
  const color=()=>band.evaluate(el=>getComputedStyle(el).backgroundColor);
  const gradient=()=>paper.evaluate(el=>getComputedStyle(el).backgroundImage);
  expect(await gradient()).toContain(await color());
  expect(await color()).not.toBe('rgb(232, 232, 232)');
  await expect(warning).toBeVisible();
  await expect(page.locator('#returnMixNotice')).toBeHidden();
  await expect(page.locator('#beamNoticeStrip').locator('.beam-notice-face').first()).toContainText('실물 전량');
  await page.locator('#theme').click();
  expect(await gradient()).toContain(await color());
  expect(await color()).not.toBe('rgb(48, 48, 48)');
  await page.locator('#undo').click();
  await expect(warning).toBeHidden();
});

test('phone ASN puts progress inside the capsule while Results still shows completion',async({beam:page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await returnsInspection(page);
 const count=page.locator('#orderInfoPopover summary #returnResultsUnits'),finish=page.locator('#confirmInspection');
 await expect(page.locator('#beamNoticeSlot #returnResultsUnits')).toHaveCount(0);
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(count).toBeHidden();
 await expect(finish).toBeHidden();
 await openScopeReceipt(page);
 await expect(finish).toBeInViewport();
 await expect(count).toBeInViewport();
 await expect(count).toHaveText('1 / 5 EA');
 await page.screenshot({path:info.outputPath('returns-capsule-count-mobile.png')});
 await page.locator('#orderInfoClose').click();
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
