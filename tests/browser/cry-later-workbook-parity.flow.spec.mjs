import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { openLegacyReturnsSearch, test } from './beam-fixture.mjs';
import {
  chooseReference, confirmProfileImport, demoButtonName, openHelp, openReference, scanCryLaterOrder,
} from './examples-fixture.mjs';

test('Cry Later built-in and distributed RAW preserve the same ASN, SKU, scan and B2C search after recovery', async ({ beam: page }) => {
  const help = await openHelp(page);
  const pending = page.waitForEvent('download');
  await help.getByRole('button', { name: 'Cry Later XLSX 다운로드' }).click();
  const raw = await buffer(await (await pending).createReadStream());
  expect(raw).toEqual(await readFile(new URL('../../src/features/examples/cry-later-demo.xlsx', import.meta.url)));
  await help.getByRole('button', { name: demoButtonName }).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await scanCryLaterOrder(page, { tracking: '0003-0058-7058', code: 'CLB01401', progress: /1\s*\/\s*6/ });
  await expect(page.locator('#lastScannedSku')).toContainText('US014-CSK-PRO63');
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');

  await page.reload();
  await page.locator('#beamRecoverDraft').click();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);

  const data = await openReference(page);
  await chooseReference(page, data, new URL('../../src/features/examples/cry-later-profile.json', import.meta.url).pathname);
  await confirmProfileImport(page);
  await expect(data.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
  await chooseReference(page, data, {
    name: 'Cry Later - 통합 RAW.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: raw,
  });
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamQuery').fill('0003-0058-7058');
  await page.locator('#beamQuery').press('Enter');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);

  await openLegacyReturnsSearch(page);
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  await page.locator('#beamQuery').fill('임민서 (데모)');
  await expect(page.locator('#beamSearchStatus')).toHaveText('검색 결과 2건');
});
