import {expect} from '@playwright/test';
import {chooseOutboundCarton,enterScan,goBeamHome,loadCartons,returnsInspection,test} from './beam-fixture.mjs';

test('home uses one inline launcher and opens the same recent Returns inspection',async({beam:page},info)=>{
 const launch=page.locator('#beamCommand'),recent=page.locator('#beamHomeRecent');
 await expect(launch).toBeVisible();
 await expect(launch).not.toHaveAttribute('data-dock','');
 await expect(page.locator('#beamCommandValue')).toBeEnabled();
 await expect(recent.getByText('아직 최근 작업이 없어요.')).toBeVisible();
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 await goBeamHome(page);
 const row=recent.getByRole('button',{name:/Fictional store.*1 EA/});
 await expect(row).toBeVisible();
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:info.outputPath('beam-home-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:info.outputPath('beam-home-mobile.png')});
 await row.click();
 await expect(launch).toBeHidden();
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 await expect(page.locator('#barcode')).toBeEnabled();
});

test('recent outbound row opens the same carton with its scan retained',async({beam:page})=>{
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await goBeamHome(page);
 await page.locator('#beamHomeRecent').getByRole('button',{name:/BOX-1/}).click();
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
 await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
});
