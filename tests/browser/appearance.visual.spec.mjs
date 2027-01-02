import { expect } from '@playwright/test';
import { expectDesktopAppearance } from './observed-raster.mjs';
import { goBeamHome, clickReceiptAction, closeScopeReceipt, enterScan, loadCartons, loadReturnsFixture, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

async function loadReturnsAppearance(page) {
  await loadReturnsFixture(page);
  // Open Returns from Home with unsaved work, matching the recorded view.
  const availability = page.locator('#availabilityToggle');
  await availability.press('Space');
  await availability.press('Space');
  await goBeamHome(page, 'keyboard');
  await page.locator('#beamCommandBrowse').press('Space');
}

test('UX-28/30 desktop home and settings', async ({ beam: page }) => {
  await page.evaluate(() => document.fonts.ready);
  await expectDesktopAppearance(page, 'home.png');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expectDesktopAppearance(page, 'settings.png');
});

test('UX-22/28 Returns inspection in both themes', async ({ beam: page }) => {
  await loadReturnsAppearance(page);
  await openReturnsFixtureOrder(page);
  await enterScan(page.locator('#barcode'), '0012345678901');
  await page.locator('#beamWorkName').hover();
  await page.evaluate(() => document.fonts.ready);
  await expect.soft(page).toHaveScreenshot('returns-light.png');
  await page.locator('#theme').click();
  await expect.soft(page).toHaveScreenshot('returns-dark.png');
});

test('UX-22/28 Outbound receipt, identity and label preview', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await page.evaluate(() => document.fonts.ready);
  await expectDesktopAppearance(page, 'outbound-receipts.png');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  const ticket=page.locator('.outbound-ticket-dialog');
  await expect(ticket).toBeVisible();
  await expect(ticket.locator('.outbound-carton')).toHaveCount(2);
  await expect(ticket.locator('.outbound-carton').first()).toContainText('BOX-1');
  await expect(ticket.locator('.outbound-carton').last()).toContainText('BOX-2');
  await page.evaluate(() => document.fonts.ready);
  await expectDesktopAppearance(page, 'outbound-expanded-receipt.png');
  await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect.soft(page).toHaveScreenshot('outbound-inspection.png');
  await clickReceiptAction(page,'#cartonLabelTrigger');
  const paper = page.locator('#productLabelPaper');
  const rotate = page.locator('#productLabelRotate');
  await expect(paper).toBeFocused();
  await expect(paper).toHaveCSS('height', '44px');
  await expect(rotate).toHaveCSS('height', '44px');
  await paper.click({ trial: true });
  await rotate.click({ trial: true });
  // Capture the opened dialog without the launch pointer hovering a control.
  await page.mouse.move(0,0);
  await page.evaluate(() => document.fonts.ready);
  await expectDesktopAppearance(page, 'outbound-labels.png');
  await page.locator('#productLabelClose').click();
  await closeScopeReceipt(page,'outbound');
  // The close handler clears the preview and returns focus before scanning resumes.
  await expect(page.locator('#productLabelPreview')).toBeEmpty();
  for (let i = 0; i < 3; i++) await enterScan(page.locator('#cartonScan'), '0001234567890');
  await enterScan(page.locator('#cartonScan'), 'fictional-unknown');
  await expect(page.locator('#cartonMeter')).toHaveAttribute('data-phase', 'excess');
  await expect(page.locator('#cartonMeter')).toHaveCSS('color', await page.locator('#outboundOrderMeter').evaluate(m => getComputedStyle(m).color));
  const flaggedFolder=page.locator('#cartonLastItem');
  await expect(flaggedFolder).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  expect(await flaggedFolder.evaluate(el=>getComputedStyle(el,'::before').borderTopRightRadius)).toBe('13px');
  const capsule=page.locator('#cartonScopeCapsule');
  await expect(capsule.locator('#cartonProgressMarkers button')).toBeVisible();
  await expect(page.locator('#cartonProgressTrack button')).toHaveCount(0);
  await expect(capsule).toHaveCSS('background-image', /rgb\(249, 180, 184\)/);
  await expect(page.locator('#cartonProgressMarkers button')).toHaveCount(1);
  await expect(page.locator('#cartonCount')).toContainText('초과 1 + 확인 필요 1');
  const exposeExcess=async()=>{
    await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
    await expect(page.getByRole('region',{name:'고정된 스캔'}).locator('td[data-cell-state=excess]')).toBeInViewport({ratio:.9});
    await expect(page.getByRole('region',{name:'고정된 스캔'}).locator('td[data-cell-state=unknown]')).toBeInViewport({ratio:.9});
  };
  await exposeExcess();
  await expectDesktopAppearance(page, 'outbound-excess.png');
  await page.locator('#theme').click();
  await exposeExcess();
  await expect(capsule).toHaveCSS('background-image', /rgb\(110, 43, 51\)/);
  await expect.soft(page).toHaveScreenshot('outbound-excess-dark.png');
});

test.describe('1280 × 720 viewport', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('UX-24/25 Returns paper and folder presentation at working width', async ({ beam: page }) => {
    await loadReturnsAppearance(page);
    const query = page.locator('#beamQuery');
    await query.fill('가상 거래처');
    await expect(query).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    await expect.soft(page).toHaveScreenshot('returns-folders.png');
    await query.press('Enter');
    await page.locator('#beamFolderReceiptOpen').press('Space');
    const receipt = page.locator('#beamFolderReceiptDialog');
    await expect(receipt).toBeVisible();
    await expect(receipt.getByRole('columnheader')).toHaveText(['상품','수량']);
    await page.evaluate(() => document.fonts.ready);
    // Same-content Linux renders differ at two small table-label glyphs.
    // Bound that comparison without widening any other snapshot.
    await expect.soft(page).toHaveScreenshot('returns-folder-receipt.png', {threshold:0.12,maxDiffPixels:48});
    await page.keyboard.press('Escape');
    await expect(page.locator('#beamFolderReceiptOpen')).toBeFocused();
  });
});

test.describe('touch viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('UX-26/28 coarse-pointer home and search', async ({ beam: page }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await page.evaluate(() => document.fonts.ready);
    await expect.soft(page).toHaveScreenshot('phone-home.png');
    await page.locator('#beamCommandBrowse').tap();
    await expect(page.locator('#beamQuery')).not.toBeFocused();
    await expect.soft(page).toHaveScreenshot('phone-search.png');
    await page.locator('#beamQuery').tap();
    await expect(page.locator('#beamQuery')).toBeFocused();
  });

  test('UX-27 phone ASN capsule keeps its own focus and progress roles', async ({ beam: page }) => {
    await expect(page.locator('#mobileExpectedQuantities')).toHaveCount(0);
    const data = { raw: [{ receipt: 'PHONE-ORDER', seller: '가상 센터', external: 'P-01',
      barcode: '00001', sku: 'P-001', name: '가상 상품 · A deliberately long product name for the quantity sheet', qty: 3 }], sku: [], loc: [] };
    await page.locator('#backup').setInputFiles({ name: 'phone-work.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, data, scans: [], receipt: 'PHONE-ORDER' })) });
    const trigger = page.locator('#activeOrderInfo');
    await trigger.tap();
    await expect(page.locator('#orderInfoClose')).toBeFocused();
    await expect(page.locator('#orderInfoPopover .comparison-ledger')).toContainText('P-001');
    await page.evaluate(() => document.fonts.ready);
    await expect.soft(page).toHaveScreenshot('phone-quantities.png');
    await page.locator('#orderInfoClose').tap();
    await expect(trigger).toBeFocused();
  });
});
