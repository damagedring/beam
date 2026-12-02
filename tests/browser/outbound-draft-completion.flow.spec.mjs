import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, loadCartons, openCartons, test } from './beam-fixture.mjs';

async function draftExists(page) {
  return page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    return createIndexedRecoveryStore(undefined, 'beam-outbound-drafts').hasDraft();
  });
}

async function openCaseFixture(page) {
  await page.getByRole('button', {name: 'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', {name: '도움말 · 예제'});
  await help.getByRole('button', {name: 'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', {name: '닫기', exact: true}).click();
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
}

test('a durable Finish never reopens the exact checkpoint left by interrupted cleanup', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  for (let i = 0; i < 2; i++) await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect.poll(() => draftExists(page)).toBe(true);
  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      return this.transaction.db.name === 'beam-outbound-drafts' ? this.get(key) : remove.call(this, key);
    };
  });
  await page.locator('#cartonFinish').click();
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  expect(await draftExists(page)).toBe(true);

  await page.reload();
  await openCartons(page, 'Outbound');
  await expect(page.locator('#outboundDrafts')).toBeHidden();
  await expect.poll(() => draftExists(page)).toBe(false);
});

test('a second tab keeps the edited FULL draft when an older quantity is completed', async ({ beam: first, context }) => {
  await openCaseFixture(first);
  await chooseOutboundCarton(first, 'CL-OB-DEMO-TRY', 'TRY-02');
  await first.locator('#cartonScanCase').click();
  await enterScan(first.locator('#cartonScan'), 'CLCASE00110');
  await expect.poll(() => draftExists(first)).toBe(true);

  const second = await context.newPage();
  await second.clock.setFixedTime(new Date('2026-04-20T02:30:00Z'));
  await second.goto(first.url());
  await openCaseFixture(second);
  const drafts = second.locator('#outboundDrafts');
  await drafts.locator('summary').click();
  await drafts.getByRole('button', {name: 'TRY-02'}).click();
  const history = second.locator('#cartonHistory');
  await history.getByRole('button', {name: /박스당 수량 수정/}).click();
  const units = history.getByRole('textbox', {name: '박스당 수량'});
  await units.fill('4');
  await units.press('Enter');
  await expect(second.locator('#cartonCount')).toContainText('4 / 전체 예정 10');
  await expect.poll(() => second.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    return createIndexedRecoveryStore(undefined, 'beam-outbound-drafts').hasDraft(entry => entry.events[0].caseUnitsOverride === 4);
  })).toBe(true);

  await first.locator('#cartonFinish').click();
  await expect(first.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await second.locator('#cartonBack').click();
  await second.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await second.locator('.outbound-carton[title="TRY-02"]').click();
  await expect(second.locator('#cartonFeedback')).toContainText('현재 입력이 달라요');
  await expect(second.locator('#cartonCount')).toContainText('4 / 전체 예정 10');
  await expect(second.locator('#cartonFinish')).toBeDisabled();
  await expect(second.locator('#cartonReport')).toBeDisabled();
  expect(await draftExists(second)).toBe(true);
});

test('an earlier interpretation migrates compatible content once with its original retention time', async ({ beam: page }) => {
  const states = await page.evaluate(async () => {
    const module = path => import(new URL(path, document.baseURI));
    const { createInspectionCompletionStore } = await module('platform/inspection-completions.js');
    const { createIndexedRecoveryStore } = await module('platform/indexed-recovery.js');
    const { defaultInspectionWorkspace } = await module('platform/inspection-completion-record.js');
    const store = createIndexedRecoveryStore(undefined, 'beam-fixture-reference-migration');
    const repo = createInspectionCompletionStore({ store });
    const reference = { workspaceId: defaultInspectionWorkspace, workflow: 'outbound', workbookId: 'raw' };
    const previous = await repo.resume({ ...reference, referenceId: 'earlier' });
    const old = { ...previous, groupId: 'ORDER', box: 'BOX' };
    const event = { id: 'scan', value: '0001', at: Date.now(), unit: 'each' };
    const completedAt = new Date(Date.now() - 86400000).toISOString();
    await repo.commit(old, { id: 'completion', revision: 'revision', completedAt, outcome: 'matched', events: [event] },
      { covered: 1, excess: 0, unverified: 0 });
    const current = await repo.resume({ ...reference, referenceId: 'expanded', previousReferenceId: 'earlier' });
    const other = await repo.resume({ ...reference, referenceId: 'alternate', previousReferenceId: 'earlier' });
    const scoped = run => ({ ...run, groupId: old.groupId, box: old.box });
    const project = (box, events, precedingInterpretation) => box === old.box && events[0].id === event.id && precedingInterpretation
      ? { covered: 1, excess: 0, unverified: 0 }
      : null;
    const incompatible = await repo.inspect(scoped(other), [], () => null);
    const migrated = await repo.inspect(scoped(current), [], project);
    const later = await repo.inspect(scoped(other), [], project);
    const checkpoint = {key:'draft',revision:'owned-by-resuming-tab'};
    const before = await repo.outboundDraftDisposition(reference.workspaceId,[checkpoint]);
    const linked = await repo.associateFinishedDrafts(scoped(current),migrated.record.revision,[checkpoint]);
    const after = await repo.outboundDraftDisposition(reference.workspaceId,[checkpoint]);
    const wrongRevision = await repo.associateFinishedDrafts(scoped(current),'other-revision',[checkpoint]);
    return {
      before:before.completed.has(checkpoint.revision),linked,
      after:after.completed.has(checkpoint.revision),wrongRevision,
      issue: incompatible.issue, timestamp: migrated.record?.completedAt, expected: completedAt,
      originals: (await repo.readHistorical(old)).events, migrated: migrated.record?.events,
      later: later.record,
    };
  });
  expect(states.issue).toBe('legacy-interpretation');
  expect(states.timestamp).toBe(states.expected);
  expect(states.migrated).toEqual(states.originals);
  expect(states.later).toBeNull();
  expect([states.before,states.linked,states.after,states.wrongRevision]).toEqual([false,true,true,false]);
});
