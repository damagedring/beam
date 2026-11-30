import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('intake keeps deferred saves with their original context across navigation and reference changes', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const { attachReturnIntake } = await import(new URL('features/returns/intake.js', document.baseURI));
    function createHarness() {
      const doc = document.implementation.createHTMLDocument('Intake fixture');
      doc.body.innerHTML = `
        <div id="returnIntakeModes"></div><button id="returnLookupMode"></button><button id="returnIntakeMode"></button>
        <div id="returnAsnLookup"></div><div id="returnIntake"></div>
        <form id="returnIntakeForm"><input id="returnIntakeScan"><button></button></form>
        <span id="returnIntakeTarget"></span><span id="returnIntakeNotice"></span><span id="returnIntakeProgress"></span>
        <button id="returnIntakeCancel"></button><details id="returnIntakeHistory"><summary>History</summary></details>
        <input id="returnIntakeFilter"><div id="returnIntakeLog"></div><span id="returnIntakeReference"></span>`;
      const $ = id => doc.getElementById(id);
      const raw = [{ receipt: 'ASN-1', sku: 'SKU', barcode: 'CODE', qty: 1, returnTracking: '1234' }];
      const catalog = [{ sku: 'SKU', barcode: 'CODE', intakeItemType: 'PRODUCT' }];
      let context = { raw, catalog, profile: 'profile' }, finish, fail, savedPlan;
      const store = {
        read: async () => null,
        append(_profile, plan) {
          savedPlan = plan;
          return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
        },
        list: async () => [], events: async () => [], prune: async () => {},
      };
      const intake = attachReturnIntake({ store, document: doc, isEnglish: () => true,
        scope: () => context, findWaybills: () => ['ASN-1'], lookupRows: () => raw,
        focus() {}, refreshLookup() {}, allowed: () => true, isVisible: () => true });
      intake.update(true);
      $('returnIntakeMode').onclick();
      return { $, intake, savedPlan: () => savedPlan,
        changeReference() { context = { raw: [...raw], catalog, profile: 'new-profile' }; intake.update(true); },
        finish() { finish({ status: 'recorded', record: { recorded: 1 } }); },
        fail() { fail(Error('Storage failed')); } };
    }
    const submit = async (harness, value, wait = true) => {
      harness.$('returnIntakeScan').value = value;
      const operation = harness.$('returnIntakeForm').onsubmit({ preventDefault() {} });
      if (wait) await operation;
      return { operation };
    };

    const hidden = createHarness();
    await submit(hidden, '1234');
    const hiddenScan = await submit(hidden, 'CODE', false);
    hidden.$('returnLookupMode').onclick();
    hidden.finish();
    await hiddenScan.operation;
    hidden.$('returnIntakeMode').onclick();

    const changed = createHarness();
    await submit(changed, '1234');
    const changedScan = await submit(changed, 'CODE', false);
    changed.changeReference();
    changed.finish();
    await changedScan.operation;

    const failed = createHarness();
    await submit(failed, '1234');
    const failedScan = await submit(failed, 'CODE', false);
    failed.$('returnLookupMode').onclick();
    failed.fail();
    await failedScan.operation;
    failed.$('returnIntakeMode').onclick();
    return {
      hiddenTarget: hidden.$('returnIntakeTarget').textContent,
      hiddenNotice: hidden.$('returnIntakeNotice').textContent,
      changedTarget: changed.$('returnIntakeTarget').textContent,
      changedNotice: changed.$('returnIntakeNotice').textContent,
      capturedReceipt: changed.savedPlan().receipt,
      failedNotice: failed.$('returnIntakeNotice').textContent,
    };
  });
  expect(result.hiddenTarget).toBe('Scan return waybill');
  expect(result.hiddenNotice).toContain('Intake complete');
  expect(result.changedTarget).toBe('Scan return waybill');
  expect(result.changedNotice).toContain('Reference data changed');
  expect(result.capturedReceipt).toBe('ASN-1');
  expect(result.failedNotice).toContain('Could not save');
});
