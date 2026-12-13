import { expect } from '@playwright/test';
import { clickReceiptAction, openScopeReceipt, closeScopeReceipt, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, openCartons, test } from './beam-fixture.mjs';
import { combinedWorkbook } from './reference-fixture.mjs';

const location = 'LOC-PASTE', cartonA = 'BOX-A', cartonB = 'BOX-B';
const codeA = '0001234567890', codeB = '0009876543210', secondSku = 'SKU-SECOND';
const altCode = '0008888999999', rogue = '0000000000999';
const workbook = combinedWorkbook({ inventory: [
  ['Location', 'Carton ID', 'Barcode', 'SKU', 'Product Name', 'Brand', 'Quantity'],
  [location, cartonA, codeA, 'SKU-FIRST', 'Paste demo A', 'Synthetic', 3],
  [location, cartonA, codeB, secondSku, 'Paste demo B', 'Synthetic', 1],
  [location, cartonB, altCode, 'SKU-ALT', 'Other carton product', 'Synthetic', 1],
  ['LOC-BULK', 'BOX-BULK', codeA, 'SKU-FIRST', 'Paste demo A', 'Synthetic', 2499],
  ['LOC-BULK', 'BOX-BULK', codeB, secondSku, 'Paste demo B', 'Synthetic', 1],
] });

async function loadWorkbook(page) {
  await openCartons(page, 'Inventory');
  await page.locator('#cartonFile').setInputFiles(workbook);
  const dialog = page.locator('#cartonImportDialog');
  await dialog.locator('select').selectOption({ label: 'Inventory Cartons' });
  await page.locator('#cartonImportApply').click();
  await expect(dialog.locator('.mapping-fields')).toBeVisible();
  await page.locator('#cartonImportApply').click();
}

const input = page => page.locator('#inventoryScanPasteInput');
const apply = page => page.locator('#inventoryScanPasteApply');
const launcher = page => page.locator('#cartonPasteScans');
const dialog = page => page.locator('#inventoryScanPasteDialog');
const scans = page => page.locator('#cartonHistory .inspection-scan-ordinal');
async function clipboard(page, text) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await input(page).fill('');
  await input(page).press('Control+v');
  await expect(input(page)).toHaveValue(text.replace(/\r\n?/g, '\n'));
}

async function latestDraftSize(page) {
  return page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    const store = createIndexedRecoveryStore(undefined, 'beam-inspection-completions');
    return store.transact('readonly', (records, finish) => {
      const all = records.getAll();
      all.onsuccess = () => finish(all.result.find(row => row.kind === 'inventory-checkpoint')?.events.length ?? 0);
    });
  });
}

async function getCompletions(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('beam-inspection-completions');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const all = await new Promise((resolve, reject) => {
        const items = db.transaction('drafts').objectStore('drafts').getAll();
        items.onsuccess = () => resolve(items.result);
        items.onerror = () => reject(items.error);
      });
      return all.filter(record => record.status === 'complete' && Array.isArray(record.events));
    } finally { db.close(); }
  });
}

test('UX-20 Excel clipboard appends exactly once in typed scan order and survives Finish retry', async ({ beam: page }, info) => {
  await loadWorkbook(page);
  await chooseInventoryScope(page, location);
  await expect(launcher(page)).toBeEnabled();
  await enterScan(page.locator('#cartonScan'), codeA);
  await page.locator('#cartonScan').fill('UNSUBMITTED');
  await clickReceiptAction(page,'#cartonPasteScans');
  await expect(input(page)).toBeFocused();
  await expect(page.locator('#inventoryScanPasteScope')).toHaveText(location+' · Location 전체');

  await clipboard(page, codeA+'\t2\r\n'+secondSku);
  await expect(page.locator('#inventoryScanPasteStatus')).toHaveText(/열이 여러 개/);
  await expect(apply(page)).toBeDisabled();
  await expect(scans(page)).toHaveCount(1);

  await clipboard(page, codeA);
  await input(page).press('End');
  await input(page).press('Enter');
  await expect(input(page)).toHaveValue(codeA+'\n');
  await clipboard(page, codeA+'\r\n'+codeA+'\r\n\r\n'+secondSku+'\t\r\n'+altCode);
  await expect(page.locator('#inventoryScanPasteStatus')).toHaveText('4줄 추가 가능');

  await apply(page).focus();
  await page.keyboard.type(codeA+'\n');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await expect(scans(page)).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('paste-dialog-desktop.png') });

  await apply(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect(launcher(page)).toBeFocused();
  await expect(input(page)).toHaveValue('');
  await expect(page.locator('#cartonScan')).toHaveValue('UNSUBMITTED');
  await expect(scans(page)).toHaveCount(5);
  await expect(page.locator('#cartonLast')).toHaveText('Other carton product');
  await expect(page.locator('#cartonCount')).toContainText('5 / 5');
  await expect(await getCompletions(page)).toEqual([]);

  await expect.poll(() => latestDraftSize(page)).toBe(5);

  // A rejected persistence transaction is recoverable with Finish, not by pasting again.
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const tx = transaction.call(this, stores, mode, options);
      if (this.name === 'beam-inspection-completions' && mode === 'readwrite') {
        IDBDatabase.prototype.transaction = transaction;
        queueMicrotask(() => tx.abort());
      }
      return tx;
    };
  });
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toContainText('저장하지 못했어요');
  await expect(scans(page)).toHaveCount(5);
  await expect(page.locator('#cartonFinish')).toBeEnabled();
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect(launcher(page)).toBeDisabled();
  const saved = await getCompletions(page);
  expect(saved).toHaveLength(1);
  expect(saved[0].events.map(e => [e.value, e.unit])).toEqual([
    [codeA, 'each'], [codeA, 'each'], [codeA, 'each'], [secondSku, 'each'], [altCode, 'each'],
  ]);
  expect(new Set(saved[0].events.map(e => e.id)).size).toBe(5);

  await page.reload();
  await loadWorkbook(page);
  await chooseInventoryScope(page, location);
  await expect(scans(page)).toHaveCount(5);
  await expect(page.locator('#cartonScan')).toBeDisabled();
  await expect(launcher(page)).toBeDisabled();
  await chooseInventoryScope(page, location, cartonA);
  await expect(launcher(page)).toBeDisabled();
  await expect(scans(page)).toHaveCount(0);
  expect(await getCompletions(page)).toEqual(saved);
});

test.describe('touch inventory carton', () => {
  test.use({ viewport: { width: 320, height: 815 }, isMobile: true, hasTouch: true });

  test('UX-20 mobile carton paste keeps exceptions in scope and supports undo without altering another carton', async ({ beam: page }, info) => {
    await loadWorkbook(page);
    await chooseInventoryScope(page, location, cartonA);
    await expect(launcher(page)).toBeEnabled();
    await clickReceiptAction(page,'#cartonPasteScans','tap');
    await expect(page.locator('#inventoryScanPasteScope')).toHaveText(location+' · '+cartonA);
    await clipboard(page, codeA+'\n'+altCode+'\n'+rogue);
    const bounds = await dialog(page).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(320);
    for (const selector of ['#inventoryScanPasteApply', '#inventoryScanPasteCancel']) {
      const action = await page.locator(selector).boundingBox();
      expect(action.height).toBeGreaterThanOrEqual(44);
      expect(action.x+action.width).toBeLessThanOrEqual(320);
    }
    await page.screenshot({ path: info.outputPath('paste-dialog-mobile-light.png') });
    await apply(page).tap();
    const pins=page.getByRole('region',{name:'고정된 스캔',exact:true});
    const pinned=pins.locator('.inspection-scan-ordinal');
    await expect(scans(page)).toHaveText(['1']);
    await expect(pinned).toHaveText(['2','3']);
    await expect(pinned.last()).toHaveAttribute('data-verdict','unknown');
    await expect(pins.locator('tbody tr').first()).toContainText(altCode);
    await expect(pins.locator('tbody tr').last()).toContainText(rogue);
    await expect(page.locator('#cartonCount')).toContainText('1 / 4');
    await expect(page.locator('#cartonRows')).toContainText(altCode);
    await expect(page.locator('#cartonRows')).toContainText(rogue);
    await expect(page.locator('#beamNoticeStrip')).toContainText('3개 추가 · 2개 미예정');
    await closeScopeReceipt(page,'inventory');
    await page.locator('#cartonUndo').tap();
    await expect(scans(page)).toHaveText(['1']);
    await expect(pinned).toHaveText(['2']);
    await expect(page.locator('#cartonRows')).not.toContainText(rogue);
    await expect(page.locator('#cartonRows')).toContainText(altCode);
    await page.locator('#theme').tap();
    await clickReceiptAction(page,'#cartonPasteScans','tap');
    await expect(input(page)).toHaveValue('');
    await clipboard(page, codeB);
    await page.screenshot({ path: info.outputPath('paste-dialog-mobile-dark.png') });
    await page.locator('#inventoryScanPasteCancel').tap();
    await expect(scans(page)).toHaveText(['1']);
    await expect(pinned).toHaveText(['2']);
    await chooseInventoryScope(page, location, cartonB);
    await expect(scans(page)).toHaveCount(0);
    await expect(pins).toHaveCount(0);
    await expect(launcher(page)).toBeEnabled();
  });
});

test('Excel history input is not exposed in Outbound with the shared inspection console', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  await expect(page.locator('#cartonScan')).toBeEnabled();
  await expect(launcher(page)).toBeHidden();
});

test('paste control and dialog have English labels, do not apply on Escape, and clear clipboard on re-open', async ({ beam: page }) => {
  await loadWorkbook(page);
  await chooseInventoryScope(page, location);
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  if (await page.locator('#fileMenuPanel').isVisible()) await page.locator('#fileMenuButton').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#outboundScopePopover')).toBeHidden();
  const button = page.getByRole('button', { name: 'Paste Excel scans' });
  await expect(button).toHaveAttribute('title', 'Paste Excel scans');
  await button.click();
  await expect(page.getByRole('dialog', { name: 'Paste scan history' })).toBeVisible();
  await expect(page.locator('#inventoryScanPasteScope')).toHaveText(location+' · Whole location');
  await clipboard(page, codeA);
  await expect(page.getByRole('button', { name: 'Add scans' })).toBeEnabled();
  await input(page).press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
  await expect(scans(page)).toHaveCount(0);
  await button.click();
  await expect(input(page)).toHaveValue('');
  await expect(apply(page)).toBeDisabled();
  await clipboard(page, codeA);
  await apply(page).press('Control+Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(scans(page)).toHaveCount(1);
});

test('a 2,500-line Excel paste saves and reloads without truncation; 2,501 adds nothing', async ({ beam: page }) => {
  const rows = [...Array(2499).fill(codeA), secondSku];
  const text = rows.join('\r\n');
  await loadWorkbook(page);
  await chooseInventoryScope(page, 'LOC-BULK', 'BOX-BULK');
  await clickReceiptAction(page,'#cartonPasteScans');
  await clipboard(page, text + '\r\n' + codeA);
  await expect(page.locator('#inventoryScanPasteStatus')).toHaveText(/2,500줄까지/);
  await expect(apply(page)).toBeDisabled();
  await expect(scans(page)).toHaveCount(0);

  await clipboard(page, text);
  await expect(page.locator('#inventoryScanPasteStatus')).toHaveText('2,500줄 추가 가능');
  await apply(page).click();
  await expect(page.locator('#cartonCount')).toContainText('2,500 / 2,500');
  await expect(page.locator('#cartonLast')).toHaveText('Paste demo B');
  await expect.poll(() => latestDraftSize(page)).toBe(2500);
  await page.reload();
  await loadWorkbook(page);
  await chooseInventoryScope(page, 'LOC-BULK', 'BOX-BULK');
  await expect(page.locator('#cartonCount')).toContainText('2,500 / 2,500');
  await expect(launcher(page)).toBeEnabled();
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  const [saved] = await getCompletions(page);
  expect(saved.events.map(event => event.value)).toEqual(rows);
  expect(new Set(saved.events.map(event => event.id)).size).toBe(2500);

  await page.reload();
  await loadWorkbook(page);
  await chooseInventoryScope(page, 'LOC-BULK', 'BOX-BULK');
  await expect(page.locator('#cartonCount')).toContainText('2,500 / 2,500');
  await expect(launcher(page)).toBeDisabled();
});
