import { expect, devices } from '@playwright/test';
import { goBeamHome, enterScan, loadCartons, openCartons, test } from './beam-fixture.mjs';

async function touchReel(page, card, dx, dy, cancel = false) {
  await card.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await card.boundingBox();
  const start = { x: Math.round(x + width / 2), y: Math.round(y + height * .55) };
  const cdp = await page.context().newCDPSession(page);
  async function touch(type, points = []) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  }
  try {
    await touch('touchStart', [start]);
    for (const portion of [.25, .50, .75, 1]) {
      await touch('touchMove', [{ x: start.x + dx * portion, y: start.y + dy * portion }]);
    }
    await touch(cancel ? 'touchCancel' : 'touchEnd');
  } finally {
    await cdp.detach();
  }
}

async function loadDemo(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', { name: '도움말 · 예제' });
  await help.getByRole('button', { name: 'Cry Later 예제 체험' }).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();
}

test.describe('UX-24 phone folder reel', () => {
  const { viewport, userAgent, deviceScaleFactor, hasTouch, isMobile } = devices['iPhone 13'];
  test.use({ viewport, userAgent, deviceScaleFactor, hasTouch, isMobile });

  test('Returns B2B: up changes receipts, right wraps folders, one swipe commits once', async ({ beam: page }) => {
    await loadDemo(page);
    await expect(page.locator('#beamQuery')).toBeVisible();
    const card = page.locator('#beamStage .beam-receipt[data-center=true]');
    const count = card.locator('.beam-file-position');
    const initial = await card.getAttribute('data-id');
    const total = +(await count.textContent()).split('/')[1];
    expect(total).toBeGreaterThan(1);
    await expect(page.locator('#beamFolderActions')).toBeHidden();
    await expect(page.locator('#beamBrowse')).toBeHidden();
    await touchReel(page, card, 5, -74, true);
    await expect(count).toHaveText('1 / ' + total);
    await touchReel(page, card, 5, -74);
    await expect(count).toHaveText('2 / ' + total);
    await expect(card).toHaveAttribute('data-id', initial);
    await touchReel(page, card, 90, -12);
    await expect(card).not.toHaveAttribute('data-id', initial);
    await touchReel(page, card, -90, 4);
    await expect(card).toHaveAttribute('data-id', initial);
    await expect(count).toHaveText('2 / ' + total);
    await page.locator('#beamFolderReceiptOpen').press('Enter');
    await expect(page.locator('#beamFolderReceiptDialog')).toBeVisible();
  });

  test('Returns ASN reel uses the same swipe and keeps each paper face mounted',async({beam:page})=>{
    const raw=Array.from({length:4},(_,i)=>({receipt:'IN-'+i,external:'EX-'+i,seller:'Fictional store',
      returnChannel:'b2b',barcode:'0012345678901',sku:'SKU-A',name:'Jacket',qty:3}));
    await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
    const query=page.locator('#beamQuery');
    await enterScan(query,'Fictional store');
    await page.locator('#beamStart').click();
    await expect(page.locator('#beamSearch')).toHaveAttribute('data-pick-phase','asn');
    const active=page.locator('#beamStage .beam-receipt[data-center=true]');
    const first=await active.getAttribute('data-id');
    await active.locator('.beam-paper-ticket').evaluate(el=>el.dataset.fixtureMarker='same-paper');
    await touchReel(page,active,-85,2);
    await expect(active).not.toHaveAttribute('data-id',first);
    await expect(page.locator(`#beamStage [data-id="${first}"] .beam-paper-ticket`)).toHaveAttribute('data-fixture-marker','same-paper');
    const current=await active.getAttribute('data-id');
    await touchReel(page,active,0,-65);
    await expect(active).toHaveAttribute('data-id',current);
    await touchReel(page,active,85,-2);
    await expect(active).toHaveAttribute('data-id',first);
    await expect(active.locator('.beam-paper-ticket')).toHaveAttribute('data-fixture-marker','same-paper');
  });

  test('Returns keeps the existing expand affordance available to touch', async ({ beam: page }) => {
    await loadDemo(page);
    const center=page.locator('#beamStage .beam-receipt[data-center=true]');
    const side=page.locator('#beamStage .beam-receipt[data-distance="1"]').first();
    await expect(center.locator('.beam-file-caption strong')).toBeVisible();
    await expect(side.locator('.beam-file-caption')).toBeHidden();
    await expect(side.locator('.beam-file-paper .beam-paper-ref')).toBeVisible();
    await page.locator('#beamFolderReceiptOpen').tap();
    const dialog=page.locator('#beamFolderReceiptDialog');
    const title=page.locator('#beamFolderReceiptTitle');
    const first=await title.textContent(),folder=await page.locator('#beamFolderReceiptStore').textContent();
    await expect(dialog).toBeVisible();
    await touchReel(page,page.locator('#beamFolderReceiptScroll'),-90,2,true);
    await expect(title).toHaveText(first);
    await touchReel(page,page.locator('#beamFolderReceiptScroll'),-90,2);
    await expect(title).not.toHaveText(first);
    await expect(page.locator('#beamFolderReceiptStore')).toHaveText(folder);
    await expect(dialog.locator('.outbound-carton')).toHaveCount(0);
    await dialog.getByRole('button',{name:'닫기'}).press('Enter');
    await expect(center.locator('.beam-file-position')).toHaveText(/^2 \/ /);
    await expect(page.locator('#beamFolderReceiptOpen')).toBeFocused();
  });

  test('inspection store info reuses the swipeable receipt and does not change the active ASN',async({beam:page})=>{
    const raw=[
      ['A','East','0100-2345-6789'],['B','East','0200-2345-6789'],['C','West','0300-2345-6789'],
    ].map(([id,address,returnTracking])=>({receipt:'IN-'+id,external:'EX-'+id,seller:'Fictional store',
      company:'Demo',address,returnTracking,returnChannel:'b2b',barcode:'0012345678901',sku:'SKU-A',name:'Jacket',qty:3}));
    await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
    await enterScan(page.locator('#beamQuery'),'0100-2345-6789');
    await enterScan(page.locator('#barcode'),'0012345678901');
    const launcher=page.locator('#receiptToggle'),dialog=page.locator('#beamFolderReceiptDialog'),title=dialog.locator('h2');
    await expect(launcher).toHaveAttribute('aria-haspopup','dialog');
    await launcher.tap();
    await expect(dialog).toBeVisible();
    await expect(title).toHaveText('EX-A');
    const close=dialog.getByRole('button',{name:'닫기'});
    for(const width of [390,900]){
      await page.setViewportSize({width,height:844});
      const box=await close.boundingBox();
      expect(box).toMatchObject({width:44,height:44});
      expect(await close.evaluate(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(22);
    }
    await page.setViewportSize({width:390,height:844});
    await expect(dialog.locator('#beamFolderReceiptPosition')).toHaveText('1 / 2');
    await expect(dialog.locator('#beamFolderReceiptMeta')).toContainText('IN-A');
    await dialog.locator('#beamFolderReceiptNext').tap();
    await expect(title).toHaveText('EX-B');
    await expect(dialog.locator('#beamFolderReceiptMeta')).toContainText('0200-2345-6789');
    await expect(dialog.locator('#returnOriginalFolder')).toHaveAttribute('data-return-receipt','IN-B');
    await touchReel(page,dialog.locator('#beamFolderReceiptScroll'),-90,2);
    await expect(title).toHaveText('EX-A');
    await dialog.getByRole('button',{name:'닫기'}).press('Enter');
    await expect(launcher).toBeFocused();
    await expect(page.locator('#orderTabs [aria-current=true] .order-key')).toHaveText('EX-A');
    await expect(page.locator('#scanActivitySection [data-cell-state]')).toHaveCount(1);
  });

  test('Returns B2C: single-receipt folders cycle without vertical swipes opening the order', async ({ beam: page }) => {
    await loadDemo(page);
    await page.getByRole('button', { name: 'B2C', exact: true }).click();
    const query=page.locator('#beamQuery');
    await query.fill('임민서 (데모)');
    await expect(page.locator('#beamSearchStatus')).toHaveText('검색 결과 2건');
    await query.blur();
    const card=page.locator('#beamStage .beam-receipt[data-center=true]');
    await expect(card.locator('.beam-file-position')).toHaveText('1 / 1');
    const initial=await card.getAttribute('data-id');
    await touchReel(page,card,2,-75);
    await expect(card).toHaveAttribute('data-id',initial);
    await expect(page.locator('#beamSearch')).toHaveAttribute('data-pick-phase','search');
    await touchReel(page,card,-85,3);
    await expect(card).not.toHaveAttribute('data-id',initial);
    await page.locator('#beamFolderReceiptOpen').press('Enter');
    const dialog=page.locator('#beamFolderReceiptDialog'),title=page.locator('#beamFolderReceiptTitle');
    const selected=await title.textContent();
    await expect(dialog).toBeVisible();
    await expect(page.locator('#beamFolderReceiptNav')).toBeHidden();
    await touchReel(page,page.locator('#beamFolderReceiptScroll'),-85,1);
    await expect(title).toHaveText(selected);
  });

  test('Outbound opens the detachable flyer only when a store is selected', async ({ beam: page }) => {
    await loadDemo(page);
    await goBeamHome(page);
    await openCartons(page, 'Outbound');
    const host=page.locator('#outboundReceiptHost');
    const card=host.locator('.outbound-reel-card[data-center=true]');
    const count=card.locator('.beam-file-position');
    await expect(card).toBeVisible();
    const start=await card.getAttribute('data-folder-index');
    await expect(host.locator(':scope > .outbound-reel-tools .outbound-nav-arrow').first()).toBeHidden();
    await touchReel(page,card,96,3);
    await expect(card).not.toHaveAttribute('data-folder-index',start);
    await touchReel(page,card,-96,3);
    await expect(card).toHaveAttribute('data-folder-index',start);
    const total=+(await count.textContent()).split('/')[1];
    expect(total).toBeGreaterThan(1);
    await touchReel(page,card,2,-80);
    await expect(count).toHaveText('2 / '+total);
    await expect(host.locator('.outbound-carton')).toHaveCount(0);
    await expect(card).toHaveAccessibleName(/2 \/ /);
    await card.tap();
    const dialog=host.locator('.outbound-ticket-dialog');
    const paper=dialog.locator('.outbound-paper .beam-paper-top');
    await expect(dialog).toBeVisible();
    await expect(host.locator('dialog:modal')).toHaveCount(1);
    await expect(dialog).toHaveClass(/beam-long-receipt-dialog/);
    await expect(dialog).toHaveCSS('background-color','rgb(255, 255, 255)');
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await expect(await dialog.locator('.outbound-carton-sheet').boundingBox()).not.toBeNull();
    const title=dialog.getByRole('heading'),id=await title.textContent();
    const stubs=dialog.locator('.outbound-carton');
    await expect(stubs.first()).toBeVisible();
    await touchReel(page,paper,-88,0);
    await expect(title).not.toHaveText(id);
    await expect(dialog.locator('.outbound-reel-position')).toHaveText('3 / '+total);
    await expect(stubs.first()).toBeVisible();
    await dialog.getByRole('button',{name:'닫기'}).press('Enter');
    await expect(card).toBeVisible();
    await expect(count).toHaveText('3 / '+total);
    await card.tap();
    await stubs.first().tap();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#cartonScan')).toBeVisible();
  });

  test('Inventory mobile: multi-match paper opens exact tear-off carton choices, not whole Location', async ({ beam: page },info) => {
    await loadCartons(page, 'Inventory');
    const location=page.locator('#cartonQuery'),label=page.locator('#cartonBoxQuery');
    const host=page.locator('#outboundReceiptHost'),card=host.locator('.outbound-reel-card[data-center=true]');
    await expect(label).toBeHidden();
    await expect(card).toHaveAccessibleName(/LOC-1.*Location 전체/);
    await location.fill('LOC-1');
    await location.press('Enter');
    await expect(label).toBeFocused();
    await expect(card).toBeHidden();
    await label.fill('BOX-');
    await label.press('Enter');
    await expect(card).toHaveAccessibleName(/LOC-1.*일치하는 박스 2개/);
    await expect(card).toContainText('5 EA');
    await expect(host.locator('.outbound-activate')).toHaveText('검수할 박스 선택');
    await touchReel(page,card,0,-86);
    await expect(card).toHaveAccessibleName(/LOC-1.*일치하는 박스 2개/);
    await expect(page.locator('#cartonInspection')).toBeHidden();
    await card.tap();
    const dialog=host.locator('.outbound-ticket-dialog'),stubs=dialog.locator('.outbound-carton');
    await expect(dialog).toBeVisible();
    await expect(stubs).toHaveCount(2);
    await expect(stubs.first()).toBeFocused();
    await expect(stubs.nth(0)).toHaveAccessibleName(/BOX-1.*3 EA/);
    await expect(stubs.nth(1)).toHaveAccessibleName(/BOX-2.*2 EA/);
    await page.screenshot({path:info.outputPath('partial-inventory-carton-chooser.png')});
    await stubs.nth(1).tap();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#cartonCurrent')).toHaveText('BOX-2');
    await expect(page.locator('#cartonCount')).toContainText('0 / 2');
  });
});

test('UX-24 desktop retains arrows and does not wrap the Returns folder with keyboard', async ({ beam: page }) => {
  await loadDemo(page);
  const card=page.locator('#beamStage .beam-receipt[data-center=true]');
  await expect(page.locator('#beamPrev')).toBeVisible();
  await expect(page.locator('#beamPrev')).toBeDisabled();
  const start=await card.getAttribute('data-id');
  await card.press('ArrowLeft');
  await expect(card).toHaveAttribute('data-id',start);
  await page.locator('#beamNext').click();
  await expect(card).not.toHaveAttribute('data-id',start);
});

test('Returns desktop keeps nearby store papers visible and brings recycled receipts from behind', async ({ beam: page }, info) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1560,height:900});
  await loadDemo(page);
  const stage=page.locator('#beamStage');
  const side=stage.locator('[data-ribbon-slot="1"]');
  await expect(side.locator('.beam-file-paper .beam-paper-party')).toBeVisible();
  await expect(side.locator('.beam-file-paper .beam-paper-ref')).toContainText('CL-RET-');
  await page.screenshot({path:info.outputPath('neighboring-store-paper.png')});

  await enterScan(page.locator('#beamQuery'),'Cry Later 대구 동성로');
  await page.locator('#beamStart').click();
  await expect(page.locator('#beamSearch')).toHaveAttribute('data-pick-phase','asn');
  for(const [key,side] of [['ArrowRight',2],['ArrowLeft',-2]]){
    const recycled=stage.locator(`[data-ribbon-slot="${-side}"]`);
    const id=await recycled.getAttribute('data-id');
    expect(id).toBeTruthy();
    const depth=await stage.evaluate((el,{key,id})=>{
      el.querySelector('[data-center="true"]').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      const card=[...el.querySelectorAll('[data-id]')].find(node=>node.dataset.id===id);
      getComputedStyle(card).transform;
      const transition=card.getAnimations().find(effect=>effect.id==='beam-reel-entry');
      const frames=transition?.effect.getKeyframes()||[];
      const z=frame=>new DOMMatrixReadOnly(frame.transform).m43;
      return {slot:card.dataset.ribbonSlot,start:frames[0]?z(frames[0]):null,end:frames[1]?z(frames[1]):null};
    },{key,id});
    expect(depth.slot).toBe(String(side));
    expect(depth.start).not.toBeNull();
    expect(depth.end-depth.start).toBeGreaterThan(60);
    await stage.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
  }
});
