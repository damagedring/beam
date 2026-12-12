import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { enterScan, test } from './beam-fixture.mjs';
import { chooseReferenceFile, expectImported, referenceSettings } from './reference-fixture.mjs';

const example = name => fileURLToPath(new URL('../../src/features/examples/' + name, import.meta.url));

test('blind Returns loads reference data without leaving the count or clearing scans', async ({ beam: page }) => {
  await page.getByRole('button', { name: /Returns/ }).press('Space');
  const settings = await referenceSettings(page);
  await chooseReferenceFile(page, settings, example('cry-later-profile.json'));
  await page.getByRole('dialog', { name: '프로필 가져오기' }).getByRole('button', { name: '불러오기', exact: true }).click();
  await settings.locator('#dataClose').click();
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('Fictional store');
  await page.locator('#physicalStore').press('Enter');
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();

  const scan = page.locator('#physicalScan');
  const total = page.locator('#physicalTotal');
  await enterScan(scan, 'NOT-IN-MASTER');
  await expect(total).toHaveText('실물 1개');
  await scan.fill('CLB01504');

  await chooseReferenceFile(page, await referenceSettings(page), example('cry-later-demo.xlsx'));
  await expectImported(page);
  await expect(page.locator('#physicalActive')).toBeVisible();
  await expect(page.locator('#physicalWaybillName')).toHaveText('00001234567890');
  await expect(total).toHaveText('실물 1개');
  await expect(scan).toHaveValue('CLB01504');
  await expect(scan).toBeFocused();

  await scan.press('Enter');
  await expect(total).toHaveText('실물 2개');
  await expect(page.locator('#physicalLastBrand')).toHaveText('Balencianã', { ignoreCase: true });
  await expect(page.locator('#physicalScanSequence .inspection-scan-ordinal')).toHaveText(['1','2']);
  await expect(page.locator('#physicalScanSequence .inspection-scan-ordinal[aria-current=true]')).toHaveText('2');
  await expect(page.locator('#physicalScanSequence')).toBeVisible();
  await expect(page.locator('#physicalRecentLedger thead th')).toHaveCount(4);
  await expect(page.locator('#physicalScanSequence time')).toHaveCount(0);
  await expect(page.locator('#physicalRecentLedger td.sheet-time time')).toHaveCount(2);
  await expect(page.locator('#physicalRecentLedger .inspection-scan-ordinal')).toHaveCount(0);
  await expect(page.locator('#physicalResultsUnits')).toHaveText('2 EA');
  await page.getByRole('button',{name:'최근 입력 사이드바 열기'}).click();
  await expect(page.locator('[data-recent-drawer-open] #physicalScanSequence time')).toHaveCount(0);
  await page.getByRole('button',{name:'최근 입력 사이드바 닫기'}).click();
  await expect(page.locator('#physicalResultsUnits')).toHaveText('2 EA');
  const railToggle=page.locator('#physicalRecentPanel>summary');
  await railToggle.click();
  await expect(page.locator('#physicalRecentViewport')).toBeHidden();
  await railToggle.press('Enter');
  await expect(page.locator('#physicalRecentViewport')).toBeVisible();
  await page.locator('#physicalScanSequence .inspection-scan-ordinal[aria-current=true]').press('ArrowUp');
  await expect(page.locator('#physicalLast .last-scanned-label')).toHaveText('Last Scanned#1');
  await expect(page.locator('#physicalLastBarcode')).toHaveText('NOT-IN-MASTER');
  await expect(total).toHaveText('실물 2개');
  await page.locator('#physicalUndo').click();
  await expect(total).toHaveText('실물 1개');
});
