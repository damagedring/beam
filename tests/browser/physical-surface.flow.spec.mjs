import { expect } from '@playwright/test';
import { enterScan, loadReturnsFixture, test } from './beam-fixture.mjs';

test('blind Returns uses the shared sheet composition without an ASN target', async ({beam:page}, info) => {
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();
  const active=page.locator('#physicalActive'), field=active.locator('#physicalScan');
  const sheet=active.locator('#physicalCountSheet');
  const identity=active.locator('.physical-waybill-header');
  await expect(identity.getByRole('heading')).toHaveText('가상 거래처');
  await expect(identity.locator('#physicalWaybillName')).toHaveText('00001234567890');
  await expect(identity.locator('output,button,[role=status]')).toHaveCount(0);
  await expect(sheet.locator('progress')).toHaveCount(0);
  await expect(sheet.locator('#physicalTotal')).toHaveText('실물 0개');
  for (let i=0;i<5;i++) {
    await enterScan(field,'ITEM-REVIEW-'+i);
    await expect(sheet.locator('#physicalTotal')).toHaveText('실물 '+(i+1)+'개');
  }
  await expect(sheet.locator('#physicalReviewStatus')).toContainText('5');
  await expect(sheet.locator('#physicalRecent tr')).toHaveCount(5);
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
    const panels=sheet.locator('.inspection-ledger-panel');
    const recent=await panels.nth(0).boundingBox(), counted=await panels.nth(1).boundingBox();
    if (name==='desktop') expect(recent.y).toBeCloseTo(counted.y,0);
    else expect(recent.y+recent.height).toBeLessThanOrEqual(counted.y);
    expect(await active.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await active.evaluate(el=>el.clientWidth));
    const screenshot=info.outputPath('blind-'+name+'.png');
    await page.screenshot({path:screenshot,animations:'disabled'});
    await info.attach('blind-'+name,{path:screenshot,contentType:'image/png'});
  }
});

test('work folder keeps a visible keyboard focus and returns it to the launcher', async ({beam:page}, info) => {
  const launcher=page.locator('#beamWorkFolder');
  await launcher.focus();
  await page.keyboard.press('Enter');
  const dialog=page.locator('#workFolderDialog'), heading=dialog.getByRole('heading');
  await expect(dialog).toBeVisible();
  await expect(heading).toBeFocused();
  await page.keyboard.press('Tab');
  const close=dialog.getByRole('button',{name:'닫기',exact:true});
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
