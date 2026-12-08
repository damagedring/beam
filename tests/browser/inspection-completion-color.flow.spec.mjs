import { expect } from '@playwright/test';
import {
  chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test,
} from './beam-fixture.mjs';

async function surface(locator, mobile) {
  return locator.evaluate((node, compact) => getComputedStyle(node, compact ? '::before' : null).backgroundImage, mobile);
}

for (const {width, dark} of [{width:1440,dark:false},{width:390,dark:true}]) {
  test('Returns capsule distinguishes full coverage from saved completion at '+width, async ({beam:page}, info) => {
    const mobile=width===390;
    await page.setViewportSize({width,height:900});
    await returnsInspection(page,{singleOrder:true});
    if(dark)await page.locator('#theme').click();
    const scan=page.locator('#barcode'),paper=page.locator('.return-scope-progress');
    for(let i=0;i<3;i++)await enterScan(scan,'0012345678901');
    await expect(paper.locator('.sheet-progress-percent')).toHaveText('100%');
    await expect(paper).not.toHaveAttribute('data-inspection-complete','');
    const pending=await surface(paper,mobile);
    await paper.screenshot({path:info.outputPath('awaiting-finish.png')});
    if(mobile)await page.getByRole('button',{name:'Results',exact:true}).click();
    await page.locator('#confirmInspection').click();
    await expect(page.locator('#confirmInspection')).toBeHidden();
    await expect(paper.locator('[data-outcome=matched]')).toBeVisible();
    await expect(paper.locator('.sheet-progress-percent')).toHaveText('100%');
    await expect(paper).toHaveAttribute('data-inspection-complete','');
    expect(await surface(paper,mobile)).not.toBe(pending);
    expect(await surface(paper,mobile)).toMatch(/linear-gradient.*100%/);
    await paper.screenshot({path:info.outputPath('saved-finish.png')});
  });
}

test('Returns physical count with a shortage keeps warning/progress paper', async ({beam:page}) => {
  await returnsInspection(page,{singleOrder:true});
  await enterScan(page.locator('#barcode'),'0012345678901');
  const paper=page.locator('.return-scope-progress'),before=await surface(paper,false);
  await page.locator('#confirmInspection').click();
  await page.locator('#confirmDifferenceAccept').click();
  await expect(page.locator('#confirmInspection')).toBeHidden();
  await expect(paper.locator('[data-outcome=difference]')).toBeVisible();
  await expect(paper).not.toHaveAttribute('data-inspection-complete','');
  expect(await surface(paper,false)).toBe(before);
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
    const before=await surface(paper,false);
    await page.locator('#cartonFinish').click();
    await expect(scan).toBeDisabled();
    await expect(paper).toHaveAttribute('data-inspection-complete','');
    expect(await surface(paper,false)).not.toBe(before);
    await paper.screenshot({path:info.outputPath('saved-scope.png')});
  });
}
