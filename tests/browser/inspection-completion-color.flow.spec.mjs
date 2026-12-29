import { clickReceiptAction } from './beam-fixture.mjs';
import { expect } from '@playwright/test';
import {
  chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test,
} from './beam-fixture.mjs';

async function surface(locator) {
  return locator.evaluate(node => getComputedStyle(node).backgroundImage);
}

for (const {width, dark} of [{width:1440,dark:false},{width:390,dark:true}]) {
  test('Returns capsule distinguishes full coverage from saved completion at '+width, async ({beam:page}, info) => {
    await page.setViewportSize({width,height:900});
    await returnsInspection(page,{singleOrder:true});
    if(dark)await page.locator('#theme').click();
    const scan=page.locator('#barcode'),paper=page.locator('.return-scope-progress');
    for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
    await expect(paper.locator('.sheet-progress-percent')).toHaveText('100%');
    await expect(paper).not.toHaveAttribute('data-inspection-complete','');
    await expect(paper).toHaveAttribute('data-match-ready','');
    await expect(scan).toBeEnabled();
    await expect(paper.locator('#returnActiveAsn')).toHaveAttribute('aria-description',/수량 일치 · 완료 대기/);
    await expect(paper.locator('[data-outcome=matched]')).toHaveCount(0);
    const pending=await surface(paper);
    await paper.screenshot({path:info.outputPath('awaiting-finish.png')});
    await clickReceiptAction(page,'#confirmInspection');
    const dialog=page.getByRole('dialog',{name:'검수를 완료할까요?'});
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(d=>getComputedStyle(d,'::backdrop').backdropFilter)).toContain('blur(18px)');
    await page.locator('#confirmDifferenceAccept').focus();
    await page.keyboard.type('0012345678901');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(paper).not.toHaveAttribute('data-inspection-complete','');
    await dialog.getByRole('button',{name:'공유'}).click();
    await expect(dialog.getByRole('button',{name:'PDF 저장 / 출력'})).toBeVisible();
    await page.screenshot({path:info.outputPath('finish-with-share.png')});
    await page.evaluate(()=>{window.print=()=>{window.finishPrintRequested=true;};});
    await dialog.getByRole('button',{name:'PDF 저장 / 출력'}).click();
    await expect.poll(()=>page.evaluate(()=>window.finishPrintRequested)).toBe(true);
    await expect(page.locator('#printReport h1')).toHaveText('Return Inspection Report');
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    await expect(dialog).toBeVisible();
    await expect(paper).not.toHaveAttribute('data-inspection-complete','');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('.inspection-completion-feedback')).toHaveCount(0);
    await expect(page.locator('#confirmInspection')).toBeFocused();
    await clickReceiptAction(page,'#confirmInspection');
    await page.locator('#confirmDifferenceAccept').click();
    const feedback=page.locator('#beamCommandCompletion');
    await expect(feedback).toContainText('3 / 3 EA');
    await expect(feedback).toHaveAttribute('data-matched','');
    const [receipt,results]=await Promise.all([feedback.locator('article').nth(0).boundingBox(),feedback.locator('article').nth(1).boundingBox()]);
    if(width===390)expect(results.y).toBeGreaterThan(receipt.y);
    else expect(results.x).toBeGreaterThan(receipt.x);
    await expect(page.locator('#beamCommandFinishedPdf')).toBeVisible();
    await page.screenshot({path:info.outputPath('completion-focus.png')});
    await page.keyboard.press('Escape');
    await expect(feedback).toBeHidden();
    await expect(page.locator('#confirmInspection')).toBeHidden();
    await expect(paper.locator('[data-outcome=matched]')).toBeVisible();
    await expect(paper.locator('[data-outcome=matched]')).toHaveCSS('background-color','rgb(203, 252, 161)');
    await expect(paper.locator('.sheet-progress-percent')).toHaveText('100%');
    await expect(paper).toHaveAttribute('data-inspection-complete','');
    await expect(scan).toBeDisabled();
    await expect(paper.locator('#returnActiveAsn')).toHaveAttribute('aria-description',/검수 완료 · 읽기 전용/);
    await expect(paper).not.toHaveAttribute('data-match-ready','');
    expect(await surface(paper)).not.toBe(pending);
    expect(await surface(paper)).toMatch(/linear-gradient.*100%/);
    await paper.screenshot({path:info.outputPath('saved-finish.png')});
  });
}

test('Returns physical count with a shortage uses locked paper without a green match mark', async ({beam:page}) => {
  await returnsInspection(page,{singleOrder:true});
  await enterScan(page.locator('#barcode'),'0012345678901');
  const paper=page.locator('.return-scope-progress'),before=await surface(paper,false);
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  const feedback=page.locator('#beamCommandCompletion');
  await expect(feedback).toContainText('차이 있음');
  await expect(feedback).not.toHaveAttribute('data-matched','');
  await page.keyboard.press('Escape');
  await expect(page.locator('#confirmInspection')).toBeHidden();
  await expect(paper.locator('[data-outcome=difference]')).toBeVisible();
  await expect(paper).toHaveAttribute('data-inspection-complete','');
  await expect(paper.locator('[data-outcome=matched]')).toHaveCount(0);
  await expect(paper).not.toHaveAttribute('data-match-ready','');
  expect(await surface(paper,false)).not.toBe(before);
});

test('Full Returns coverage plus an extra unit is not a clean match', async ({beam:page}) => {
  await returnsInspection(page,{singleOrder:true});
  const scan=page.locator('#barcode'),paper=page.locator('.return-scope-progress');
  for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
  await expect(paper).toHaveAttribute('data-match-ready','');
  await enterScan(scan,'0012345678901');
  await expect(page.locator('#asnProgressBar')).toHaveJSProperty('value',100);
  await expect(paper).toHaveAttribute('data-phase','excess');
  await expect(paper).not.toHaveAttribute('data-match-ready','');
  await expect(paper).not.toHaveAttribute('data-inspection-complete','');
});

for (const kind of ['Outbound','Inventory']) {
  test(kind+' scope is marked only after Finish commits', async ({beam:page},info) => {
    await loadCartons(page,kind);
    if(kind==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
    else await chooseInventoryScope(page,'LOC-1','BOX-1');
    const scan=page.locator('#cartonScan'),paper=page.locator('#cartonScopeCapsule');
    for(let i=0;i<3;i++)await enterScan(scan,'0001234567890');
    await expect(paper.locator('.sheet-progress-percent')).toHaveText('100%');
    await expect(paper).not.toHaveAttribute('data-inspection-complete','');
    const feedback=page.locator('#beamCommandCompletion');
    await expect(feedback).toBeHidden();
    await clickReceiptAction(page,'#cartonFinish');
    await expect(feedback).toContainText('BOX-1');
    await expect(feedback).toHaveAttribute('data-matched','');
    await page.keyboard.press('Escape');
    await expect(scan).toBeDisabled();
    await expect(paper).toHaveAttribute('data-inspection-complete','');
    await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
    await paper.screenshot({path:info.outputPath('saved-scope.png')});
  });
}
