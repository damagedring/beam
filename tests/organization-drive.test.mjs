import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrganizationDriveRouter } from '../server/organization-drive.mjs';
import { createOrganizationDriveProvider, digest, organizationDriveError } from '../server/organization-drive-provider.mjs';
import { historyStream, validStreamBinding } from '../src/platform/organization-history.js';
import { binding, config, denied, event, organization, origin, profile, sibling, syntheticProvider, workspace, workerA, workerB } from './fixtures/organization-drive.mjs';

const initial = '{"test":"profile"}';
const rev = digest(initial);
const base = origin + '/integrations/organization-drive/';
const query = '?organization=' + organization;
function call(router, route, {method = 'GET', cookie = '', generation, session, body} = {}) {
  return router(new Request(base + route, {method, headers: {
    Origin: origin, Cookie: cookie, ...(generation ? {'X-Beam-Organization-Session': generation} : {}),
    ...(session?.historyScope ? {'X-Beam-History-Scope': session.historyScope} : {}),
    ...(session?.profileScope ? {'X-Beam-Profile-Scope': session.profileScope} : {}),
    ...(body ? {'Content-Type': 'application/json'} : {}),
  }, ...(body ? {body: JSON.stringify(body)} : {})}));
}
async function start(router, cookie) {
  const result = await call(router, 'start' + query, {method: 'POST', cookie});
  assert.equal(result.status, 200);
  const target = new URL((await result.json()).authorizeUrl);
  assert.equal(target.origin, 'https://accounts.google.com');
  assert.equal(target.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  return {state: target.searchParams.get('state'), cookie: result.headers.get('set-cookie').split(';')[0]};
}
async function signIn(router, actor, previous) {
  const transaction = await start(router, previous);
  const result = await call(router, 'callback?state=' + transaction.state + '&code=' + actor, {cookie: transaction.cookie});
  assert.equal(result.headers.get('location'), origin + '/beam/' + query + '&drive=connected');
  const cookie = result.headers.getSetCookie().at(-1).split(';')[0];
  const session = await (await call(router, 'session' + query, {cookie})).json();
  return {cookie, generation: session.generation, session};
}

test('same-tab OAuth consumes state and replaces the browser account without expanding the grant', async () => {
  const provider = syntheticProvider(initial);
  const router = createOrganizationDriveRouter({...config, ...provider});
  const tx = await start(router);
  const bad = await call(router, 'callback?state=' + tx.state + '&error=access_denied', {cookie: tx.cookie});
  assert.equal(bad.headers.get('location'), origin + '/beam/' + query + '&drive=cancelled');
  const replay = await call(router, 'callback?state=' + tx.state + '&code=worker-a', {cookie: tx.cookie});
  assert.match(replay.headers.get('location'), /drive=failed$/);
  assert.equal(provider.calls.length, 0);
  const first = await signIn(router, workerA.account);
  const next = await signIn(router, workerB.account, first.cookie);
  assert.equal(first.session.destination, binding(workerA));
  assert.equal(next.session.destination, binding(workerB));
  assert.equal((await call(router, 'session' + query, first)).status, 401);
  assert.equal((await call(router, 'profile' + query, {...next, generation: first.generation})).status, 409);
  const unknown = await start(router);
  assert.match((await call(router, 'callback?state=' + unknown.state + '&code=unassigned', {cookie: unknown.cookie})).headers.get('location'), /drive=failed$/);
});

test('organization and Drive grants both scope worker writes and paginated manager history', async () => {
  const provider = syntheticProvider(initial, [workerA, workerB, denied]);
  const router = createOrganizationDriveRouter({...config, ...provider});
  const worker = await signIn(router, workerA.account);
  assert.deepEqual(await (await call(router, 'profile' + query, worker)).json(), {fileId: profile.fileId, revision: rev, text: initial});
  assert.equal((await call(router, 'history' + query, worker)).status, 403);
  assert.equal((await call(router, 'publish' + query, {...worker, method: 'POST',
    body: {destination: binding(workerB), event: event('REF-1', rev)}})).status, 403);
  assert.equal((await call(router, 'publish' + query, {...worker, method: 'POST',
    body: {destination: binding(workerA), event: event('REF-1', rev)}})).status, 423);
  assert.equal((await call(router, 'publish' + query, {...worker, method: 'POST',
    body: {destination: binding(workerA), event: event('REF-1', rev), note: 'Synthetic extra field'}})).status, 403);
  const manager = await signIn(router, 'manager');
  assert.equal((await call(router, 'publish' + query, {...manager, method: 'POST', body: {}})).status, 403);
  const first = await (await call(router, 'history' + query, manager)).json();
  assert.equal(first.next, 2);
  assert.deepEqual(first.results.map(source => source.streamId), [workerA.fileId, workerB.fileId]);
  const second = await (await call(router, 'history' + query + '&cursor=2', manager)).json();
  assert.equal(second.complete, true);
  assert.equal(second.results[0].issue, 'denied');

  const before = provider.calls.length;
  provider.assignments.set('manager', {streams: [workerB]});
  const stale = await call(router, 'history' + query + '&cursor=2', manager);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).reason, 'history-scope-changed');
  assert.deepEqual(provider.calls.slice(before), [{type: 'meta', actor: 'manager', id: profile.fileId}]);
  const authorized = await (await call(router, 'session' + query, manager)).json();
  assert.equal(authorized.generation, manager.generation);
  assert.notEqual(authorized.historyScope, manager.session.historyScope);
  const changed = await (await call(router, 'history' + query, {...manager, session: authorized})).json();
  assert.deepEqual(changed.results.map(source => source.streamId), [workerB.fileId]);
  assert.ok(!provider.calls.some(call => call.id === sibling.fileId));
  provider.seed(profile, initial, {capabilities: {canEdit: true}});
  assert.equal((await call(router, 'profile' + query, worker)).status, 403);
  provider.assignments.delete(workerA.account);
  assert.equal((await call(router, 'session' + query, worker)).status, 403);
});

test('scope revoked while pages are fetched never releases stale rows', async () => {
  const provider = syntheticProvider(initial, [workerA]);
  let resolveBlocked, signalBlocked;
  const released = new Promise(resolve => {resolveBlocked = resolve;});
  const entered = new Promise(resolve => {signalBlocked = resolve;});
  const router = createOrganizationDriveRouter({...config, ...provider, async request(url, options) {
    const {pathname, searchParams} = new URL(url);
    if (pathname.endsWith('/' + workerA.fileId) && searchParams.get('alt') === 'media') {
      signalBlocked();
      await released;
    }
    return provider.request(url, options);
  }});
  const manager = await signIn(router, 'manager');
  const result = call(router, 'history' + query, manager);
  await entered;
  provider.assignments.set('manager', {streams: [workerB]});
  resolveBlocked();
  const response = await result;
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {reason: 'history-scope-changed'});
});

test('conditional mock preserves simultaneous devices and lost replies on the same stream', async () => {
  const fixture = syntheticProvider(initial);
  fixture.allowWrites();
  const assignment = fixture.resolveAssignment(organization, workerA.account), token = 'synthetic-' + workerA.account;
  const first = event('FIRST', rev), second = event('SECOND', rev), third = event('THIRD', rev);
  let lost = false;
  const provider = createOrganizationDriveProvider({request: fixture.request, async conditionalReplace(input) {
    await fixture.conditionalReplace(input);
    if (JSON.parse(input.text).events.some(row => row.id === third.id) && !lost) { lost = true; throw Error('lost reply'); }
  }});
  const publish = record => provider.append(token, assignment, record);
  const contested = await Promise.allSettled([publish(first), publish(second)]);
  assert.equal(contested.filter(result => result.status === 'fulfilled').length, 1);
  await publish(contested[0].status === 'rejected' ? first : second);
  await assert.rejects(publish(third), /lost reply/);
  await publish(third);
  assert.deepEqual(new Set(fixture.rows(workerA).map(row => row.id)), new Set([first.id, second.id, third.id]));
  await assert.rejects(publish({...first, scanCount: 9}), /event-conflict/);
  fixture.seed(workerA, JSON.stringify(historyStream(binding(workerA), fixture.rows(workerA))), {parents: ['moved']});
  await assert.rejects(publish(event('MOVING', rev)), /denied/);
});

test('a reserved create verifies the established identity after a conflicting retry', async () => {
  const fixture = syntheticProvider(initial);
  const target = {...workerA, reserved: true};
  fixture.files.delete(target.fileId);
  const assignment = {...fixture.resolveAssignment(organization, workerA.account), worker: target};
  const record = event('NEW', rev);
  let created = 0;
  const provider = createOrganizationDriveProvider({request: fixture.request, async createReserved({target, text}) {
    created++;
    fixture.seed(target, text);
    throw organizationDriveError(409, 'lost create reply');
  }});
  assert.deepEqual(await provider.append('synthetic-' + workerA.account, assignment, record), {id: record.id, fileId: target.fileId});
  await provider.append('synthetic-' + workerA.account, assignment, record);
  assert.equal(created, 1);
  assert.equal(fixture.rows(workerA).length, 1);
});

function pauseRequest(fixture, matches) {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  let waiting = true;
  return {
    entered: entered.promise, resume: resume.resolve,
    async request(address, options) {
      if (waiting && matches(new URL(address))) {
        waiting = false;
        entered.resolve(options.signal);
        await resume.promise;
      }
      return fixture.request(address, options);
    },
  };
}

test('profile disclosure requires a continuous session and the admitted profile scope', async t => {
  for (const change of ['disconnect', 'replace-session', 'remove-assignment', 'move-profile', 'remove-drive-grant']) {
    await t.test(change, async () => {
      const fixture = syntheticProvider(initial);
      const pause = pauseRequest(fixture, url =>
        url.pathname.endsWith('/' + profile.fileId) && url.searchParams.get('alt') === 'media');
      const router = createOrganizationDriveRouter({...config, ...fixture, request: pause.request});
      const worker = await signIn(router, workerA.account);
      const pending = call(router, 'profile' + query, worker);
      const signal = await pause.entered;
      if (change === 'disconnect') {
        assert.equal((await call(router, 'disconnect', {...worker, method: 'POST'})).status, 200);
        assert.equal(signal.aborted, true);
      } else if (change === 'replace-session') {
        await signIn(router, workerB.account, worker.cookie);
        assert.equal(signal.aborted, true);
      } else if (change === 'remove-assignment') {
        fixture.assignments.delete(workerA.account);
      } else if (change === 'remove-drive-grant') {
        fixture.permissions.get(workerA.account).delete(profile.fileId);
      } else {
        fixture.assignments.set(workerA.account, {worker: workerA, profile: {...profile, folderId: 'new-folder'}});
      }
      pause.resume();
      const response = await pending;
      assert.equal(response.status, {disconnect: 401, 'replace-session': 401, 'remove-assignment': 403, 'move-profile': 403, 'remove-drive-grant': 403}[change]);
      assert.deepEqual(Object.keys(await response.json()), ['reason']);
      assert.equal(signal.aborted, true);
      if (change === 'move-profile') assert.equal((await call(router, 'profile' + query, worker)).status, 409);
      if (change === 'remove-assignment') {
        assert.equal((await call(router, 'profile' + query, worker)).status, 409);
        fixture.assignments.set(workerA.account, {worker: workerA});
        const restored = await (await call(router, 'session' + query, worker)).json();
        assert.notEqual(restored.generation, worker.generation);
        assert.equal((await call(router, 'profile' + query, worker)).status, 409);
        const current = {cookie: worker.cookie, generation: restored.generation, session: restored};
        assert.equal((await call(router, 'profile' + query, current)).status, 200);
      }
    });
  }
});

test('each write dispatch requires current authority at the provider boundary', async t => {
  for (const capability of ['creation', 'replacement']) {
    for (const invalidation of ['disconnect', 'replacement-sign-in', 'expiry', 'destination-change']) {
      await t.test(capability + ' ' + invalidation, async () => {
        let clock = Date.now(), writes = 0;
        const fixture = syntheticProvider(initial);
        const target = {...workerA, reserved: capability === 'creation'};
        fixture.assignments.set(workerA.account, {worker: target});
        if (capability === 'creation') fixture.files.delete(target.fileId);
        const pause = pauseRequest(fixture, url => url.pathname.endsWith('/' + target.fileId));
        const countWrite = () => { writes++; throw Error('Unexpected write'); };
        const router = createOrganizationDriveRouter({...config, ...fixture, request: pause.request,
          now: () => clock, conditionalReplace: countWrite, createReserved: countWrite});
        const worker = await signIn(router, target.account);
        const pending = call(router, 'publish' + query, {...worker, method: 'POST',
          body: {destination: binding(target), event: event('REF-1', rev)}});
        const signal = await pause.entered;
        if (invalidation === 'disconnect') {
          await call(router, 'disconnect', {...worker, method: 'POST'});
        } else if (invalidation === 'replacement-sign-in') {
          await signIn(router, workerB.account, worker.cookie);
        } else if (invalidation === 'expiry') {
          clock += 3_600_000;
        } else {
          fixture.assignments.set(workerA.account, {worker: {...target, folderId: 'new-folder'}});
        }
        pause.resume();
        const result = await pending;
        assert.equal(result.status, invalidation === 'destination-change' ? 409 : 401);
        assert.equal(signal.aborted, true);
        assert.equal(writes, 0);
      });
    }
  }
});

test('same-scope reconnection confirms an already committed event by readback', async () => {
  const fixture = syntheticProvider(initial);
  const committed = Promise.withResolvers(), acknowledge = Promise.withResolvers();
  fixture.allowWrites();
  let mutations = 0;
  const router = createOrganizationDriveRouter({...config, ...fixture, async conditionalReplace(input) {
    await fixture.conditionalReplace(input);
    mutations++;
    committed.resolve();
    await acknowledge.promise;
  }});
  const worker = await signIn(router, workerA.account);
  const record = event('RETAINED', rev);
  const body = {destination: binding(workerA), event: record};
  const pending = call(router, 'publish' + query, {...worker, method: 'POST', body});
  await committed.promise;
  await call(router, 'disconnect', {...worker, method: 'POST'});
  acknowledge.resolve();
  assert.equal((await pending).status, 401);
  assert.deepEqual(fixture.rows(workerA), [record]);
  const current = await signIn(router, workerA.account);
  assert.notEqual(current.generation, worker.generation);
  const retry = await call(router, 'publish' + query, {...current, method: 'POST', body});
  assert.deepEqual(await retry.json(), {id: record.id, fileId: workerA.fileId});
  assert.equal(mutations, 1);
});


test('a personal folder publishes only to the correct owner and account, without rebinding Shared Drive history', async () => {
  const ownerId = 'workspace-owner';
  const fixture = syntheticProvider(initial, [workerA], {ownerId});
  const router = createOrganizationDriveRouter({...config, ...fixture});
  const worker = await signIn(router, workerA.account);
  const dest = worker.session.destination;
  assert.equal(dest, JSON.stringify([organization, workspace, workerA.account, 'owner:' + ownerId,
    workerA.folderId, workerA.fileId]));
  assert.equal(validStreamBinding(dest, organization, workspace, workerA.fileId), true);
  assert.equal(validStreamBinding(binding(workerA), organization, workspace, workerA.fileId), true);
  assert.notEqual(dest, binding(workerA));
  const publish = (record, destination = dest) => call(router, 'publish' + query, {...worker, method: 'POST',
    body: {destination, event: record}});
  const record = event('PERSONAL', rev);
  fixture.allowWrites();
  assert.equal((await publish(record, binding(workerA))).status, 403);
  assert.equal((await publish(record)).status, 200);
  assert.equal((await publish(record)).status, 200);
  assert.deepEqual(fixture.rows(workerA), [record]);
  const manager = await signIn(router, 'manager');
  const result = await (await call(router, 'history' + query, manager)).json();
  assert.deepEqual(result.results.map(row => row.streamId), [workerA.fileId]);
  assert.ok(!fixture.calls.some(row => row.id === workerB.fileId));

  fixture.seed(workerA, JSON.stringify(historyStream(dest, [record])), {owners: [{permissionId: 'new-owner'}]});
  assert.equal((await publish(event('AFTER-TRANSFER', rev))).status, 403);
  fixture.seed(profile, initial, {owners: [{permissionId: 'new-owner'}]});
  assert.equal((await call(router, 'session' + query, worker)).status, 403);
  assert.deepEqual(fixture.rows(workerA), [record]);
});

test('a personal folder cannot establish a session without the pinned owner and parent', async () => {
  for (const metadata of [
    {owners: []},
    {owners: [{permissionId: 'workspace-owner'}], driveId: 'unrelated-drive'},
    {owners: [{permissionId: 'workspace-owner'}], parents: ['other-folder']},
  ]) {
    const fixture = syntheticProvider(initial, [workerA], {ownerId: 'workspace-owner'});
    fixture.seed(profile, initial, metadata);
    const router = createOrganizationDriveRouter({...config, ...fixture});
    const tx = await start(router);
    const reply = await call(router, 'callback?state=' + tx.state + '&code=' + workerA.account, tx);
    assert.match(reply.headers.get('location'), /drive=failed$/);
    assert.equal(reply.headers.getSetCookie().length, 1);
  }
});

test('protected team history does not accept a worker’s editable Drive grant or a worker write adapter', async () => {
  const fixture = syntheticProvider(initial, [workerA]);
  const router = createOrganizationDriveRouter({...config,...fixture,protectedHistory:true,
    conditionalReplace() {assert.fail('worker credential must not write protected history');}});
  const worker = await signIn(router, workerA.account);
  const send = record => call(router,'publish'+query,{...worker,method:'POST',
    body:{destination:binding(workerA),event:record}});
  const record=event('PROTECTED',rev);
  assert.equal((await send(record)).status,403);
  fixture.seed(workerA,JSON.stringify(historyStream(binding(workerA))),{capabilities:{canEdit:false}});
  assert.equal((await send(record)).status,423);
  fixture.seed(workerA,JSON.stringify(historyStream(binding(workerA),[record])),{capabilities:{canEdit:false}});
  assert.equal((await send(record)).status,200);
  assert.deepEqual(fixture.rows(workerA),[record]);
});
