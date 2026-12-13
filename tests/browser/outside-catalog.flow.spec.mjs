import { expect } from '@playwright/test';
import { goBeamHome, openScopeReceipt, closeScopeReceipt, chooseInventoryScope, enterScan, openCartons, test } from './beam-fixture.mjs';

test('catalog identity is kept separate from being on the current plan', async ({ beam: page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', { name: '도움말 · 예제' });
  await help.getByRole('button', { name: 'Cry Later 예제 체험' }).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', { name: '닫기', exact: true }).click();

  const product = 'Triple Strand Drop Collar / Platinum / Pearl Multi';
  await enterScan(page.locator('#beamQuery'), '0003-0061-7061');
  await enterScan(page.locator('#barcode'), 'CLB01801');
  await expect(page.locator('#lastScannedName')).toHaveText(product);
  await openScopeReceipt(page);
  const returnRow = page.locator('#rows tr').filter({ hasText: product });
  await expect(returnRow.locator('[data-comparison-label=예정]')).toHaveText('0');
  await expect(returnRow.locator('.store-unregistered-mark')).toBeVisible();
  await expect(returnRow.locator('.comparison-status')).toHaveAttribute('aria-label','매장 전체 ASN에 없음');
  await closeScopeReceipt(page);
  await page.locator('#beamBack').click();
  await goBeamHome(page);

  for (const kind of ['Outbound','Inventory']) {
    await openCartons(page, kind);
    if (kind === 'Outbound') {
      await enterScan(page.locator('#cartonQuery'), 'CL-OB-0001-C01');
      await expect(page.locator('#cartonCurrent')).toHaveText('CL-OB-0001-C01');
    }
    else await chooseInventoryScope(page, '27 102 A');
    await enterScan(page.locator('#cartonScan'), 'CLB01801');
    await expect(page.locator('#cartonLast')).toHaveText(product);
    await expect(page.locator('#cartonLastSku')).toHaveText(/^(?:CL-VW-18-01|VW018-PLTPRL-ONE)$/);
    await expect(page.locator('#cartonLastBarcode')).toHaveText('CLB01801');
    const pin=page.locator('#cartonHistoryPanel').getByRole('region',{name:'고정된 스캔',exact:true});
    const entry=pin.locator('tr[data-sequence-row]:has([data-cell-state=unknown])');
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(product);
    await expect(pin.getByRole('button',{name:'스캔 1 · 미확인'})).toHaveAttribute('aria-controls',await entry.getAttribute('id'));
    await expect(page.locator('#cartonHistory [data-sequence-row]')).toHaveCount(0);
    await openScopeReceipt(page,'outbound');
    const row = page.locator('#cartonRows tr').filter({ hasText: product });
    await expect(row.locator('[data-comparison-label=예정]')).toHaveText('0');
    await expect(row.locator('[data-comparison-label=실물]')).toHaveText('1');
    await expect(row).toHaveAttribute('data-state','warning');
    await expect(row.locator('.carton-row-status')).toHaveText(kind === 'Outbound' ? '현재 박스에 없음' : '현재 로케이션에 없음');
    await closeScopeReceipt(page,'outbound');
    await page.locator('#cartonUndo').click();
    await expect(row).toHaveCount(0);
    if (kind === 'Outbound') {
      await page.locator('#cartonBack').click();
      await goBeamHome(page);
    }
  }
});
