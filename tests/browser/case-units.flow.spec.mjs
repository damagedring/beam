import { expect } from '@playwright/test';
import { goBeamHome, chooseOutboundCarton, enterScan, openCartons, test } from './beam-fixture.mjs';

test('UX-56/57 Outbound shows FULL units and corrects one scan in Recent Input', async ({beam: page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: 'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', {name: '도움말 · 예제'});
  await help.getByRole('button', {name: 'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', {name: '닫기', exact: true}).click();
  await goBeamHome(page);
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');

  const scan = page.locator('#cartonScan');
  const note = page.locator('#cartonScanUnitNote');
  const history = page.locator('#cartonHistory');
  const amounts = history.locator('.sheet-qty b');
  const count = page.locator('#cartonCount');
  const pinned = page.getByRole('region', {name: '고정된 스캔',exact:true});
  const pinnedAmounts=pinned.locator('.sheet-qty b');
  const last = page.locator('#cartonLastDetail');
  const mode = page.locator('#cartonScanModes');
  const each = mode.getByRole('button', {name: '1EA',exact:true});
  const full = mode.getByRole('button', {name: 'FULL',exact:true});
  await expect(each).toHaveAttribute('aria-pressed','true');
  await expect(full).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#cartonScanForm')).not.toContainText(/FULL 박스 정보 없음|작은 박스 0개/);
  await expect(page.locator('#cartonUndo use')).toHaveAttribute('href','#beam-glyph-undo');
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:844});
    const [switchBox,inputBox]=await Promise.all([mode.boundingBox(),scan.boundingBox()]);
    expect(inputBox.x-switchBox.x-switchBox.width).toBeGreaterThanOrEqual(0);
    expect(Math.abs(switchBox.y+switchBox.height/2-inputBox.y-inputBox.height/2)).toBeLessThan(4);
    expect(inputBox.width).toBeGreaterThan(95);
  }
  await page.setViewportSize({width:390,height:844});
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed','true');
  await expect(each).toHaveAttribute('aria-pressed','false');
  await expect(note).toBeHidden();
  await expect(page.locator('#cartonCaseUnitsApply')).toHaveCount(0);

  await enterScan(scan, 'CLCASE00110');
  await expect(note).toContainText('박스당 수량 · 10 EA');
  await expect(amounts).toHaveText(['10']);
  await expect(last).toContainText('FULL +10 EA');

  await expect(page.locator('#cartonHistoryPanel')).toHaveAttribute('open','');

  const edit = history.getByRole('button', {name: /박스당 수량 수정/});
  await expect(edit).toHaveCSS('background-image','none');
  await expect(edit).toHaveCSS('backdrop-filter','none');
  await expect(edit.locator('use')).toHaveAttribute('href','#beam-glyph-edit');
  const {width:hitWidth,height:hitHeight}=await edit.boundingBox();
  expect(hitWidth).toBeGreaterThanOrEqual(44);
  expect(hitHeight).toBeGreaterThanOrEqual(44);
  await edit.click();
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
  // The excess is the same second event, now visible only in the fixed band.
  await expect(amounts).toHaveText(['4']);
  await expect(pinnedAmounts).toHaveText(['10']);
  const excess=pinned.getByRole('button',{name:'스캔 2 · 초과'});
  const excessId=await excess.getAttribute('aria-controls');
  await expect(pinned.locator('[data-sequence-row]').first()).toHaveAttribute('id',excessId);
  await expect(page.locator('#cartonInspectionCount')).toHaveText('10 + 초과 4 / 10 EA');
  await expect(last).toContainText('FULL +10 EA');
  await page.locator('#cartonUndo').click();
  await expect(pinned).toBeHidden();
  await expect(amounts).toHaveText(['4']);
  await expect(count).toContainText('정상 4 / 전체 예정 10');
});
