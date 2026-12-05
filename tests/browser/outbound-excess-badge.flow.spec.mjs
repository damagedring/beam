import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, openCartons, test } from './beam-fixture.mjs';

test('UX-11 Outbound highlights excess in the existing quantity line', async ({ beam: page }) => {
  await page.setViewportSize({ width: 1152, height: 860 });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', { name: '도움말 · 예제' });
  await help.getByRole('button', { name: 'Cry Later 예제 체험' }).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');

  await page.locator('#cartonScanCase').click();
  const scan = page.locator('#cartonScan'), badge = page.locator('#cartonCount .carton-excess-badge');
  await enterScan(scan, 'CLCASE00110');
  await expect(badge).toHaveCount(0);
  await enterScan(scan, 'CLCASE00110');
  await expect(badge).toHaveText('초과 10');
  await expect(page.locator('#cartonCount')).toHaveText('정상 10 + 초과 10 / 전체 예정 10 EA');
  await expect(page.locator('#cartonCoverageDetails')).not.toContainText(/초과/);
  await expect(badge).toHaveCSS('border-radius', '0px');
  const quantitySize = await page.locator('#cartonCount').evaluate(el => getComputedStyle(el).fontSize);
  await expect(badge).toHaveCSS('font-size', quantitySize);
  await expect(page.locator('#cartonMeter')).toHaveAttribute('aria-valuetext', /초과 10/);
  await expect(page.locator('#cartonProgressMarkers button')).toHaveCount(1);
  const alert = page.locator('#outboundOverageNotice .beam-notice-face');
  const sku = (await page.locator('#cartonLastCode').textContent()).split(' · ').at(-1);
  expect(sku).toBeTruthy();
  await expect(alert).toBeVisible();
  await expect(alert).toHaveText('초과 스캔 · '+sku+' +10 EA');
  await expect(page.locator('#beamNoticeStrip')).not.toContainText('예정 수량 초과');
  for (const theme of ['light','dark']) {
    if (theme==='dark') await page.locator('#theme').click();
    for (const surface of [alert,badge]) {
      await expect(surface).toHaveCSS('color','rgb(255, 255, 255)');
      await expect(surface).toHaveCSS('background-color','rgb(224, 29, 47)');
    }
  }

  await page.clock.install();
  await page.clock.fastForward(30_000);
  await expect(alert).toHaveText('초과 스캔 · '+sku+' +10 EA');
  await enterScan(scan, 'CLCASE00110');
  await expect(alert).toHaveText('초과 스캔 · '+sku+' +20 EA');
  await page.locator('#cartonBack').click();
  await expect(alert).toBeHidden();
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');
  await expect(alert).toHaveText('초과 스캔 · '+sku+' +20 EA');
  await page.locator('#cartonUndo').click();
  await expect(alert).toHaveText('초과 스캔 · '+sku+' +10 EA');
  await page.locator('#cartonUndo').click();
  await expect(alert).toBeHidden();
  await expect(badge).toHaveCount(0);
  await expect(page.locator('#cartonMeter')).not.toHaveAttribute('aria-valuetext', /초과/);
});
