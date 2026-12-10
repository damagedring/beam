import { expect } from '@playwright/test';
import { test, returnsInspection, loadCartons, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.describe('inspection context on touch', () => {
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 test('shows the store and order scope before opening the detail and swipes live order comparisons', async ({beam:page},info)=>{
  await returnsInspection(page);
  await expect(page.locator('#beamContextToggle')).toBeHidden();
  await expect(page.locator('#beamWorkName')).toBeVisible();
  const scope=page.locator('.inspection-party-pair #orderTabs [aria-current=true]');
  await expect(scope).toBeVisible();
  await scope.tap();
  await expect(page.locator('#orderInfoPopover')).toBeVisible();
  await page.locator('#orderInfoClose').tap();
  await expect(scope).toBeFocused();
  await enterScan(page.locator('#barcode'),'0012345678901');
  const deck=page.locator('#beamTerminal .inspection-ledger-deck');
  const recent=deck.locator('#scanActivitySection'), result=deck.locator('#results');
  await expect(deck.locator(':scope > .inspection-glass-ledger')).toHaveCount(2);
  await expect(deck).toHaveCSS('scroll-snap-type','x mandatory');
  await expect(recent).toHaveCSS('scroll-snap-align','start');
  const tabs=page.locator('#beamTerminal .inspection-results-tabs');
  const recentTab=tabs.getByRole('button',{name:'최근 입력'}),resultsTab=tabs.getByRole('button',{name:'Results'});
  await expect(recentTab).toHaveAttribute('aria-pressed','true');
  expect((await resultsTab.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const deckWidth=await deck.evaluate(el=>el.clientWidth);
  for(const card of await deck.locator(':scope > .inspection-glass-ledger').all()){
   expect(Math.abs((await card.boundingBox()).width-deckWidth)).toBeLessThanOrEqual(1);
  }
  await expect(recent.locator('.sheet-row').first()).toHaveCSS('display','grid');
  await expect(result.locator('tbody tr')).toHaveCount(2);
  await expect(result.locator('tbody tr').first()).toHaveCSS('scroll-snap-align','none');
  await deck.scrollIntoViewIfNeeded();
  const touch=await page.context().newCDPSession(page);
  const swipe=async(from,direction)=>{
   const bounds=await deck.boundingBox();
   return touch.send('Input.synthesizeScrollGesture',{
    x:Math.round(bounds.x+from*bounds.width),y:Math.round(bounds.y+64),xDistance:direction*Math.round(bounds.width*.68),
    yDistance:0,gestureSourceType:'touch',speed:500,preventFling:true,
   });
  };
  await page.screenshot({path:info.outputPath('recent-ledger.png')});
  await swipe(.8,-1);
  await expect.poll(()=>deck.evaluate(element=>element.scrollLeft)).toBeGreaterThan(200);
  await expect(resultsTab).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>{
   const card=await deck.locator('.inspection-results-card').boundingBox(),frame=await deck.boundingBox();
   return Math.abs(card.x-frame.x);
  }).toBeLessThanOrEqual(1);
  await expect(result.locator('[data-comparison-label=실물]').first()).toHaveText('1');
  await expect.poll(()=>result.locator('.comparison-ledger').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await page.screenshot({path:info.outputPath('comparison-ledger.png')});
  const filter=result.locator('#filter'), summary=result.locator(':scope > summary');
  await expect(filter).toBeInViewport();
  await expect(filter).toHaveCSS('border-radius','999px');
  const [headRect,filterRect]=await Promise.all([summary.boundingBox(),filter.boundingBox()]);
  expect(Math.abs(headRect.y+headRect.height/2-filterRect.y-filterRect.height/2)).toBeLessThan(6);
  await filter.selectOption('ok');
  await expect(result).toHaveAttribute('open','');
  await expect(result.locator('[data-comparison-label=실물]')).toHaveCount(0);
  await filter.selectOption('all');
  await expect(result.locator('[data-comparison-label=실물]')).toHaveCount(2);
  await swipe(.2,1);
  await expect.poll(()=>deck.evaluate(el=>el.scrollLeft)).toBe(0);
  await expect(recentTab).toHaveAttribute('aria-pressed','true');
  await expect(recent.locator('.sheet-row')).toHaveCount(1);
  await resultsTab.tap();
  await expect(resultsTab).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>{
   const footer=await deck.locator('.inspection-results-actions').boundingBox(), dock=await page.locator('#scanform').boundingBox();
   return footer.y+footer.height<=dock.y;
  }).toBe(true);
  await expect(result.locator('[data-comparison-label=실물]').first()).toHaveText('1');
  await expect(page.locator('#barcode')).toHaveCSS('border-radius','999px');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 });
 test('opens outbound order totals without hiding the current store or changing box scan counts',async({beam:page})=>{
  await loadCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const nav=page.locator('#beamContextToggle');
  await expect(page.locator('#cartonInspectionTitle')).toBeVisible();
  await expect(page.locator('.inspection-party-pair #cartonScopeCapsule')).toBeVisible();
  await nav.tap();
  await expect(page.locator('#outboundOrderQuantity')).toBeVisible();
  await nav.press('Escape');
  await expect(nav).toBeFocused();
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await expect(page.locator('#cartonLastItem')).toBeVisible();
  await expect(page.locator('#cartonWorkspace')).toHaveAttribute('data-stage','inspection');
 });
});

test('desktop ASN capsule previews the active order while leaving store information separate',async({beam:page})=>{
 await returnsInspection(page);
 const trigger=page.locator('#activeOrderInfo'),pane=page.locator('#orderInfoPopover');
 await expect(trigger.locator('.scope-info-glyph use')).toHaveAttribute('href','#beam-glyph-info');
 expect((await trigger.boundingBox()).width).toBeGreaterThan(64);
 await expect(page.locator('#receiptToggle')).toBeVisible();
 await trigger.hover();
 await expect(pane).toBeVisible();
 await expect(pane).toHaveAttribute('data-preview','true');
 const veil=pane.locator('xpath=following-sibling::*[1]');
 const blur='blur(8px) saturate(0.72)';
 await expect(veil).toHaveCSS('backdrop-filter',blur);
 await expect(page.locator('#returnResultsUnits')).toBeVisible();
 await expect(page.locator('#results #returnResultsUnits')).toHaveCount(0);
 await expect(page.locator('#orderInfoTitle')).toHaveText('EX-01');
 await page.locator('#beamWorkName').hover();await expect(pane).toBeHidden();
 await trigger.click();await expect(pane).toBeVisible();
 await expect(pane).toHaveAttribute('data-preview','false');
 await expect(veil).toHaveCSS('backdrop-filter',blur);
 await expect(page.locator('#orderInfoClose')).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(trigger).toBeFocused();await expect(pane).toBeHidden();
});
test('desktop carton capsule previews box-only totals, independently of the order header',async({beam:page})=>{
 await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');
 const capsule=page.locator('#cartonScopeCapsule'),pane=page.locator('#outboundScopePopover');
 const orderContext=page.locator('#beamContextToggle'),bridge=page.locator('.beam-context-join');
 await expect(bridge.locator('use')).toHaveAttribute('href','#beam-nav-context-bridge');
 const [back,context,join]=await Promise.all([page.locator('#cartonBack').boundingBox(),orderContext.boundingBox(),bridge.boundingBox()]);
 expect(join.x+join.width/2).toBeCloseTo((back.x+back.width+context.x)/2,0);
 expect(join.y).toBeCloseTo(context.y,0);
 expect(join.height).toBeCloseTo(context.height,0);
 await expect(capsule.locator('.scope-info-glyph use')).toHaveAttribute('href','#beam-glyph-info');
 await capsule.hover();await expect(pane).toBeVisible();
 await expect(page.locator('#outboundScopeTitle')).toHaveText('BOX-1');
 const veil=pane.locator('xpath=following-sibling::*[1]');
 await expect(veil).toHaveCSS('backdrop-filter','blur(8px) saturate(0.72)');
 await expect(page.locator('#outboundScopeResultsUnits')).toBeVisible();
 await expect(page.locator('#cartonResultsUnits')).toBeHidden();
 await expect(page.locator('#outboundScopeQuantity')).toContainText('전체 예정 3 EA');
 await expect(page.locator('#beamContextPanel')).toBeHidden();
 await page.locator('#cartonInspectionTitle').hover();await expect(pane).toBeHidden();
 await capsule.click();
 await expect(pane).toHaveAttribute('data-preview','false');
 await expect(veil).toHaveCSS('backdrop-filter','blur(8px) saturate(0.72)');
 await page.keyboard.press('Escape');
 await expect(veil).toBeHidden();
});
test.describe('tap the full scope capsule',()=>{
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 test('Returns pins order info and returns focus',async({beam:page})=>{
  await returnsInspection(page);
  await page.locator('#activeOrderInfo .order-key').tap();
  await expect(page.locator('#orderInfoPopover')).toHaveAttribute('data-preview','false');
  await expect(page.locator('#orderInfoPopover + .order-info-veil')).toHaveCSS('backdrop-filter','blur(8px) saturate(0.72)');
  await page.locator('#orderInfoClose').tap();
  await expect(page.locator('#activeOrderInfo')).toBeFocused();
 });
 test('Outbound taps the carton label without accidentally opening order details',async({beam:page})=>{
  await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');
  const info=page.locator('#outboundScopeInfo');
  await expect(info).toHaveCSS('background-image','none');
  await expect(info).toHaveCSS('backdrop-filter','none');
  const {width,height}=await info.boundingBox();
  expect(width).toBeGreaterThanOrEqual(44);
  expect(height).toBeGreaterThanOrEqual(44);
  await page.locator('#cartonCurrent').tap();
  const pane=page.locator('#outboundScopePopover');
  await expect(pane).toHaveAttribute('data-preview','false');
  await expect(page.locator('#beamContextPanel')).toBeHidden();
  await page.locator('#outboundScopeClose').tap();
  await expect(pane).toBeHidden();
  await expect(page.locator('#outboundScopeInfo')).toBeFocused();
 });
});

test('ledger controls collapse, expand, and preserve the inspected totals', async ({beam:page})=>{
 await returnsInspection(page);
 await page.setViewportSize({width:390,height:844});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const recent=page.locator('#scanActivityViewport'),fold=page.locator('#activityMinimize');
 await fold.click();await expect(recent).toBeHidden();
 await expect(fold).toHaveAttribute('aria-expanded','false');
 await fold.click();await expect(recent.locator('.sheet-row')).toHaveCount(1);
 await page.locator('#activityExpand').click();
 await expect(page.locator('#activityDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.locator('#activityExpand')).toBeFocused();
 const reset=page.locator('#reset'),depth=page.locator('#beamBack span[lang=en]');
 expect((await reset.boundingBox()).x).toBeCloseTo((await depth.boundingBox()).x,0);
 await expect(page.locator('#asnCoverageQuantity')).toContainText('정상 1');
});

test('outbound comparison folds independently of recent history', async ({beam:page})=>{
 await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 const comparison=page.locator('#cartonComparisonTitle');
 await comparison.press('Space');await expect(page.locator('#cartonRows')).toBeHidden();
 await expect(page.locator('#cartonHistory .sheet-row')).toHaveCount(1);
 await comparison.press('Space');
 await expect(page.locator('#cartonRows [data-comparison-label=실물]').first()).toHaveText('1');
});

for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
 test.describe('Results at '+viewport.width,()=>{
  test.use({viewport,isMobile:viewport.width<700,hasTouch:viewport.width<700});
  test('keeps completion and share above the dock while the long comparison scrolls',async({beam:page},info)=>{
   const raw=Array.from({length:30},(_,i)=>({receipt:'TEST-1',external:'REF-1',seller:'Fictional store',returnTracking:'1111-2222-3333',
    barcode:'001234567'+String(i).padStart(4,'0'),sku:'ITEM-'+i,name:'Field jacket '+String(i).padStart(2,'0'),brand:'Sample Label',qty:3}));
   await page.locator('#backup').setInputFiles({name:'results.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[],receipt:'TEST-1'}))});
   await expect(page.locator('#barcode')).toBeEnabled();
   for(let i=0;i<4;i++)await enterScan(page.locator('#barcode'),raw[0].barcode);
   const folder=page.locator('#lastScanned');
   const titleBlock=folder.locator('.scan-product-identity');
   expect((await titleBlock.boundingBox()).height).toBeGreaterThanOrEqual(36);
   for (const id of ['#lastScannedSku','#lastScannedBarcode']) {
    const logo=folder.locator(id);
    await expect(logo).toHaveCSS('border-radius','0px');
    await expect(logo).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
   }
   await expect(folder.locator('#lastScannedSku')).toHaveText('ITEM-0');
   await expect(folder.locator('#lastScannedBarcode')).toHaveText(raw[0].barcode);
   await expect(folder.locator('#lastScannedSku')).toHaveAttribute('title','SKU: ITEM-0');
   await expect(page.locator('#activityExpand')).toHaveCSS('border-radius','999px');
   const card=page.locator('#beamTerminal .inspection-results-card');
   const list=card.locator('.inspection-results-scroll'), finish=card.locator('#confirmInspection'),share=card.locator('#asnShare');
   if(viewport.width<700)await page.locator('#beamTerminal .inspection-results-tabs').getByRole('button',{name:'Results'}).click();
   await expect(list.locator('tbody tr')).toHaveCount(30);
   for(const scope of [list,page.locator('#scanActivity')]){
    const identity=scope.locator('.inspection-product-identity').first();
    const meta=identity.locator('.inspection-product-meta'), title=identity.locator('.product-name-inline');
    await expect(meta).toContainText('Sample Label');
    await expect(meta).toContainText('ITEM-0');
    await expect(meta).toContainText(raw[0].barcode);
    await expect(meta.locator('.inspection-product-code')).toHaveCount(2);
    await expect(meta.locator('.inspection-product-code').first()).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    expect((await meta.boundingBox()).y).toBeLessThan((await title.boundingBox()).y);
   }
   const excess=list.locator('tbody [data-results-delta=over]').first();
   await expect(excess.locator('td').nth(4)).toHaveText('+1');
   await expect(excess.locator('.comparison-status')).toHaveText('초과');
   await expect(excess.locator('.comparison-status')).toBeVisible();
   await expect(page.locator('#beamTerminal .inspection-results-card .inspection-results-body')).toHaveCSS('border-bottom-left-radius','0px');
   await expect(page.locator('#beamTerminal .inspection-results-card .inspection-results-actions')).toHaveCSS('border-bottom-left-radius','0px');
   await expect(finish).toBeInViewport();
   await expect(share).toBeInViewport();
   const before=await finish.boundingBox(),dock=await page.locator('#scanform').boundingBox();
   expect(before.y+before.height).toBeLessThan(dock.y);
   await expect.poll(()=>list.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(150);
   await list.evaluate(el=>{el.scrollTop=el.scrollHeight});
   expect(await finish.boundingBox()).toEqual(before);
   await share.click();
   await expect(page.locator('#asnShareDialog')).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(share).toBeFocused();
   await page.screenshot({path:info.outputPath('results-'+viewport.width+'.png')});
  });
 });
}

for(const width of [390,1440]){
 test.describe('Returns sticky navigation at '+width,()=>{
  test.use({viewport:{width,height:480},hasTouch:width===390,isMobile:width===390});
  test('keeps back, settings and scan in reach without a duplicate details button',async({beam:page},info)=>{
   await returnsInspection(page);
   const header=page.locator('body>header'), back=header.locator('#beamBack'), tools=header.locator('#fileMenuButton');
   const field=page.locator('#barcode');
   await expect(header.locator('#beamContextToggle')).toBeHidden();
   for(let n=0;n<5;n++)await enterScan(field,'0012345678901');
   await expect(header).toHaveCSS('position','sticky');
   await page.evaluate(()=>window.scrollTo({top:document.scrollingElement.scrollHeight,behavior:'instant'}));
   expect(await page.evaluate(()=>window.scrollY)).toBeGreaterThan(15);
   const [bar,scan]=await Promise.all([header.boundingBox(),field.boundingBox()]);
   expect(Math.abs(bar.y)).toBeLessThanOrEqual(1);
   expect(bar.y+bar.height).toBeLessThan(scan.y);
   await expect(back).toBeInViewport({ratio:1});
   await expect(tools).toBeInViewport({ratio:1});
   await expect(field).toBeInViewport({ratio:1});
   await page.screenshot({path:info.outputPath('sticky-returns-'+width+'.png'),animations:'disabled'});
  });
 });
}
