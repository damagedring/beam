import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('Returns localizes entire barcode and discrepancy labels in both layouts',async({beam:page})=>{
 await returnsInspection(page);
 await enterScan(page.locator('#barcode'),'UNVERIFIED-01234');
 async function toggleLanguage(){
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  if(await page.locator('#fileMenuPanel').isVisible())await page.locator('#fileMenuButton').click();
 }
 await toggleLanguage();
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 const exceptions=page.locator('#returnExceptionStack');
 const outside=exceptions.locator('#outsideDetails');
 await expect(outside.locator('.exception-label')).toHaveText('Unverified barcode');
 await expect(outside).toHaveAccessibleName(/Unverified barcode/);
 await expect(exceptions.locator('.exception-label')).toHaveText(['Shortage','Excess','Unverified barcode']);
 await expect(exceptions.locator('.exception-label').last()).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(exceptions.locator('.exception-short').last()).toBeHidden();
 const symbols=exceptions.locator('button .inspection-signal-icon');
 await expect(symbols).toHaveCount(3);
 for (const symbol of await symbols.all()) await expect(symbol).toBeVisible();
 for (const name of [/Shortage/,/Excess/,/Unverified barcode/]) await expect(exceptions.getByRole('button',{name})).toBeVisible();
 await expect(exceptions.locator('.exception-short')).toHaveText(['Short','Over','Unverified']);
 await expect(outside).toHaveAccessibleName(/Unverified barcode/);
 await expect(exceptions).not.toContainText(/[가-힣]/);
 await toggleLanguage();
 await expect(page.locator('html')).toHaveAttribute('lang','ko');
 await expect(outside.locator('.exception-label')).toHaveText('미확인 바코드');
 await expect(outside.locator('.exception-short')).toHaveText('미확인');
});
