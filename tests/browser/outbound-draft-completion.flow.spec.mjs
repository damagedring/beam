import { expect } from '@playwright/test';
import { clickReceiptAction, chooseOutboundCarton, enterScan, goBeamHome, loadCartons, openCartons, test } from './beam-fixture.mjs';
import { combinedWorkbook } from './reference-fixture.mjs';

async function draftExists(page) {
  return page.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    return createIndexedRecoveryStore(undefined, 'beam-outbound-drafts').hasDraft();
  });
}

// Keep this cross-tab storage test scoped to one real FULL scan. Repeatedly
// installing the full demo on both tabs and after reload competes for its
// test timeout without adding any evidence to the Finish race.
const caseWorkbook = combinedWorkbook({ pickingName: 'Outbound Carton', picking: [
  ['Order ID', 'Carton Label ID', 'Product Barcode', 'SKU', 'Product Name', 'Picked Units', 'Destination Store', 'Verification Unit', 'Units per Case', 'Case Barcode'],
  ['OUT-FULL', 'BOX-FULL', '0001234567890', 'SKU-A', 'Fictional article', '10', 'Fixture store', 'CASE', '10', 'CASE-TEN'],
] });

async function openCaseFixture(page) {
  await loadCartons(page, 'Outbound', caseWorkbook);
  await chooseOutboundCarton(page, 'OUT-FULL', 'BOX-FULL');
}

test('Outbound opens the saved carton and FULL control from unfinished work after reload', async ({beam: page}) => {
  await openCaseFixture(page);
  await page.locator('#cartonScanCase').click();
  await enterScan(page.locator('#cartonScan'),'CASE-TEN');
  await expect.poll(() => draftExists(page)).toBe(true);
  await page.reload();
  await page.locator('#beamUnfinishedWork').click();
  const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'BOX-FULL'});
  await expect(row).toContainText('OUT-FULL');
  await row.getByRole('button',{name:'이어서 작업'}).click();
  await expect(page.locator('#cartonCurrent')).toHaveText('BOX-FULL');
  await expect(page.locator('#cartonScanCase')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(page.locator('#cartonFinish')).toBeDisabled();
  await page.locator('#cartonFile').setInputFiles(caseWorkbook);
  const dialog=page.locator('#cartonImportDialog');
  await dialog.locator('select').selectOption({label:'Outbound Carton'});
  await page.locator('#cartonImportApply').click();
  await expect(dialog.locator('.mapping-fields')).toBeVisible();
  await page.locator('#cartonImportApply').click();
  await expect(page.locator('#cartonFinish')).toBeEnabled();
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect.poll(() => draftExists(page)).toBe(false);
});

test('a local Outbound work copy restores the current attempt and cannot restore after Finish', async ({beam: page},testInfo) => {
  await openCaseFixture(page);
  await page.locator('#cartonScanCase').click();
  await enterScan(page.locator('#cartonScan'),'CASE-TEN');
  await expect.poll(()=>draftExists(page)).toBe(true);
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  const dialog=page.locator('#beamUnfinishedDialog');
  const download=page.waitForEvent('download');
  await dialog.locator('li').filter({hasText:'BOX-FULL'}).getByRole('button',{name:'작업 사본 저장'}).click();
  const path=testInfo.outputPath('outbound-work.json');
  await (await download).saveAs(path);
  await page.reload();
  await page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    const store=createIndexedRecoveryStore(undefined,'beam-outbound-drafts');
    return store.transact('readwrite',(records,finish)=>{
      const request=records.getAllKeys();
      request.onsuccess=()=>{
        for(const key of request.result)
          if(key.startsWith('["outbound-draft",')||key.startsWith('["outbound-actions",'))records.delete(key);
        finish();
      };
    });
  });
  await loadCartons(page,'Outbound',caseWorkbook);
  await chooseOutboundCarton(page,'OUT-FULL','BOX-FULL');
  await expect(page.locator('#cartonScan')).toBeEnabled();
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  const restore=async()=>{
    await page.locator('#beamUnfinishedFile').setInputFiles(path);
    await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  };
  await restore();
  await dialog.locator('li').filter({hasText:'BOX-FULL'}).getByRole('button',{name:'이어서 작업'}).click();
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(page.locator('#cartonScanCase')).toHaveAttribute('aria-pressed','true');
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect.poll(()=>draftExists(page)).toBe(false);
  await page.locator('#outboundNextClose').click();
  await goBeamHome(page);
  await page.locator('#beamUnfinishedWork').click();
  await restore();
  await expect(page.locator('#beamUnfinishedStatus')).toContainText('열 수 없어요');
  expect(await draftExists(page)).toBe(false);
});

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
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  expect(await draftExists(page)).toBe(true);

  await page.reload();
  await openCartons(page, 'Outbound');
  await expect(page.locator('#outboundDrafts')).toHaveCount(0);
  await expect.poll(() => draftExists(page)).toBe(false);
});

test('only the newest tab may Finish an edited FULL draft of the same work', async ({ beam: first, context }) => {
  await openCaseFixture(first);
  await first.locator('#cartonScanCase').click();
  await enterScan(first.locator('#cartonScan'), 'CASE-TEN');
  await expect.poll(() => draftExists(first)).toBe(true);

  const second = await context.newPage();
  await second.clock.setFixedTime(new Date('2026-04-20T02:30:00Z'));
  await second.goto(first.url());
  await openCaseFixture(second);
  await expect(second.locator('#outboundDrafts')).toHaveCount(0);
  const history = second.locator('#cartonHistory');
  await history.getByRole('button', {name: /박스당 수량 수정/}).click();
  const units = history.getByRole('textbox', {name: '박스당 수량'});
  await units.fill('4');
  await units.press('Enter');
  await expect(second.locator('#cartonCount')).toContainText('4 / 전체 예정 10');
  await expect.poll(() => second.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    return createIndexedRecoveryStore(undefined, 'beam-outbound-drafts').hasDraft(entry => entry.events?.[0]?.caseUnitsOverride === 4);
  })).toBe(true);

  await clickReceiptAction(first,'#cartonFinish');
  await expect(first.locator('#cartonFeedback')).toContainText('다른 창에서 이 작업을 변경했어요');
  await expect(first.locator('#cartonScan')).toBeEnabled();
  await expect(first.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(second.locator('#cartonCount')).toContainText('4 / 전체 예정 10');
  expect(await draftExists(second)).toBe(true);
  await clickReceiptAction(second,'#cartonFinish');
  await expect(second.locator('#cartonFeedback')).toContainText('실물 확인 완료');
  await expect.poll(() => draftExists(second)).toBe(false);
  await expect(second.locator('#cartonCount')).toContainText('4 / 전체 예정 10');
  await expect(second.locator('#cartonScan')).toBeDisabled();
  await second.reload();
  // Verify the durable result without reconnecting a RAW that could supply
  // quantities: both the original FULL observation and the edit must survive.
  const saved = await second.evaluate(async () => {
    const load = path => import(new URL(path, document.baseURI));
    const { createInspectionHistory } = await load('platform/inspection-history.js');
    const { defaultInspectionWorkspace } = await load('platform/inspection-completion-record.js');
    const repo = createInspectionHistory(defaultInspectionWorkspace);
    const entries = (await repo.list()).filter(entry => entry.group === 'OUT-FULL' && entry.box === 'BOX-FULL');
    return Promise.all(entries.map(async entry => {
      const record = await repo.read(entry);
      const actions = await repo.readActions(entry, record.evidence, 0);
      return {
        quantities: record.snapshot.items.map(row => row.slice(3, 5)),
        actions: actions.actions.map(({ kind, quantity }) => [kind, quantity]),
      };
    }));
  });
  expect(saved).toEqual([{ quantities: [[10, 4]], actions: [['scan', 10], ['adjust', 4]] }]);
});

test('a second writer waits between the Finish revision read and commit, even if cleanup is interrupted', async ({ beam: first, context }) => {
  await loadCartons(first, 'Outbound');
  await chooseOutboundCarton(first, 'OUT-1', 'BOX-2');
  for (let i = 0; i < 2; i++) await enterScan(first.locator('#cartonScan'), '0001234567890');
  await expect.poll(() => draftExists(first)).toBe(true);

  const second = await context.newPage();
  await second.clock.setFixedTime(new Date('2026-04-20T02:30:00Z'));
  await second.goto(first.url());
  await loadCartons(second, 'Outbound');
  await chooseOutboundCarton(second, 'OUT-1', 'BOX-2');
  await expect(second.locator('#cartonCount')).toContainText('2 / 전체 예정 2');

  await first.evaluate(() => {
    const { get, delete: remove } = IDBObjectStore.prototype;
    window.pendingFinishCheck = true;
    IDBObjectStore.prototype.get = function(key) {
      const request=get.call(this,key);
      if(window.pendingFinishCheck && this.transaction.mode==='readonly' &&
          this.transaction.db.name==='beam-outbound-drafts' && key.startsWith('["outbound-draft",')){
        window.pendingFinishCheck=false;
        const tx=this.transaction, complete=tx.oncomplete;
        tx.oncomplete=event=>{window.releaseFinishCheck=()=>complete.call(tx,event);};
      }
      return request;
    };
    IDBObjectStore.prototype.delete=function(key){
      return this.transaction.db.name==='beam-outbound-drafts'?this.get(key):remove.call(this,key);
    };
  });
  await clickReceiptAction(first,'#cartonFinish');
  await expect.poll(() => first.evaluate(() => typeof window.releaseFinishCheck)).toBe('function');
  await enterScan(second.locator('#cartonScan'), '0001234567890');
  await expect.poll(() => second.evaluate(async () => (await navigator.locks.query()).pending.some(row => row.name.startsWith('beam-checkpoint:')))).toBe(true);
  await first.evaluate(() => window.releaseFinishCheck());
  await expect(first.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect.poll(() => second.evaluate(async () => (await navigator.locks.query()).pending.filter(row => row.name.startsWith('beam-checkpoint:')).length)).toBe(0);
  expect(await second.evaluate(async () => {
    const { createIndexedRecoveryStore } = await import(new URL('platform/indexed-recovery.js', document.baseURI));
    return createIndexedRecoveryStore(undefined, 'beam-outbound-drafts').hasDraft(row => row.events?.length === 3);
  })).toBe(false);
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

test('a failed Outbound opening read retries on the next carton selection', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect.poll(() => draftExists(page)).toBe(true);

  await page.addInitScript(() => {
    const openCursor = IDBObjectStore.prototype.openCursor;
    window.outboundOpeningReads = 0;
    IDBObjectStore.prototype.openCursor = function (range, ...args) {
      if (range && this.transaction.db.name === 'beam-outbound-drafts' && ++window.outboundOpeningReads === 1) {
        throw Error('Synthetic unavailable opening read');
      }
      return openCursor.call(this, range, ...args);
    };
  });
  await page.reload();
  await loadCartons(page, 'Outbound');
  await expect.poll(() => page.evaluate(() => window.outboundOpeningReads)).toBe(1);
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  await expect(page.locator('#cartonPercent')).toHaveText('50%');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  expect(await page.evaluate(() => window.outboundOpeningReads)).toBe(2);
});

test('a delayed draft retry cannot reopen a carton after the operator changes the search', async ({ beam: page }) => {
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect.poll(() => draftExists(page)).toBe(true);

  await page.addInitScript(() => {
    const { openCursor, get } = IDBObjectStore.prototype;
    window.outboundOpeningReads = 0;
    IDBObjectStore.prototype.openCursor = function (range, ...args) {
      if (range && this.transaction.db.name === 'beam-outbound-drafts') {
        if (++window.outboundOpeningReads === 1) throw Error('Synthetic unavailable opening read');
        if (window.outboundOpeningReads === 2) {
          const transaction = this.transaction, complete = transaction.oncomplete;
          transaction.oncomplete = event => {
            window.releaseDraftRead = () => complete.call(transaction, event);
          };
        }
      }
      return openCursor.call(this, range, ...args);
    };
    IDBObjectStore.prototype.get = function (key) {
      if (typeof key === 'string' && key.startsWith('["outbound-draft-completed",')) {
        this.transaction.addEventListener('complete', () => {
          window.draftDispositionConfirmed = true;
        }, { once:true });
      }
      return get.call(this, key);
    };
  });
  await page.reload();
  await loadCartons(page, 'Outbound');
  await expect.poll(() => page.evaluate(() => window.outboundOpeningReads)).toBe(1);
  const query = page.locator('#cartonQuery');
  await query.fill('OUT-1');
  await query.press('Enter');
  await page.locator('.outbound-carton').filter({ hasText:'BOX-2' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.releaseDraftRead)).toBe('function');
  await query.fill('OUT-2');
  await page.evaluate(() => window.releaseDraftRead());
  await expect.poll(() => page.evaluate(() => window.draftDispositionConfirmed)).toBe(true);
  await expect(query).toHaveValue('OUT-2');
  await expect(page.locator('#cartonInspection')).toBeHidden();
  await expect(page.locator('#cartonCurrent')).toBeEmpty();

  await chooseOutboundCarton(page, 'OUT-1', 'BOX-2');
  await expect(page.locator('#cartonPercent')).toHaveText('50%');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
});
