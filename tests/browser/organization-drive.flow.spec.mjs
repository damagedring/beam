import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createOrganizationDriveRouter} from '../../server/organization-drive.mjs';
import {digest, organizationDriveError} from '../../server/organization-drive-provider.mjs';
import {beamContentPolicy} from '../../tools/browser-policy.mjs';
import { goBeamHome, clickReceiptAction, chooseInventoryScope, chooseOutboundCarton, enterScan, leaveFinishedLauncher, openCartons } from './beam-fixture.mjs';
import {binding, config, denied, event, organization, origin, profile, sibling, syntheticProvider, workerA, workerB} from '../fixtures/organization-drive.mjs';

import {historyBytes, historyStream} from '../../src/platform/organization-history.js';

const enabled = process.env.BEAM_ORGANIZATION_DRIVE === '1';
const entry = origin + '/beam/?organization=' + organization;
const apiPrefix = '/integrations/organization-drive/';
const files = name => fileURLToPath(new URL('../fixtures/' + name, import.meta.url));
const type = {js: 'text/javascript', html: 'text/html', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', webp: 'image/webp'};
const visibleProfile = page => page.locator('[data-reference-kind=profile] strong');
const status = page => page.locator('#organizationDriveStatus');
const profileDocument = name => {
  const headerNames = {
    receipt: 'Intake ID', external: 'Public Ref', returnChannel: 'Segment', returnTracking: 'Waybill',
    barcode: 'Item barcode', sku: 'Item code', name: 'Item title', qty: 'Units planned', seller: 'Shop', customerName: 'Recipient',
  };
  const headers = {id: 'Carton ID', barcode: 'Barcode', sku: 'SKU', name: 'Product Name', brand: 'Brand', qty: 'Quantity'};
  return JSON.stringify({
    version: 1, active: 'organization', profiles: {organization: {
      name, paste: {}, file: {raw: {version: 1, kind: 'raw', sheetName: 'Fictional Returns',
        signature: Object.values(headerNames), headerNames, returnChannelReviewed: true,
        returnChannelValues: {b2b: ['WHOLE'], b2c: ['HOME'], exact: true},
      }},
      cartonMappings: {
        outbound: {sheet: 'Outbound Carton', headers: {receipt: 'Order ID', ...headers}},
        inventory: {sheet: 'Inventory Carton', headers: {receipt: 'Location', ...headers}},
      },
    }},
  });
};

async function syntheticBrowser(browser, router, actor, cancelFirst = false) {
  const context = await browser.newContext({serviceWorkers: 'block', timezoneId: 'UTC', viewport: {width: 390, height: 844}});
  const consents = [], errors = [], outside = [], requests = [];
  let currentActor = actor, cancel = cancelFirst;
  const navigate = url => '<!doctype html><meta charset="utf-8"><script>location.replace(' + JSON.stringify(url) + ')</script>';
  await context.route('**/*', async route => {
    const source = route.request(), url = new URL(source.url());
    if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth') {
      consents.push(url.searchParams.get('scope'));
      const callback = new URL(url.searchParams.get('redirect_uri'));
      callback.searchParams.set('state', url.searchParams.get('state'));
      callback.searchParams.set(cancel ? 'error' : 'code', cancel ? 'access_denied' : currentActor);
      cancel = false;
      return route.fulfill({contentType: 'text/html', body: navigate(callback.href)});
    }
    if (url.origin !== origin) {outside.push(url.origin); return route.abort();}
    if (url.pathname.startsWith(apiPrefix)) {
      requests.push(url.pathname.slice(apiPrefix.length));
      const headers = await source.allHeaders(), body = source.postDataBuffer();
      const result = await router(new Request(url, {method: source.method(), headers, ...(body ? {body} : {})}));
      const output = Object.fromEntries(result.headers.entries());
      const cookies = result.headers.getSetCookie();
      // Playwright's Headers object has a single slot per key, so join cookies using its newline convention.
      if (cookies.length) output['set-cookie'] = cookies.join('\n');
      if (result.status === 303) {
        const location = output.location;
        delete output.location;
        output['content-type'] = 'text/html';
        return route.fulfill({status: 200, headers: output, body: navigate(location)});
      }
      return route.fulfill({status: result.status, headers: output, body: Buffer.from(await result.arrayBuffer())});
    }
    if (!url.pathname.startsWith('/beam/')) return route.fulfill({status: 404});
    const file = url.pathname.slice('/beam/'.length) || 'index.html';
    if (!/^[a-z0-9_/-]+\.[a-z0-9]+$/i.test(file)) return route.fulfill({status: 404});
    try {
      const body = await readFile(new URL('../../dist/' + file, import.meta.url));
      return route.fulfill({contentType: type[file.split('.').at(-1)] ?? 'application/octet-stream', body});
    } catch {
      return route.fulfill({status: 404});
    }
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(entry);
  await expect(page.locator('#dataDialog')).toBeVisible();
  return {context, page, consents, errors, outside, requests, useActor: actor => {currentActor = actor;}};
}

async function connect(page) {
  await page.locator('#organizationDriveConnect button').click();
  await expect(page).toHaveURL(entry);
}

async function showReference(page) {
  await page.locator('#fileMenuButton').click();
  await page.locator('#dataLauncher').click();
  await expect(page.locator('#dataDialog')).toBeVisible();
}

async function cartons(page, mode) {
  await openCartons(page, mode);
  await page.locator('#cartonFile').setInputFiles(files('cartons.xlsx'));
  await expect(page.locator('#cartonQuery')).toBeEnabled({timeout: 30_000});
  await expect(page.locator('#cartonImportDialog')).toBeHidden();
}

test('organization link connects in the same tab, pins profiles, publishes all workflows and loads scoped manager history', async ({browser}, info) => {
  test.skip(!enabled, 'Run after building the Shared Drive variant');
  test.setTimeout(90_000);
  const version1 = profileDocument('Warehouse Mapping 1'), version2 = profileDocument('Warehouse Mapping 2');
  const fixture = syntheticProvider(version1, [workerA, workerB, denied]);
  let failWrites = false;
  const router = createOrganizationDriveRouter({...config, ...fixture, conditionalReplace(input) {
    if (failWrites) throw organizationDriveError(503, 'unavailable');
    return fixture.conditionalReplace(input);
  }});

  const a = await syntheticBrowser(browser, router, workerA.account, true);
  await expect(status(a.page)).toContainText('조직에서 승인한');
  await connect(a.page);
  await expect(status(a.page)).toHaveText('Google 연결을 취소했어요.');
  await connect(a.page);
  await expect(visibleProfile(a.page)).toHaveText('Warehouse Mapping 1');
  await expect(status(a.page)).not.toContainText(/마지막 전송|전송 대기 중/);
  expect(a.context.pages()).toHaveLength(1);
  expect(a.consents).toEqual(Array(2).fill('https://www.googleapis.com/auth/drive.file'));
  await expect(a.page.locator('#dataProfileDetails')).toBeHidden();
  await a.page.locator('#workbookFile').setInputFiles(files('reference-original.xlsx'));
  await expect(a.page.locator('#beamQuery')).toBeVisible();
  await expect(a.page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await enterScan(a.page.locator('#beamQuery'), '0011-2233-4455');
  await expect(a.page.locator('#barcode')).toBeEnabled();
  for (let i = 0; i < 3; i++) await enterScan(a.page.locator('#barcode'), '0012345678901');

  fixture.seed(profile, version2);
  await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(visibleProfile(a.page)).toHaveText('Warehouse Mapping 2');
  await expect(a.page.locator('#barcode')).toBeEnabled();
  await clickReceiptAction(a.page,'#confirmInspection');
  await a.page.locator('#confirmDifferenceAccept').click();
  await expect(a.page.locator('#confirmInspection')).toBeHidden();
  await leaveFinishedLauncher(a.page,{identifier:'SHOP-RETURN-67'});
  await showReference(a.page);
  await expect(status(a.page)).toContainText('저장 연결을 확인할 수 없어');
  await expect(status(a.page)).not.toContainText('마지막 전송');
  expect(fixture.rows(workerA)).toEqual([]);
  fixture.allowWrites();
  failWrites = true;
  await a.page.locator('#organizationDriveRetry').click();
  await expect(status(a.page)).toContainText('검수 이력 연결을 확인해 주세요');
  await expect(status(a.page)).not.toContainText('마지막 전송');
  expect(fixture.rows(workerA)).toEqual([]);

  failWrites = false;
  await a.page.clock.setFixedTime(new Date('2026-12-03T05:06:07Z'));
  await a.page.reload();
  await expect(status(a.page)).toContainText(/마지막 전송.*2026.*12.*03.*05:06:07/);
  expect(fixture.rows(workerA)).toHaveLength(1);
  expect(fixture.rows(workerA)[0]).toMatchObject({workflow: 'return', work: 'REF-WHOLESALE',
    profile: {fileId: profile.fileId, revision: digest(version1)}});
  expect(fixture.rows(workerA)[0]).not.toHaveProperty('scans');
  const deliveryBeforeReload = a.requests.filter(route => route === 'publish').length;
  await a.page.reload();
  await expect(status(a.page)).toContainText(/마지막 전송.*2026.*12.*03.*05:06:07/);
  const pending = await a.page.evaluate(async destination => {
    const {createCompletionDeliveryStore} = await import(new URL('platform/completion-deliveries.js', document.baseURI));
    return createCompletionDeliveryStore().next({provider: 'organization-drive', destination, generation: ''}, true);
  }, binding(workerA));
  expect(pending).toBeNull();
  expect(a.requests.filter(route => route === 'publish')).toHaveLength(deliveryBeforeReload);

  await a.context.clearCookies();
  await a.page.reload();
  await expect(status(a.page)).toContainText('조직에서 승인한');
  await expect(status(a.page)).not.toContainText('마지막 전송');
  a.useActor(workerB.account);
  await connect(a.page);
  await expect(visibleProfile(a.page)).toHaveText('Warehouse Mapping 2');
  await expect(status(a.page)).not.toContainText(/마지막 전송|전송 대기 중/);
  expect(a.requests.filter(route => route === 'publish')).toHaveLength(deliveryBeforeReload);

  const b = await syntheticBrowser(browser, router, workerB.account);
  await connect(b.page);
  await expect(visibleProfile(b.page)).toHaveText('Warehouse Mapping 2');
  await b.page.locator('#dataClose').click();
  await cartons(b.page, 'Outbound');
  await chooseOutboundCarton(b.page, 'OUT-1', 'BOX-1');
  for (let i = 0; i < 3; i++) await enterScan(b.page.locator('#cartonScan'), '0001234567890');
  await clickReceiptAction(b.page,'#cartonFinish');
  await expect.poll(() => fixture.rows(workerB).length).toBe(1);
  await leaveFinishedLauncher(b.page,{receipt:'BOX-1'});
  await goBeamHome(b.page);
  await cartons(b.page, 'Inventory');
  await chooseInventoryScope(b.page, 'LOC-1');
  for (let i = 0; i < 5; i++) await enterScan(b.page.locator('#cartonScan'), '0001234567890');

  const workerAssignment = fixture.assignments.get(workerB.account);
  fixture.assignments.delete(workerB.account);
  await b.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await showReference(b.page);
  await expect(status(b.page)).toContainText('조직 권한을 확인할 수 없어요');
  await expect(b.page.locator('#organizationDriveConnect button')).toBeHidden();
  await expect(b.page.locator('#organizationDriveReload')).toBeHidden();
  await expect(b.page.locator('#organizationDriveReconnectHint')).toContainText('현재 기준 자료와 스캔을 유지');
  expect(b.consents).toHaveLength(1);
  fixture.assignments.set(workerB.account, workerAssignment);
  await b.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(visibleProfile(b.page)).toHaveText('Warehouse Mapping 2');
  await b.page.locator('#dataClose').click();
  await expect(b.page.locator('#cartonCount')).toContainText('5 / 5');
  await clickReceiptAction(b.page,'#cartonFinish');
  await expect.poll(() => fixture.rows(workerB).length).toBe(2);
  expect(fixture.rows(workerB)).toEqual([
    expect.objectContaining({workflow: 'outbound', work: 'OUT-1', carton: 'BOX-1'}),
    expect.objectContaining({workflow: 'inventory', work: 'LOC-1', carton: null, method: 'location'}),
  ]);

  const manager = await syntheticBrowser(browser, router, 'manager');
  await connect(manager.page);
  await expect(manager.page.locator('#organizationHistoryRows summary')).toHaveCount(3);
  await manager.page.reload();
  const history = manager.page.locator('#organizationDriveHistory');
  await expect(history).toBeVisible();
  await expect(manager.page.locator('#organizationHistoryStatus')).toContainText('Denied Worker · 권한 없음');
  await expect(manager.page.locator('#organizationHistoryRows summary')).toHaveCount(3);
  await manager.page.locator('#organizationHistorySearch').fill('Worker B LOC-1');
  await manager.page.locator('#organizationHistoryWorkflow').selectOption('inventory');
  await manager.page.locator('#organizationHistoryOutcome').selectOption('matched');
  await expect(manager.page.locator('#organizationHistoryRows summary')).toHaveCount(1);
  await history.getByText('LOC-1 · 재고 · 일치 · Worker B', {exact: true}).click();
  await expect(history.getByText('Location 전체 · 스캔 5')).toBeVisible();
  await expect(history.getByText('프로필 버전 ' + digest(version2).slice(0, 12))).toBeVisible();
  await expect(history.getByText('Other Brand')).toHaveCount(0);
  expect(fixture.calls.some(call => call.id === sibling.fileId)).toBe(false);
  await manager.page.screenshot({path: info.outputPath('manager-history.png'), fullPage: true});

  for (const actor of [a, b, manager]) {
    expect(actor.context.pages()).toHaveLength(1);
    expect(actor.errors).toEqual([]);
    expect(actor.outside).toEqual([]);
    await actor.context.close();
  }
});

test('organization outbox capacity preserves existing entries and permits the same completion after space returns', async ({page}) => {
  test.skip(!enabled, 'Run after building the Shared Drive variant');
  await page.goto('./');
  const evidence = await page.evaluate(async () => {
    const {createCompletionDeliveryStore, completionDelivery} =
      await import(new URL('platform/completion-deliveries.js', document.baseURI));
    const store = createCompletionDeliveryStore();
    const route = {provider: 'organization-drive', destination: 'synthetic-original-stream', generation: 'original'};
    const replacement = {...route, destination: 'other-stream', generation: 'different'};
    const reconnected = {...route, generation: 'matching-account-reconnected'};
    const now = new Date().toISOString();
    const loc = {workspaceId: 'workspace', receipt: 'TEST', runId: 'run'};
    const row = i => completionDelivery(route,
      {workspaceId: loc.workspaceId, workflow: 'return', runId: loc.runId,
        revision: 'aaaabbbb-1111-2222-3333-' + String(i).padStart(12, '0')}, now, '{"synthetic":true}');
    const initial = {receipt: loc.receipt, batch: loc.runId, signature: 'first', at: now, outcome: 'matched'};
    const followup = {...initial, signature: 'second'};
    const filled = await store.saveReturn(loc, initial, Array.from({length: 150}, (_, i) => row(i)));
    const full = await store.saveReturn(loc, followup, [row(150)]);
    const blockedRecovery = await store.recoverReturn(loc, () => followup.signature);
    const oldest = await store.next(reconnected, true);
    const wrongAccount = await store.next(replacement, true);
    await store.acknowledge(oldest);
    const admitted = await store.saveReturn(loc, followup, [row(150)]);
    const recovered = await store.recoverReturn(loc, () => followup.signature);
    return {filled, full, blockedRecovery, wrongAccount, oldest: oldest.owner.revision, admitted, recovered};
  });
  expect(evidence).toMatchObject({filled: {enrolled: true}, full: {enrolled: false},
    blockedRecovery: null, wrongAccount: null, oldest: 'aaaabbbb-1111-2222-3333-000000000000',
    admitted: {enrolled: true}, recovered: {signature: 'second'}});
});

test('provider full keeps the finished record; queue full blocks a different Finish before sign-off',async({browser})=>{
  test.skip(!enabled,'Run after building the Shared Drive variant');
  test.setTimeout(90_000);
  const profileText=profileDocument('Warehouse Mapping');
  const fixture=syntheticProvider(profileText);
  fixture.allowWrites();
  const sample=event('F',digest(profileText));
  const room=historyBytes-Buffer.byteLength(JSON.stringify(historyStream(binding(workerA))));
  const fit=Math.floor(room/(Buffer.byteLength(JSON.stringify(sample))+1));
  const full=Array.from({length:fit},()=>event('F',digest(profileText)));
  fixture.seed(workerA,JSON.stringify(historyStream(binding(workerA),full)));
  const actor=await syntheticBrowser(browser,createOrganizationDriveRouter({...config,...fixture}),workerA.account);
  const {page}=actor;
  await connect(page);
  await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
  await page.locator('#workbookFile').setInputFiles(files('reference-original.xlsx'));
  await enterScan(page.locator('#beamQuery'),'0011-2233-4455');
  for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
  await clickReceiptAction(page,'#confirmInspection');
  const confirmation=page.locator('#confirmDifferenceDialog');
  await expect(confirmation).toBeVisible();
  await expect(page.locator('#barcode')).toBeEnabled();
  expect(fixture.rows(workerA)).toHaveLength(full.length);
  await confirmation.locator('#confirmDifferenceAccept').click();
  await expect(page.locator('#barcode')).toBeDisabled();
  await leaveFinishedLauncher(page,{identifier:'SHOP-RETURN-67'});
  await showReference(page);
  await expect(status(page)).toContainText('이력 파일에 이 기록을 더 저장할 수 없어요');
  await expect(status(page)).not.toContainText('마지막 전송');
  expect(fixture.rows(workerA)).toHaveLength(full.length);
  const queue=async seed=>page.evaluate(async ({seed,original})=>{
    const {createCompletionDeliveryStore,completionDelivery}=await import(new URL('platform/completion-deliveries.js',document.baseURI));
    const store=createCompletionDeliveryStore();
    const route={provider:'organization-drive',destination:original,generation:'reconnected'};
    const other={...route,destination:'unrelated-stream'};
    if(seed){
      const now=new Date().toISOString(),location={workspaceId:'fixture',receipt:'OTHER',runId:'other'};
      const rows=Array.from({length:149},(_,i)=>completionDelivery(other,{
        workspaceId:'fixture',workflow:'return',runId:'other',revision:'aaaabbbb-1111-2222-3333-'+String(i).padStart(12,'0'),
      },now,'{}'));
      const result=await store.saveReturn(location,{receipt:'OTHER',batch:'other',signature:'until-later',at:now,outcome:'matched'},rows);
      if(!result.enrolled)throw Error('queue fixture not admitted');
    }
    return {current:(await store.next(route,true))?.owner.revision??null,other:(await store.next(other,true))?.owner.revision??null};
  },{seed,original:binding(workerA)});
  const before=await queue(true);
  expect(before.current).not.toBeNull();
  expect(before.other).not.toBeNull();
  await page.locator('#dataClose').click();
  await goBeamHome(page);
  await cartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-2');
  const scan=page.locator('#cartonScan');
  for(let i=0;i<2;i++)await enterScan(scan,'0001234567890');
  const draftExists=()=>page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
    return createIndexedRecoveryStore(undefined,'beam-outbound-drafts').hasDraft();
  });
  await expect.poll(draftExists).toBe(true);
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonCount')).toContainText('정상 2 / 전체 예정 2 EA');
  await expect(page.locator('#message')).toContainText('동기화 공간을 확보');
  await expect(scan).toBeEnabled();
  await page.reload();
  await expect(status(page)).toContainText('이력 파일에 이 기록을 더 저장할 수 없어요');
  expect(await queue(false)).toEqual(before);
  await page.locator('#dataClose').click();
  await cartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-1','BOX-2');
  await expect(page.locator('#cartonCount')).toContainText('정상 2 / 전체 예정 2 EA');
  await expect(scan).toBeEnabled();
  // Test-only relief from the synthetic cap; do not change destination or production retention.
  fixture.seed(workerA,JSON.stringify(historyStream(binding(workerA),full.slice(0,-1))));
  await showReference(page);
  await page.locator('#organizationDriveRetry').click();
  await expect(status(page)).toContainText('마지막 전송');
  expect(fixture.rows(workerA).at(-1).id).toBe(before.current);
  expect(await queue(false)).toEqual({current:null,other:before.other});
  expect(actor.errors).toEqual([]);
  expect(actor.outside).toEqual([]);
  await actor.context.close();
});

test('expired organization connection can reload clean references while unfinished Inventory stays in the tab', async ({browser}) => {
  test.skip(!enabled, 'Run after building the Shared Drive variant');
  const fixture = syntheticProvider(profileDocument('Warehouse Mapping'));
  let now = Date.now();
  const router = createOrganizationDriveRouter({...config, ...fixture, now: () => now});
  const {context, page, consents, errors, outside} = await syntheticBrowser(browser, router, workerA.account);
  const reload = page.locator('#organizationDriveReload');
  const button = page.locator('#organizationDriveConnect button');
  const hint = page.locator('#organizationDriveReconnectHint');
  const loadRaw = async () => {
    await page.locator('#workbookFile').setInputFiles(files('reference-original.xlsx'));
    await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  };
  const expire = async () => {
    now += 3_601_000;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await showReference(page);
    await expect(status(page)).toContainText('조직에서 승인한');
  };

  await connect(page);
  await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
  await loadRaw();
  await expire();
  await expect(hint).toContainText('이 탭에 불러온 기준 자료가 닫혀요');
  await expect(page.locator('[data-reference-kind=raw] strong')).toHaveText('reference-original.xlsx');
  await expect(button).toBeHidden();
  await reload.click();
  await expect(button).toBeVisible();
  await expect(reload).toBeHidden();
  await expect(page.locator('[data-reference-kind=raw] strong')).toHaveText('불러온 파일 없음');
  expect(consents).toHaveLength(1);
  await connect(page);
  await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
  expect(consents).toHaveLength(2);

  await loadRaw();
  await goBeamHome(page);
  await cartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect(page.locator('#cartonCount')).toContainText('1 / 5');
  await expire();
  await expect(button).toBeHidden();
  await expect(reload).toBeHidden();
  await expect(hint).toContainText('현재 기준 자료와 스캔을 유지');
  expect(consents).toHaveLength(2);
  await page.locator('#dataClose').click();
  await expect(page.locator('#cartonInspectionTitle')).toHaveText('LOC-1');
  await expect(page.locator('#cartonCount')).toContainText('1 / 5');

  for (let i = 0; i < 4; i++) await enterScan(page.locator('#cartonScan'), '0001234567890');
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await leaveFinishedLauncher(page,{receipt:'LOC-1'});
  await showReference(page);
  await expect(reload).toBeVisible();
  await reload.click();
  await expect(button).toBeVisible();
  await connect(page);
  await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
  expect(consents).toHaveLength(3);
  await page.locator('#dataClose').click();
  await cartons(page, 'Inventory');
  await chooseInventoryScope(page, 'LOC-1');
  await expect(page.locator('#cartonCount')).toContainText('5 / 5');
  await expect(page.locator('#cartonScan')).toBeDisabled();
  expect(context.pages()).toHaveLength(1);
  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
  await context.close();
});


test('configured ASN recovery resumes only under the original worker approval',async({browser})=>{
  test.skip(!enabled,'Run after building the Shared Drive variant');
  const fixture=syntheticProvider(profileDocument('Warehouse Mapping'));
  const router=createOrganizationDriveRouter({...config,...fixture});
  const {context,page,useActor}=await syntheticBrowser(browser,router,workerA.account);
  async function openRecovery(){
    await page.locator('#dataClose').click();
    await page.locator('#beamUnfinishedWork').click();
    return page.locator('#beamUnfinishedDialog');
  }
  try{
    await connect(page);
    await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
    await page.locator('#workbookFile').setInputFiles(files('reference-original.xlsx'));
    await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
    await enterScan(page.locator('#beamQuery'),'0011-2233-4455');
    await enterScan(page.locator('#barcode'),'0012345678901');
    await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
    await page.reload();
    await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
    let dialog=await openRecovery();
    const first=dialog.locator('li').filter({hasText:'1 EA'});
    await expect(first).toHaveCount(1);
    await first.getByRole('button',{name:'이어서 작업'}).click();
    await expect(page.locator('#actual')).toHaveText('1');
    await enterScan(page.locator('#barcode'),'0012345678901');
    await expect(page.locator('#actual')).toHaveText('2');
    await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
    await context.clearCookies();
    useActor(workerB.account);
    await page.reload();
    await connect(page);
    await expect(visibleProfile(page)).toHaveText('Warehouse Mapping');
    dialog=await openRecovery();
    await expect(dialog.locator('li').filter({hasText:'2 EA'})).toHaveCount(0);
    await expect(dialog.locator('#beamUnfinishedStatus')).toContainText('미완료 작업 없음');
    await page.evaluate(()=>sessionStorage.removeItem('beam:organization-drive:locator:v1'));
    await page.goto(origin+'/beam/');
    await page.locator('#beamUnfinishedWork').click();
    dialog=page.locator('#beamUnfinishedDialog');
    await expect(dialog.locator('#beamUnfinishedStatus')).toContainText('미완료 작업 없음');
  }finally{await context.close();}
});

test('manager can search the next authorized worker sources without growing rendered rows', async ({browser}) => {
  test.skip(!enabled, 'Run after building the Shared Drive variant');
  const initial = profileDocument('Warehouse Mapping');
  const revision = digest(initial);
  const fixture = syntheticProvider(initial, [workerA, denied, workerB]);
  const original = event('SUPERSEDED-RESULT', revision);
  const correction = event(original.work, revision, {
    previousRevision: original.id, outcome: 'difference', at: '2026-11-03T11:15:04.000Z',
  });
  const early = [original, correction, ...Array.from({length: 2000}, (_, i) => event('EARLY-' + i, revision))];
  fixture.seed(workerA, JSON.stringify(historyStream(binding(workerA), early)));
  fixture.seed(workerB, JSON.stringify(historyStream(binding(workerB), [
    event('LATER-MATCH', revision, {
      version: 2, workflow: 'blind-return', outcome: 'recorded', reference: null,
      at: '2026-11-04T11:15:04.000Z',
    }),
  ])));
  const manager = await syntheticBrowser(browser, createOrganizationDriveRouter({...config, ...fixture}), 'manager');
  const {page} = manager;
  const rows = page.locator('#organizationHistoryRows summary');
  const query = page.locator('#organizationHistorySearch');
  const next = page.locator('#organizationHistoryNextSource');
  const previous = page.locator('#organizationHistoryPreviousSource');
  const historyStatus = page.locator('#organizationHistoryStatus');
  await connect(page);
  await expect(rows).toHaveCount(20);
  await expect(historyStatus).toContainText('Denied Worker · 권한 없음');
  expect(fixture.calls.some(call => call.id === workerB.fileId)).toBe(false);
  await query.fill('SUPERSEDED-RESULT');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('차이 기록');
  const requestsBeforeTyping = manager.requests.filter(route => route === 'history').length;
  await query.fill('LATER-MATCH');
  await expect(rows).toHaveCount(0);
  await expect(historyStatus).toContainText('현재 자료에 검색 결과가 없어요');
  expect(manager.requests.filter(route => route === 'history')).toHaveLength(requestsBeforeTyping);
  await next.click();
  await expect(query).toHaveValue('LATER-MATCH');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('LATER-MATCH');
  expect(manager.requests.filter(route => route === 'history')).toHaveLength(requestsBeforeTyping + 1);
  await expect(rows.first()).toBeFocused();
  await rows.first().click();
  await expect(page.getByText('연결된 기준 자료 없음', {exact: true})).toBeVisible();
  await expect(rows.first()).toContainText('실물 검수 완료');
  await previous.click();
  await expect(next).toBeVisible();
  await expect(rows).toHaveCount(0);

  fixture.assignments.set('manager', {streams: [workerB]});
  await next.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('LATER-MATCH');
  await expect(previous).toBeHidden();
  await expect(next).toBeHidden();
  expect(fixture.calls.some(call => call.id === sibling.fileId)).toBe(false);
  expect(manager.errors).toEqual([]);
  await manager.context.close();
});

for (const [label, ownerId] of [['Shared Drive', undefined], ['personal shared folder', 'fixture-owner']]) {
  test('eligible blind Finish publishes a pseudonymous revision without RAW: ' + label, async ({browser}) => {
    test.skip(!enabled, 'Run after building the Shared Drive variant');
    test.setTimeout(45_000);
    const canonical = profileDocument('Blind test mapping');
    const fixture = syntheticProvider(canonical, [workerA, workerB], {ownerId});
    fixture.allowWrites();
    const router = createOrganizationDriveRouter({...config,...fixture});
    const actor = await syntheticBrowser(browser, router, workerA.account);
    const {page} = actor;
    try {
      await connect(page);
      await expect(visibleProfile(page)).toHaveText('Blind test mapping');
      await page.locator('#dataClose').click();
      const card = page.locator('#beamCommandBrowse');
      await card.click();
      if (await page.locator('#beamHome').isVisible()) await card.press('Enter');
      await expect(page.locator('#physicalReturnsLaunch')).toBeVisible();
      await page.locator('#physicalReturnsLaunch').click();
      await page.locator('#physicalReturnsChoose').click();
      await page.locator('#physicalStore').fill('Private store');
      await page.locator('#physicalStoreOptions').getByRole('button',{name:/Private store/}).click();
      await page.locator('#physicalWaybill').fill('001234567890');
      await page.locator('#physicalWaybillForm button[type=submit]').click();
      await page.locator('#physicalAddGrade').click();
      await page.locator('#physicalCondition').selectOption('SELLABLE');
      await page.locator('#physicalGrade').fill('A');
      await page.locator('#physicalGradeForm button').click();
      await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText('A');
      await enterScan(page.locator('#physicalScan'),'PRIVATE-CODE');
      await page.locator('#physicalResultsTrigger').click();
      const row = page.locator('#physicalRows .physical-row');
      await row.locator('summary').click();
      await row.getByRole('textbox',{name:'SKU'}).fill('PRIVATE-SKU');
      await row.getByRole('button',{name:'수정 저장'}).click();
      await expect(row).toContainText('PRIVATE-SKU');
      await clickReceiptAction(page,'#physicalFinish');
      await expect.poll(()=>fixture.rows(workerA).length).toBe(1);
      const record = fixture.rows(workerA)[0];
      expect(record).toMatchObject({version:2,workflow:'blind-return',outcome:'recorded',scanCount:1,reference:null,
        profile:{fileId:profile.fileId,revision:digest(canonical)}});
      expect(JSON.stringify(record)).not.toMatch(/Private store|001234567890|PRIVATE-SKU|PRIVATE-CODE/);
      expect(actor.errors).toEqual([]);
      expect(actor.outside).toEqual([]);
    } finally {await actor.context.close();}
  });
}

test('configured organization artifact has the controlled host policy', async ({request}) => {
  test.skip(!enabled, 'Run after building the Shared Drive variant');
  const response = await request.get('./');
  expect(response.ok()).toBe(true);
  expect(response.headers()).toMatchObject({
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "frame-ancestors 'none'",
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  const html = await response.text();
  expect(html).toContain('<meta http-equiv="Content-Security-Policy" content="' + beamContentPolicy(true) + '">');
  const fixture = syntheticProvider(profileDocument('Synthetic mapping'));
  const router = createOrganizationDriveRouter({...config, ...fixture});
  const unauthenticated = await router(new Request(origin + apiPrefix + 'session?organization=' + organization));
  expect(unauthenticated.status).toBe(401);
  expect(unauthenticated.headers.get('cache-control')).toBe('no-store');
  const callback = await router(new Request(origin + apiPrefix + 'callback'));
  expect(callback.headers.get('cache-control')).toBe('no-store');
});
