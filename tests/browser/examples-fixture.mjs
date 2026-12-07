import { expect } from '@playwright/test';
import { enterScan } from './beam-fixture.mjs';

const demoButtonName = 'Cry Later 예제 체험';
const userProfile = {
  version: 1,
  active: 'fixture',
  profiles: {
    fixture: { name: 'Fictional saved profile', file: {}, paste: {}, locationRules: { eligibleTypes: ['RESERVE'], zoneSeparator: '' } },
  },
};

async function openHelp(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#helpLauncher').click();
  return page.getByRole('dialog', { name: '도움말 · 예제' });
}

async function openReference(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#dataLauncher').click();
  return page.getByRole('dialog', { name: '기준 데이터' });
}

async function chooseReference(page, dialog, file) {
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
  await (await chooser).setFiles(file);
}

const profileImportDialog = page => page.getByRole('dialog',{name:'프로필 가져오기'});
const confirmProfileImport = page => profileImportDialog(page).getByRole('button',{name:'불러오기',exact:true}).click();

async function installFixtureProfile(page) {
  const settings = await openReference(page);
  await chooseReference(page, settings, {
    name: 'fictional-profile.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(userProfile)),
  });
  await confirmProfileImport(page);
  await expect(settings.locator('[data-reference-kind=profile] strong')).toHaveText('Fictional saved profile');
  await settings.getByRole('button', { name: '닫기', exact: true }).click();
}

async function scanCryLaterOrder(page, { tracking, code, progress }) {
  const query = page.locator('#beamQuery');
  await query.fill(tracking);
  await query.press('Enter');
  const field = page.locator('#barcode');
  await expect(field).toBeFocused();
  await enterScan(field, code);
  await expect(page.locator('#lastScannedProgress')).toHaveText(progress);
}

function savedProfile(page) {
  return page.evaluate(() => localStorage.getItem('logistics-local-mapping-v1'));
}

export { demoButtonName, userProfile, openHelp, openReference, chooseReference, profileImportDialog, confirmProfileImport, installFixtureProfile, scanCryLaterOrder, savedProfile };
