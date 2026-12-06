import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, openCartons, test } from './beam-fixture.mjs';

test('Outbound case scans use the verified quantity until an individual scan is corrected in Recent Input', async ({beam: page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: 'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', {name: '도움말 · 예제'});
  await help.getByRole('button', {name: 'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', {name: '닫기', exact: true}).click();
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');

  const scan = page.locator('#cartonScan');
  const note = page.locator('#cartonScanUnitNote');
  const history = page.locator('#cartonHistory');
  const amounts = history.locator('.sheet-qty b');
  const count = page.locator('#cartonCount');
  const last = page.locator('#cartonLastDetail');
  await page.locator('#cartonScanCase').click();
  await expect(note).toContainText('스캔 후 표시');
  await expect(page.locator('#cartonCaseUnitsApply')).toHaveCount(0);

  await enterScan(scan, 'CLCASE00110');
  await expect(note).toContainText('박스당 수량 · 10 EA');
  await expect(amounts).toHaveText(['10']);
  await expect(last).toContainText('FULL +10 EA');

  await expect(page.locator('#cartonHistoryPanel')).toHaveAttribute('open','');

  await history.getByRole('button', {name: /박스당 수량 수정/}).click();
  const units = history.getByRole('textbox', {name: /박스당 수량/});
  await expect(units).toHaveValue('10');
  await units.fill('0');
  await units.press('Enter');
  await expect(units).toHaveAttribute('aria-invalid', 'true');
  await expect(count).toContainText('정상 10 / 전체 예정 10');
  await units.fill('4');
  await units.press('Enter');
  await expect(scan).toBeFocused();
  await expect(last).toContainText('FULL +4 EA');
  await expect(count).toContainText('정상 4 / 전체 예정 10');
  await expect(page.locator('#cartonRows tr').first().locator('.sheet-qty')).toHaveText(['10', '4', '-6']);

  await enterScan(scan, 'CLCASE00110');
  await expect(amounts).toHaveText(['4', '10']);
  await expect(last).toContainText('FULL +10 EA');
  await page.locator('#cartonUndo').click();
  await expect(amounts).toHaveText(['4']);
  await expect(count).toContainText('정상 4 / 전체 예정 10');
});
