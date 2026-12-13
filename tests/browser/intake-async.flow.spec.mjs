import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('intake keeps deferred saves with their original context across navigation and reference changes', async ({ beam: page }) => {
  const result = await page.evaluate(async () => {
    const { attachReturnIntake } = await import(new URL('features/returns/intake.js', document.baseURI));
    function createHarness() {
      // The Results disclosure needs a browsing context (viewport and resize
      // observation). Give the isolated DOM that context without loading Beam
      // twice or changing the deferred storage adapter below.
      const frame = document.createElement('iframe');
      frame.hidden = true;
      document.body.append(frame);
      const doc = frame.contentDocument;
      for (const id of ['returnIntake', 'returnAsnLookup', 'beamFindFold']) {
        doc.body.append(doc.importNode(document.getElementById(id), true));
      }
      const $ = id => doc.getElementById(id);
      const raw = [{ receipt: 'ASN-1', sku: 'SKU', barcode: 'CODE', qty: 1, returnTracking: '1234' }];
      const catalog = [{ sku: 'SKU', barcode: 'CODE', intakeItemType: 'PRODUCT' }];
      let context = { raw, catalog, profile: 'profile' }, finish, fail, savedPlan, savedProfile;
      const store = {
        read: async () => null,
        append(profile, plan) {
          savedProfile = profile;
          savedPlan = plan;
          return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
        },
        list: async () => [], events: async () => [], prune: async () => {},
      };
      const intake = attachReturnIntake({ store, document: doc, isEnglish: () => true,
        scope: () => context, findWaybills: () => ['ASN-1'], lookupRows: () => raw,
        focus() {}, refreshLookup() {}, customerFor: () => 'Test', orderFacts: () => ({}), notifyComplete() {}, allowed: () => true, isVisible: () => true });
      intake.update();
      intake.open();
      return { $, intake, savedPlan: () => savedPlan, savedProfile: () => savedProfile,
        changeReference() { context = { raw: [...raw], catalog, profile: 'new-profile' }; intake.update(); },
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
    hidden.intake.leave();
    hidden.finish();
    await hiddenScan.operation;
    hidden.intake.open();

    const changed = createHarness();
    await submit(changed, '1234');
    const changedScan = await submit(changed, 'CODE', false);
    changed.changeReference();
    changed.finish();
    await changedScan.operation;

    const failed = createHarness();
    await submit(failed, '1234');
    const failedScan = await submit(failed, 'CODE', false);
    failed.intake.leave();
    failed.fail();
    await failedScan.operation;
    failed.intake.open();
    return {
      hiddenTarget: hidden.$('returnIntakeTarget').textContent,
      hiddenNotice: hidden.$('returnIntakeNotice').textContent,
      changedTarget: changed.$('returnIntakeTarget').textContent,
      changedNotice: changed.$('returnIntakeNotice').textContent,
      capturedReceipt: changed.savedPlan().receipt,
      capturedProfile: changed.savedProfile(),
      failedNotice: failed.$('returnIntakeNotice').textContent,
    };
  });
  expect(result.hiddenTarget).toBe('Scan return waybill');
  expect(result.hiddenNotice).toContain('Intake complete');
  expect(result.changedTarget).toBe('Scan return waybill');
  expect(result.changedNotice).toContain('Reference data changed');
  expect(result.capturedReceipt).toBe('ASN-1');
  expect(result.capturedProfile).toBe('profile');
  expect(result.failedNotice).toContain('Could not save');
});
