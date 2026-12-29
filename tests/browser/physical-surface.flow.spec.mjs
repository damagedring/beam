import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { expect } from '@playwright/test';
import { clickReceiptAction, goBeamHome, enterScan, loadReturnsFixture, test } from './beam-fixture.mjs';

test('blind Returns uses the shared sheet composition without an ASN target', async ({beam:page}, info) => {
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();
  const active=page.locator('#physicalActive'), field=active.locator('#physicalScan');
  const sheet=active.locator('#physicalCountSheet');
  const identity=active.locator('.physical-waybill-header');
  await expect(identity.getByRole('heading')).toHaveText('가상 거래처');
  await expect(identity.locator('#physicalWaybillName')).toHaveText('00001234567890');
  await expect(identity.locator('.inspection-waybill')).toBeVisible();
  await expect(identity.locator('#physicalReviewStatus')).toBeHidden();
  await expect(sheet.locator('progress')).toHaveCount(0);
  await expect(page.locator('.inspection-results-progress #physicalTotal')).toHaveText('실물 0개');
  for (let i=0;i<5;i++) {
    await enterScan(field,'ITEM-REVIEW-'+i);
    await expect(page.locator('.inspection-results-progress #physicalTotal')).toHaveText('실물 '+(i+1)+'개');
  }
  await expect(sheet.locator('#physicalLastQuantity')).toHaveText('1 EA');
  await enterScan(field,'ITEM-REVIEW-4');
  await expect(sheet.locator('#physicalLastQuantity')).toHaveText('2 EA');
  await expect(page.locator('.inspection-results-progress #physicalTotal')).toHaveText('실물 6개');
  await expect(identity.locator('#physicalReviewStatus')).toContainText('6');
  const pinned=sheet.getByRole('region',{name:'고정된 스캔',exact:true});
  const ordinals=pinned.locator('button[data-scan-ordinal]');
  const rows=pinned.locator('tr[data-sequence-row]');
  await expect(sheet.locator('#physicalRecent tr')).toHaveCount(0);
  for(const pageNumber of [0,1]){
    await expect(ordinals).toHaveText(Array.from({length:3},(_,i)=>String(i+1+pageNumber*3)));
    await expect(rows.locator('.sheet-status')).toHaveText(Array(3).fill('?'));
    for (let index=0;index<3;index++){
      const row=rows.nth(index),ordinal=pageNumber*3+index+1,code='ITEM-REVIEW-'+Math.min(4,ordinal-1);
      await expect(row).toContainText(code);
      await expect(ordinals.nth(index)).toHaveAttribute('aria-controls',await row.getAttribute('id'));
      await expect(row.locator('time')).toHaveAttribute('datetime',/T/);
    }
    await pinned.getByRole('button',{name:pageNumber?'이전 고정 스캔':'다음 고정 스캔'}).click();
  }
  await expect(active.locator('#physicalDockStatus')).not.toContainText('기록했어요');
  await expect(sheet.locator('#physicalFinish')).toBeInViewport();
  for (const [name,width,height,theme] of [['desktop',1440,900,'light'],['narrow',390,844,'dark']]) {
    await page.setViewportSize({width,height});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    const dock=active.locator('.physical-dock-zone');
    const form=dock.locator('form'), submit=dock.locator('#physicalScanSubmit'), undo=dock.locator('#physicalUndo');
    await expect(dock).toHaveCSS('position','fixed');
    await expect(form).toHaveCSS('display','grid');
    const fieldBox=await field.boundingBox(), submitBox=await submit.boundingBox(), undoBox=await undo.boundingBox();
    expect(fieldBox.y).toBeCloseTo(submitBox.y,0);
    expect(submitBox.y).toBeCloseTo(undoBox.y,0);
    expect(undoBox.x+undoBox.width).toBeLessThan(width);
    expect(fieldBox.y+fieldBox.height).toBeLessThan(height);
    const deck=sheet.locator('.inspection-ledger-deck');
    await expect(deck.locator('#physicalRecentPanel')).toBeInViewport();
    await page.mouse.move(1,1);
    await expect(sheet.locator('#physicalResultsPopover')).toBeHidden();
    const table=sheet.locator('#physicalRecentLedger');
    const ledger=sheet.locator('#physicalRecentViewport');
    expect((await table.boundingBox()).width).toBeLessThanOrEqual((await ledger.boundingBox()).width+1);
    await sheet.locator('#physicalResultsTrigger').click();
    const pane=sheet.locator('#physicalResultsPopover');
    await expect(pane).toHaveAttribute('data-preview','false');
    const box=await pane.boundingBox();
    expect(box.x+box.width/2).toBeCloseTo(width/2,0);
    expect(box.y+box.height/2).toBeCloseTo(height/2,0);
    await page.keyboard.press('Escape');
    await expect(pane).toBeHidden();
    expect(await active.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await active.evaluate(el=>el.clientWidth));
    const screenshot=info.outputPath('blind-'+name+'.png');
    await page.screenshot({path:screenshot,animations:'disabled'});
    await info.attach('blind-'+name,{path:screenshot,contentType:'image/png'});
  }
});

test.describe('blind Returns ledger on touch',()=>{
 test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 test('opens a centered receipt and keeps the count and scan dock stable',async({beam:page})=>{
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').tap();
  await page.locator('#physicalReturnsChoose').tap();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).tap();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').tap();
  const active=page.locator('#physicalActive');
  const deck=active.locator('.inspection-ledger-deck'),scan=active.locator('#physicalScan');
  await enterScan(scan,'0012345678901');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
  await deck.scrollIntoViewIfNeeded();
  const before=await scan.boundingBox();
  const trigger=active.locator('#physicalResultsTrigger'),pane=active.locator('#physicalResultsPopover');
  await expect(pane).toBeHidden();
  await trigger.tap();
  await expect(pane).toHaveAttribute('data-preview','false');
  await expect(active.locator('#physicalRows .physical-row')).toHaveCount(1);
  await expect(active.locator('#physicalRows .product-name-inline')).toBeVisible();
  await active.locator('#physicalResultsClose').tap();
  await expect(pane).toBeHidden();
  await expect(active.locator('#physicalRecent .sheet-row')).toHaveCount(1);
  expect((await scan.boundingBox()).y).toBeCloseTo(before.y,0);
  await expect(active.getByRole('button',{name:'최근 입력 사이드바 열기'})).toHaveCount(0);
 });
});

test('work folder keeps a visible keyboard focus and returns it to the launcher', async ({beam:page}, info) => {
  const launcher=page.locator('#beamWorkFolder');
  await launcher.focus();
  await page.keyboard.press('Enter');
  const dialog=page.locator('#workFolderDialog'), heading=dialog.getByRole('heading');
  await expect(dialog).toBeVisible();
  await expect(heading).toBeFocused();
  await page.keyboard.press('Tab');
  const close=dialog.getByRole('button',{name:'홈으로 돌아가기',exact:true});
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style','solid');
  await expect(close).toHaveCSS('outline-width','2px');
  await page.keyboard.press('Tab');
  const search=dialog.getByRole('textbox',{name:'폴더 이름으로 검색'});
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS('outline-style','solid');
  await expect(search).toHaveCSS('outline-width','2px');
  const screenshot=info.outputPath('work-folder-focus.png');
  await page.screenshot({path:screenshot,animations:'disabled'});
  await info.attach('work-folder-focus',{path:screenshot,contentType:'image/png'});
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(launcher).toBeFocused();
});

test('home folder mouse hover previews without leaving Home; click enters the folder screen',async({beam:page},info)=>{
  const launcher=page.locator('#beamWorkFolder'), home=page.locator('#beamHome');
  const panel=page.locator('#workFolderDialog'), screen=page.locator('#workFolderScreen');
  await page.locator('#beamCommandBrowse').focus();
  await launcher.hover();
  await expect(panel).toHaveAttribute('data-surface','preview');
  await expect(panel.getByRole('textbox',{name:'폴더 이름으로 검색'})).toBeVisible();
  const buttonBox=await launcher.boundingBox(),previewBox=await panel.boundingBox();
  const gap=Math.max(previewBox.y-buttonBox.y-buttonBox.height,buttonBox.y-previewBox.y-previewBox.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(8);
  await page.mouse.move(buttonBox.x+buttonBox.width/2,previewBox.y+previewBox.height/2);
  expect(await panel.evaluate(el=>el.matches(':hover'))).toBe(true);
  await expect(home).toBeVisible();
  await expect(page.locator('#beamCommandBrowse')).toBeFocused();
  await page.screenshot({path:info.outputPath('folder-hover.png'),animations:'disabled'});
  await page.mouse.move(0,300);
  await expect(panel).toBeHidden();
  await launcher.hover();
  await expect(panel.getByRole('button',{name:'＋ 새 작업폴더'})).toBeVisible();
  await launcher.click();
  await expect(screen).toBeVisible();
  await expect(home).toBeHidden();
  await expect(screen.getByRole('heading')).toBeFocused();
  await page.screenshot({path:info.outputPath('folder-screen.png'),animations:'disabled'});
  await goBeamHome(page);
  await expect(home).toBeVisible();
  await expect(panel).toBeHidden();
});

test.describe('touch work folder launcher',()=>{
  test.use({viewport:{width:390,height:820},isMobile:true,hasTouch:true});
  test('tap offers Search and Manage as distinct actions',async({beam:page},info)=>{
    const launcher=page.locator('#beamWorkFolder'), actions=page.locator('#workFolderActions');
    await launcher.tap();
    await expect(launcher).toHaveAttribute('aria-expanded','true');
    await expect(actions.getByRole('button',{name:'검색',exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath('folder-touch-actions.png'),animations:'disabled'});
    await actions.getByRole('button',{name:'검색',exact:true}).tap();
    const panel=page.locator('#workFolderDialog');
    await expect(panel.getByRole('textbox',{name:'폴더 이름으로 검색'})).toBeVisible();
    await expect(page.locator('#beamHome')).toBeVisible();
    await panel.getByRole('button',{name:'닫기',exact:true}).tap();
    await launcher.tap();
    await actions.getByRole('button',{name:'폴더 관리',exact:true}).tap();
    await expect(page.locator('#workFolderScreen')).toBeVisible();
    await expect(page.locator('#beamHome')).toBeHidden();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({path:info.outputPath('folder-touch-screen.png'),animations:'disabled'});
  });
});

test('blind uses the wide console lanes and the shared 18-to-5 recent scan window', async ({beam:page},info)=>{
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await enterScan(page.locator('#physicalWaybill'),'00001234567890');
  const scan=page.locator('#physicalScan'),recent=page.locator('#physicalRecent tr[data-sequence-row]');
  const deck=page.locator('.physical-workbench'),readout=page.locator('#physicalLast');
  const actions=page.locator('#physicalPrimaryActions');
  await page.locator('#physicalAddGrade').click();
  await page.locator('#physicalGrade').fill('GRADE-A');
  await page.locator('#physicalGradeForm button[type=submit]').click();
  await expect(scan).toBeFocused();
  for(let i=1;i<=20;i++){
    await enterScan(scan,'0012345678901');
    await expect(page.locator('#physicalTotal')).toHaveText('실물 '+i+'개');
  }
  await expect(recent).toHaveCount(18);
  const left=await readout.boundingBox(),right=await deck.boundingBox();
  expect(left.x+left.width).toBeLessThan(right.x);
  const viewport=page.locator('#physicalRecentViewport');
  expect(Math.abs((await viewport.boundingBox()).y-left.y)).toBeLessThan(10);
  expect((await recent.last().boundingBox()).height).toBeLessThan(54);
  await expect(recent.last()).toBeInViewport();
  await expect(actions).toHaveCSS('position','fixed');
  await expect(actions.locator('progress')).toHaveCount(0);
  await expect(page.locator('#physicalRecentViewport button[data-scan-ordinal]').last()).toHaveText('20');
  await page.screenshot({path:info.outputPath('blind-wide-common.png'),animations:'disabled'});
  await page.setViewportSize({width:1180,height:720});
  await expect(actions).toHaveCSS('position','static');
  await expect(actions).toHaveCSS('grid-column-start','2');
  await page.setViewportSize({width:390,height:844});
  await expect(recent).toHaveCount(5);
  const compactReadout=await readout.boundingBox();
  expect((await deck.boundingBox()).y).toBeGreaterThanOrEqual(compactReadout.y+compactReadout.height);
  await expect(actions).toHaveCSS('position','fixed');
  const [actionBounds,scanBounds]=await Promise.all([actions.boundingBox(),page.locator('.physical-dock-zone').boundingBox()]);
  expect(actionBounds.y+actionBounds.height).toBeLessThan(scanBounds.y);
  await expect(page.locator('#physicalLastGrade')).toHaveText('GRADE-A');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 20개');
  await expect(scan).toBeInViewport();
  await page.screenshot({path:info.outputPath('blind-mobile-common.png'),animations:'disabled'});
  await clickReceiptAction(page,'#physicalFinish');
  await leaveFinishedLauncher(page,{next:true,result:'20 EA'});
  await expect(page.locator('#physicalActive')).toBeHidden();
  await enterScan(page.locator('#physicalWaybill'),'00001234567890');
  await expect(page.locator('#physicalActive')).toHaveAttribute('data-complete','true');
  for(const width of [320,390]){
   await page.setViewportSize({width,height:844});
   await expect(page.locator('#physicalScanForm')).toBeHidden();
   await expect(actions).not.toHaveCSS('position','fixed');
   await expect(page.locator('#physicalTotal')).toHaveText('실물 20개');
  }
});
