import { expect } from '@playwright/test';
import { enterScan, test } from './beam-fixture.mjs';
import { workbook, attachReference, openIntake } from './intake-fixture.mjs';


test('normal B2C import records only expected product scans, resumes after reload, and advances to the next parcel', async ({ beam: page }) => {
  const [profile, data] = workbook();
  await attachReference(page, profile, data);
  await expect(page.locator('#returnIntakeMode')).toBeHidden();
  await openIntake(page);
  const field = page.locator('#returnIntakeScan'), state = page.locator('#returnIntakeNotice'), target = page.locator('#returnIntakeTarget');
  for (const [tracking, text] of [
    ['NOT-REGISTERED','해당 반송장번호가 없어요'], ['001237','여러 ASN이 연결되었거나'], ['001238','B2C 반품으로 확인되지 않는'], ['001236','상품·포장재 구분'],
  ]) {
    await enterScan(field, tracking);
    await expect(state).toContainText(text);
    await expect(target).toHaveText('반송장번호 스캔');
  }
  await enterScan(field, '001234');
  await expect(target).toHaveText('상품 바코드 스캔');
  await expect(page.locator('#returnIntakeProgress')).toContainText('0 / 2 EA');
  await enterScan(field, 'PKG002');
  await expect(state).toContainText('포장재는 건너뛰었어요');
  await enterScan(field, '0000003');
  await expect(state).toContainText('예정된 상품 바코드가 아니에요');
  await page.clock.setFixedTime(new Date('2026-04-20T02:30:13Z'));
  await enterScan(field, '0000001');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  await page.reload();
  await attachReference(page, null, data);
  await openIntake(page);
  await enterScan(field, '00-1234');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  await page.clock.setFixedTime(new Date('2026-04-20T02:30:24Z'));
  await enterScan(field, '0000001');
  await expect(target).toHaveText('반송장번호 스캔');
  await expect(state).toContainText('입고 기록 완료');
  await expect(page.locator('#beamCommandCompletion')).toContainText('2 / 2 EA');
  await page.locator('#beamCommandFinishedNext').click();
  await expect(field).toBeFocused();
  await enterScan(field, '001234');
  await expect(state).toContainText('이미 입고 기록을 완료');
  await enterScan(field, '001235');
  await expect(target).toHaveText('상품 바코드 스캔');
  await enterScan(field, '0000003');
  await expect(state).toContainText('입고 기록 완료');

  await page.locator('#beamCommandFinishedNext').click();
  const history = page.locator('#returnIntakeLog');
  await expect(history.locator('details')).toHaveCount(2);
  await page.locator('#returnIntakeFilter').fill('RET-101');
  await expect(history.locator('details')).toHaveCount(1);
  await history.locator('summary').click();
  const scans = history.locator('li');
  await expect(scans).toHaveCount(2);
  await expect(scans.locator('time')).toHaveText([/11:30:24/, /11:30:13/]);
  await expect(scans.locator('time').last()).toHaveAttribute('datetime', '2026-04-20T02:30:13.000Z');
  await expect(history).not.toContainText('PKG002');
  await expect(history).not.toContainText('0000003');
});

test.describe('touch viewport', () => {
  test.use({viewport:{width:390,height:844}, isMobile:true, hasTouch:true});
  test('at 390px the intake controls fit and ASN lookup stays a separate route', async ({ beam: page }, info) => {
    await attachReference(page, ...workbook());
    await openIntake(page);
    const field=page.locator('#returnIntakeScan'),dock=page.locator('#returnIntakeForm'),panel=page.locator('#returnIntake');
    await expect(field).not.toBeFocused();
    await expect(dock).toHaveCSS('position','fixed');
    await expect(field).toHaveCSS('background-color','rgb(231, 231, 231)');
    await field.tap();
    await expect(field).toBeFocused();
    const position=await page.evaluate(()=>scrollY);
    const reserved=await panel.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height));
    await page.evaluate(()=>{
      Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>410});
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(panel).toHaveAttribute('data-scan-keyboard','');
    await expect.poll(async()=>{const box=await dock.boundingBox();return box.y+box.height;}).toBeCloseTo(403,0);
    await page.waitForTimeout(220);
    expect(await page.evaluate(()=>scrollY)).toBe(position);
    expect(await panel.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height))).toBe(reserved);
    await enterScan(field,'001234');
    await expect(page.locator('#returnIntakeProgress')).toBeVisible();
    const targets=await page.locator('#returnIntakeForm :is(input,button):visible').evaluateAll(elements => elements.map(el=>{const b=el.getBoundingClientRect();return [b.x,b.right,b.height];}));
    expect(targets.every(([left,right,height])=>left>=0&&right<=390&&height>=44)).toBe(true);
    await enterScan(field,'PKG002');
    await expect(page.locator('#returnIntakeProgress')).toContainText('0 / 2 EA');
    await enterScan(field,'0000001');
    await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
    await page.screenshot({path:info.outputPath('b2c-intake-keyboard.png')});
    await page.evaluate(()=>{
      Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>innerHeight});
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(panel).not.toHaveAttribute('data-scan-keyboard','');
    const productBox = await page.locator('#returnIntakeProduct').boundingBox();
    const countBox = await page.locator('#returnIntakeProgress').boundingBox();
    expect(productBox.y + productBox.height).toBeLessThan(countBox.y);
    await page.screenshot({path:info.outputPath('b2c-intake-phone.png')});
    await page.getByRole('button', { name: '반송장 스캔으로 돌아가기' }).tap();
    await expect(field).not.toBeFocused();
    await expect(page.locator('#returnIntakeTarget')).toHaveText('반송장번호 스캔');
    await page.getByRole('button', { name: '반품 주문 검색으로 돌아가기' }).tap();
    await expect(page.locator('#beamQuery')).toBeVisible();
    await expect(field).toBeHidden();
    await page.locator('#beamQuery').fill('001234');
    const pending = page.locator('#beamStage [data-id=RET-101] .beam-paper-top');
    await expect(pending).toHaveCSS('background-color', 'rgb(232, 232, 232)');
    expect((await pending.boundingBox()).width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: info.outputPath('b2c-intake-pending-phone.png') });
  });
});

test('completed local intake stamps the exact B2C ASN in search and survives reload', async ({ beam: page }, info) => {
  const [profile, data] = workbook();
  await attachReference(page, profile, data);
  await openIntake(page);
  const field = page.locator('#returnIntakeScan');
  const intake = page.locator('[data-intake-stamp="RET-101"]');
  const stamp = intake.locator('time');
  const receipt = page.locator('#beamStage [data-id=RET-101]');
  const pendingPaper = 'rgb(232, 232, 232)', defaultPaper = 'rgb(255, 255, 255)';
  async function expectPaper(color) {
    for (const side of ['.beam-paper-top', '.beam-paper-body']) {
      await expect(receipt.locator(side)).toHaveCSS('background-color', color);
    }
  }
  await enterScan(field, '00-1234');
  await expect(page.locator('#returnIntakeLast')).toBeVisible();
  await expect(page.locator('#returnIntakeCustomerName')).toHaveText('Intake Demo');
  await page.locator('#returnIntakeCustomer summary').click();
  await expect(page.locator('#returnIntakeCustomerFacts')).toContainText('010-0000-1234');
  await expect(page.locator('#returnIntakeCustomerFacts')).toContainText('77 Fiction Road Unit 11');
  await page.locator('#returnIntakeCustomer summary').click();
  await expect(page.locator('#returnIntakeRows tr')).toHaveCount(1);
  await enterScan(field, 'PRODUCT-A');
  await expect(page.locator('#returnIntakeProduct .product-name-inline')).toHaveText('Field jacket');
  await expect(page.locator('#returnIntakeTotal')).toHaveText('1 / 2 EA');
  for (const id of ['returnIntakeScan', 'returnIntakeSubmit']) {
    expect((await page.locator('#' + id).boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: info.outputPath('intake-console.png') });
  await page.getByRole('button', { name: '반송장 스캔으로 돌아가기' }).click();
  await page.getByRole('button', { name: '반품 주문 검색으로 돌아가기' }).click();
  await page.locator('#beamQuery').fill('00-1234');
  await expect(page.locator('#beamStage [data-id=RET-101]')).toBeVisible();
  await expect(stamp).toHaveCount(0);
  await expect(intake).toHaveAttribute('data-intake-state', 'pending');
  await expect(receipt).toHaveAccessibleDescription('입고 미확인');
  await expectPaper(pendingPaper);
  const barcode = receipt.locator('.beam-ticket-code-plate');
  const codeLabel = receipt.locator('.beam-ticket-code-label');
  const placeholder = barcode.locator('.beam-ticket-code-placeholder');
  await expect(codeLabel).toHaveText('CODE 128');
  await expect(barcode.locator('svg g rect').first()).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  await expect(receipt.locator('[data-intake-barcode]')).toHaveCount(0);
  for (const direction of ['ArrowDown', 'ArrowUp']) {
    await receipt.press(direction);
    await expect(receipt).toHaveAttribute('data-long-peek', 'true');
    await expectPaper(pendingPaper);
    await expect(intake).toHaveAttribute('data-intake-state', 'pending');
    await expect(barcode.locator('svg g rect').first()).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('intake-pending.png') });
  await page.locator('#theme').click();
  await expectPaper(pendingPaper);
  await page.screenshot({ path: info.outputPath('intake-pending-dark.png') });
  await page.locator('#theme').click();

  await openIntake(page);
  await enterScan(field, '00-1234');
  await expect(page.locator('#returnIntakeTotal')).toHaveText('1 / 2 EA');
  await page.clock.setFixedTime(new Date('2026-04-20T15:00:08Z'));
  await enterScan(field, '0000001');
  await expect(page.locator('#beamNoticeStrip')).toContainText('입고 기록 완료 · 2 / 2 EA');
  await expect(page.locator('#returnIntakeTarget')).toHaveText('반송장번호 스캔');
  await page.locator('#beamCommandFinishedNext').click();
  await expect(field).toBeFocused();
  await page.locator('#beamWorkNav #beamBack').click();
  await expect(stamp).toHaveAttribute('datetime', '2026-04-20T15:00:08.000Z');
  await expect(stamp).toContainText('2026.04.21');
  await expect(stamp).toContainText('00:00:08');
  await expectPaper(defaultPaper);
  await expect(codeLabel).toHaveText('CODE 128');
  await expect(barcode).toHaveCSS('background-image', 'none');
  await expect(barcode).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(barcode.locator('svg g rect').first()).toBeVisible();
  await expect(barcode.locator('svg > rect')).toHaveCount(0);
  await expect(placeholder).toHaveCount(0);
  await receipt.press('ArrowDown');
  await expect(receipt).toHaveAttribute('data-long-peek', 'true');
  await expect(stamp).toHaveAttribute('datetime', '2026-04-20T15:00:08.000Z');
  await expectPaper(defaultPaper);
  await expect(barcode.locator('svg g rect').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('intake-stamp.png') });
  await page.locator('#beamQuery').fill('001235');
  await expect(page.locator('#beamStage [data-id=RET-102]')).toBeVisible();
  await expect(page.locator('.beam-intake-stamp:visible')).toHaveCount(0);

  await page.reload();
  await attachReference(page, null, data);
  await page.locator('[data-beam-mode=b2c]').click();
  await page.locator('#beamQuery').fill('00-1234');
  await expect(stamp).toHaveAttribute('datetime', '2026-04-20T15:00:08.000Z');

  await page.reload();
  await attachReference(page, null, workbook('3')[1]);
  await page.locator('[data-beam-mode=b2c]').click();
  await page.locator('#beamQuery').fill('00-1234');
  await expect(page.locator('#beamStage [data-id=RET-101]')).toBeVisible();
  await expect(intake).toHaveAttribute('data-intake-state', 'pending');
  await expect(stamp).toHaveCount(0);
  await expect(barcode.locator('svg g rect').first()).toBeVisible();
  await expectPaper(pendingPaper);

  await page.locator('[data-beam-mode=b2b]').click();
  await page.locator('#beamQuery').fill('001238');
  const b2b = page.locator('#beamStage [data-id=RET-106]');
  await expect(b2b).toBeVisible();
  await expect(b2b.locator('.beam-paper-top')).toHaveCSS('background-color', defaultPaper);
  await expect(b2b.locator('[data-intake-stamp]')).toHaveCount(0);
  await expect(b2b.locator('.beam-ticket-code-plate svg g rect').first()).toBeVisible();

  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (this.name === 'beam-b2c-return-intake') throw Error('Synthetic intake read failure');
      return transaction.apply(this, args);
    };
  });
  await page.locator('[data-beam-mode=b2c]').click();
  await page.locator('#beamQuery').fill('00-1234');
  await expect(intake).toHaveAttribute('id', /beam-intake-stamp-/);
  await expect(intake).not.toHaveAttribute('data-intake-state', 'pending');
  await expect(stamp).toHaveCount(0);
  await expect(barcode.locator('svg g rect').first()).toBeVisible();
  await expectPaper(defaultPaper);
});

test('B2C launcher shows the real receipt barcode without local intake confirmation', async ({ beam: page }) => {
  await attachReference(page, ...workbook());
  await page.locator('#beamHomeBack').click();
  const dialog=page.locator('#beamCommand');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-launch-channel=b2c]').click();
  await enterScan(dialog.locator('#beamCommandValue'), 'Intake Demo');
  const receipt=dialog.locator('#beamCommandMatches [data-center=true]');
  await expect(receipt).toBeVisible();
  await expect(receipt.locator('[data-intake-state=pending]')).toContainText('입고 미확인');
  await expect(receipt.locator('.beam-ticket-code-label')).toHaveText('CODE 128');
  await expect(receipt.locator('.beam-ticket-code-plate svg g rect').first()).toBeVisible();
  await expect(receipt.locator('[data-intake-barcode]')).toHaveCount(0);
});

test('intake does not count codes shared by two products or a product and packaging', async ({ beam: page }) => {
  const [profile, data] = workbook('2', true);
  await attachReference(page, profile, data);
  await openIntake(page);
  const field = page.locator('#returnIntakeScan');
  const notice = page.locator('#returnIntakeNotice');
  const count = page.locator('#returnIntakeProgress');
  await enterScan(field, '001234');
  await expect(count).toContainText('0 / 3 EA');
  for (const code of ['0000001','0000002']) {
    await enterScan(field, code);
    await expect(notice).toContainText('겹쳐요');
    await expect(count).toContainText('0 / 3 EA');
  }
  await enterScan(field, 'PRODUCT-A');
  await expect(count).toContainText('1 / 3 EA');
  await page.reload();
  await attachReference(page, null, data);
  await openIntake(page);
  await enterScan(field, '001234');
  await expect(count).toContainText('1 / 3 EA');
});

test('intake uses a compact party header, actual progress and a readable receipt at 320px', async ({ beam: page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const long = {
    asn: 'RET-101-EXTENDED-SYNTHETIC-RETURN-0000123456',
    waybill: '001234567890123456789012345678901234567890',
    customer: '아주 긴 고객명 국제배송 수취인 Synthetic test customer',
  };
  await attachReference(page, ...workbook('2', false, long));
  await openIntake(page);
  const field = page.locator('#returnIntakeScan');
  const scope = page.locator('#returnIntakeScope');
  const waybill = page.locator('#returnIntakeWaybill');
  const name = page.locator('#returnIntakeCustomerName');
  const details = page.locator('#returnIntakeCustomer');
  const readout = page.locator('#returnIntakeLast');
  await expect(scope).toBeHidden();
  await expect(page.locator('#returnIntakeTarget')).toHaveText('반송장번호 스캔');
  await enterScan(field, long.waybill);
  await expect(scope.locator('#returnIntakeAsn')).toHaveAttribute('title', long.asn);
  await expect(scope.locator('#returnIntakePercent')).toHaveText('0%');
  await expect(waybill).toHaveText(long.waybill);
  await expect(name).toHaveText(long.customer);
  const [partyBox, scopeBox, waybillBox, readoutBox, infoBox] = await Promise.all(
    [name, scope, waybill, readout, details.locator('summary')].map(locator => locator.boundingBox())
  );
  expect(scopeBox.x).toBeGreaterThan(partyBox.x + partyBox.width);
  expect(waybillBox.y).toBeGreaterThan(scopeBox.y);
  expect(readoutBox.y - (waybillBox.y + waybillBox.height)).toBeLessThan(30);
  expect(infoBox.height).toBeGreaterThanOrEqual(44);
  expect(waybillBox.x + waybillBox.width).toBeLessThanOrEqual(320);
  expect(scopeBox.x + scopeBox.width).toBeLessThanOrEqual(320);
  await field.focus();
  await page.keyboard.press('Tab');
  await details.locator('summary').focus();
  expect(await details.locator('summary').evaluate(node =>
    getComputedStyle(node, '::before').borderTopWidth)).toBe('2px');
  await page.keyboard.press('Enter');
  await expect(page.locator('#returnIntakeCustomerFacts')).toContainText('010-0000-1234');
  await page.keyboard.press('Enter');
  await expect(page.locator('#returnIntakeCustomerFacts')).toBeHidden();
  await enterScan(field, '0000001');
  await expect(scope.locator('#returnIntakePercent')).toHaveText('50%');
  await expect(scope).toHaveCSS('--scope-fill', '50%');
  await expect(page.locator('#returnIntakeProduct .inspection-product-code')).toHaveCount(2);
  const [meta,product,quantity]=await Promise.all([
    readout.locator('.inspection-product-meta').boundingBox(),
    readout.locator('.product-name-inline').boundingBox(),
    readout.locator('#returnIntakeProgress').boundingBox(),
  ]);
  expect(meta.y+meta.height).toBeLessThanOrEqual(product.y);
  expect(product.y+product.height).toBeLessThanOrEqual(quantity.y);

  const receipt = page.locator('.return-intake-receipt');
  await page.locator('#intakeResultsTrigger').click();
  await expect(page.locator('#intakeResultsPopover')).toBeVisible();
  for (const name of ['예정', '기록', '남음']) {
    const column = receipt.getByRole('columnheader', { name, exact: true });
    await expect(column).toBeVisible();
    expect(parseFloat(await column.evaluate(node => getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(13);
  }
  await receipt.locator('summary').click();
  await expect(receipt.locator('.intake-product-ledger')).toBeHidden();
  await expect(receipt.locator('footer button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#intakeResultsTrigger')).toBeFocused();
  const back = page.getByRole('button', { name: '반송장 스캔으로 돌아가기' });
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.locator('#theme').click();
  await expect(scope).toContainText('50%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await back.click();
  await expect(page.locator('#returnIntakeNotice')).toContainText('기록을 보관했어요');
  await expect(field).toBeFocused();
  await enterScan(field, long.waybill);
  await expect(page.locator('#returnIntakeProgress')).toHaveText('1 / 2 EA');
});

test('mobile intake filters saved records by local day, shows receipt identity and keeps the scan entry', async ({ beam: page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const [profile, data] = workbook();
  await attachReference(page, profile, data);
  await openIntake(page);
  const field = page.locator('#returnIntakeScan'), wheel = page.locator('#returnIntakeDays');
  const log = page.locator('#returnIntakeLog'), count = page.locator('#returnIntakeCount');
  const header = page.locator('#returnIntakeHistory > summary'), search = page.locator('#returnIntakeFilter');
  // Same UTC date, different days at the warehouse (Asia/Seoul).
  await page.clock.setFixedTime(new Date('2026-04-20T14:55:00Z'));
  await enterScan(field, '001235');
  await expect(wheel).toBeHidden();
  await enterScan(field, '0000003');
  await expect(page.locator('#returnIntakeNotice')).toContainText('입고 기록 완료');

  await page.clock.setFixedTime(new Date('2026-04-20T15:05:00Z'));
  await enterScan(page.locator('#beamCommandValue'), '001234');
  await expect(wheel).toBeHidden();
  await enterScan(field, '0000001');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 2 EA');
  await enterScan(field, '0000001');
  await expect(page.locator('#returnIntakeNotice')).toContainText('입고 기록 완료');
  await page.locator('#beamCommandFinishedNext').click();
  await expect(wheel.locator('[aria-current=date]')).toHaveAttribute('data-day', '2026-04-21');
  await expect(count).toHaveText('1건');
  const result = log.locator('details > summary');
  await expect(result).toHaveCount(1);
  await expect(result).toContainText('001234');
  await expect(result).toContainText('RET-101');
  await expect(result).toContainText('Intake Demo');
  await expect(result).toContainText('2 / 2 EA');
  await expect(result.locator('time')).toHaveText('00:05');
  await expect(log).not.toContainText('4월 21일');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(search).toHaveCSS('border-top-left-radius', '999px');
  await expect(wheel.locator('.has-intake')).toHaveCount(2);
  await expect(field).toBeFocused();
  await page.screenshot({path:info.outputPath('intake-calendar-mobile-light.png')});
  await wheel.locator('[data-day="2026-04-20"]').click();
  await expect(result).toHaveCount(1);
  await expect(result).toContainText('001235');
  await expect(result).toContainText('고객명 확인 불가');
  await expect(result).not.toContainText('Intake Demo');
  await expect(result.locator('time')).toHaveText('23:55');
  await search.fill('RET-101');
  await expect(count).toHaveText('0건');
  await expect(log).toContainText('표시할 입고 기록이 없어요.');
  await page.locator('#returnIntakeToday').click();
  await expect(result).toContainText('RET-101');
  const today = wheel.locator('[aria-current=date]');
  await today.press('ArrowLeft');
  await expect(wheel.locator('[aria-pressed=true]')).toHaveAttribute('data-day', '2026-04-20');
  await expect(wheel.locator('[aria-pressed=true]')).toBeFocused();
  await page.locator('#returnIntakeToday').click();
  await expect(result).toContainText('RET-101');
  await header.click();
  await expect(search).toBeHidden();
  await header.click();
  await expect(search).toBeVisible();
  await result.click();
  await expect(log.locator('li')).toHaveCount(2);
  await page.locator('#theme').click();
  await page.screenshot({path:info.outputPath('intake-calendar-mobile-dark.png')});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // Revising the RAW does not rewrite what the worker was originally expected to count.
  await page.reload();
  await attachReference(page, null, workbook('3')[1]);
  await openIntake(page);
  await expect(log.locator('details > summary')).toContainText('2 / 2 EA');
});

test('tied-time B2C receipts keep A-B-A versus A-A-B and original names without RAW', async ({beam:page},info) => {
  await attachReference(page,...workbook('2',false,null,'original'));
  await openIntake(page);
  const field=page.locator('#returnIntakeScan'), target=page.locator('#returnIntakeTarget');
  const firstCode='0000001', secondCode='0000003';
  await enterScan(field,'001234');
  await expect(target).toHaveText('상품 바코드 스캔');
  await enterScan(field,'PRODUCT-A');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 3 EA');
  await page.reload();
  await attachReference(page,null,workbook('2',false,null,'new')[1]);
  await openIntake(page);
  await enterScan(field,'001234');
  await expect(page.locator('#returnIntakeProgress')).toContainText('1 / 3 EA');
  await enterScan(field,'PKG002');
  await expect(page.locator('#returnIntakeNotice')).toContainText('포장재는 건너뛰었어요');
  await enterScan(field,secondCode);
  await expect(page.locator('#returnIntakeProgress')).toContainText('2 / 3 EA');
  await enterScan(field,firstCode);
  await expect(target).toHaveText('반송장번호 스캔');
  await enterScan(page.locator('#beamCommandValue'),'001235');
  await expect(target).toHaveText('상품 바코드 스캔');
  for(const [index,code] of [firstCode,firstCode,secondCode].entries()){
    await enterScan(field,code);
    if(index<2)await expect(page.locator('#returnIntakeProgress')).toContainText(index+1+' / 3 EA');
  }
  await expect(target).toHaveText('반송장번호 스캔');
  await page.reload();
  await page.locator('#beamCommandBrowse').click();
  await openIntake(page);
  const history=page.locator('#returnIntakeLog');
  await expect(history.locator('details')).toHaveCount(2);
  for(const [waybill,names] of [
    ['001234', [/Original jacket/,/Original cap/,/Original jacket/]],
    ['001235', [/New cap name/,/New jacket name/,/New jacket name/]],
  ]){
    const receipt=history.locator('details').filter({hasText:waybill});
    await receipt.locator('summary').click();
    await expect(receipt.locator('ol > li')).toHaveText(names);
    await expect(receipt.locator('ol[reversed]')).toBeVisible();
    await expect(receipt.locator('li time')).toHaveCount(3);
    for(const time of await receipt.locator('li time').all())await expect(time).toHaveAttribute('datetime','2026-04-20T02:30:00.000Z');
  }
  await expect(history).not.toContainText('PKG002');
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:info.outputPath('intake-original-sequence-phone.png'),animations:'disabled'});
});

test.describe('fixed intake dock on a short screen',()=>{
 test.use({viewport:{width:390,height:680},isMobile:true,hasTouch:true});
 test('completion notice keeps the next-waybill dock above the visual viewport edge',async({beam:page})=>{
  await attachReference(page,...workbook());
  await openIntake(page);
  const dock=page.locator('#returnIntakeForm'),field=page.locator('#returnIntakeScan');
  await enterScan(field,'001234');
  await enterScan(field,'0000001');
  const setViewportHeight=(height,top=0)=>page.evaluate(([height,top])=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>height});
   Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>top});
   visualViewport.dispatchEvent(new Event('resize'));
  },[height,top]);
  const dockBottom=async()=>{const box=await dock.boundingBox();return box.y+box.height;};
  await setViewportHeight(425,25);
  await expect.poll(dockBottom).toBeCloseTo(443,0);
  const before=await dock.boundingBox();
  await enterScan(field,'0000001');
  await expect(page.locator('#beamNoticeStrip')).toContainText('입고 기록 완료 · 2 / 2 EA');
  await expect(page.locator('#returnIntakeTarget')).toHaveText('반송장번호 스캔');
  await expect.poll(()=>dock.boundingBox()).toEqual(before);
  await field.blur();
  await expect.poll(dockBottom).toBeCloseTo(443,0);
  await setViewportHeight(680);
  await expect.poll(dockBottom).toBeCloseTo(673,0);
 });
});
