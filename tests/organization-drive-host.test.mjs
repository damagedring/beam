import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOrganizationDriveHost, createOrganizationLoginAdmission, loadOrganizationDriveRoster } from '../server/organization-drive-host.mjs';
import { createOrganizationDriveRoster } from '../server/organization-drive-roster.mjs';
import { config, organization, origin, profile, syntheticProvider, workerA, workerB, workspace } from './fixtures/organization-drive.mjs';

const prefix = '/integrations/organization-drive/';
const query = '?organization=' + organization;
const account = ({account, folderId, fileId, label}) => ({account, worker: {folderId, fileId, label}});
const roster = {organization, workspace, name: 'Synthetic Warehouse', profile, members: [
  account(workerA), account(workerB), {account: 'manager', manages: [workerA.account]},
]};

test('the private roster pins a single Shared Drive and explicit worker and manager assignments', () => {
  const {resolveAssignment} = createOrganizationDriveRoster(roster);
  assert.deepEqual(resolveAssignment(organization, workerA.account).worker, workerA);
  assert.deepEqual(resolveAssignment(organization, 'manager').streams, [workerA]);
  assert.equal(resolveAssignment(organization, workerA.account).streams, null);
  assert.equal(resolveAssignment(organization, 'unassigned'), null);
  assert.equal(resolveAssignment('other', workerA.account), null);
  const first = resolveAssignment(organization, workerA.account);
  first.worker.fileId = 'another-file';
  assert.equal(resolveAssignment(organization, workerA.account).worker.fileId, workerA.fileId);
  for (const members of [
    [account(workerA), account(workerA)],
    [account(workerA), {account: 'manager', manages: [workerB.account]}],
    [account(workerA), {account: 'manager', manages: [workerA.account, workerA.account]}],
    [{...account(workerA), worker: {...account(workerA).worker, driveId: 'other-drive'}}],
  ]) assert.throws(() => createOrganizationDriveRoster({...roster, members}), /Invalid organization Drive roster/);
});

test('organization login admission limits ordinary starts both by source and in aggregate', () => {
  let now = 0;
  const admit = createOrganizationLoginAdmission({
    source: {now: () => now, maxStarts: 1}, host: {now: () => now, maxStarts: 2},
  });
  assert.equal(admit('192.0.2.1'), 0);
  assert.equal(admit('192.0.2.1'), 600);
  assert.equal(admit('192.0.2.2'), 0);
  assert.equal(admit('192.0.2.3'), 600);
  now = 600_000;
  assert.equal(admit('192.0.2.3'), 0);
});

test('the organization host serves only its built app and gates its Google session at the canonical profile', async t => {
  const root = await mkdtemp(join(tmpdir(), 'beam-organization-host-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const dist = join(root, 'dist'), rosterPath = join(root, 'roster.json');
  await mkdir(dist);
  await writeFile(rosterPath, JSON.stringify(roster));
  await writeFile(join(dist, 'index.html'), '<form id="organizationDriveConnect"></form>');
  const exposed = join(dist, 'roster.json');
  await writeFile(exposed, '{}');
  await assert.rejects(loadOrganizationDriveRoster(exposed, dist), /outside dist/);
  await rm(exposed);
  const fixture = syntheticProvider('{"test":"profile"}');
  const server = await createOrganizationDriveHost({...config, rosterPath, distDirectory: dist,
    request: fixture.request, admitLogin: createOrganizationLoginAdmission({source: {maxStarts: 4}}),
  });
  t.after(() => new Promise((done, reject) => server.close(error => error ? reject(error) : done())));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const app = await fetch(endpoint + '/', {redirect: 'manual'});
  assert.equal(app.headers.get('location'), '/beam/' + query);
  const markup = await fetch(endpoint + '/beam/' + query);
  assert.equal(markup.status, 200);
  assert.equal(markup.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.equal((await fetch(endpoint + '/beam/roster.json')).status, 404);
  async function start() {
    const reply = await fetch(endpoint + prefix + 'start' + query, {method: 'POST', headers: {Origin: origin}});
    assert.equal(reply.status, 200);
    const state = new URL((await reply.json()).authorizeUrl).searchParams.get('state');
    return {state, cookie: reply.headers.getSetCookie()[0].split(';')[0]};
  }
  async function finish(actor) {
    const {state, cookie} = await start();
    return fetch(endpoint + prefix + 'callback?' + new URLSearchParams({state, code: actor}),
      {redirect: 'manual', headers: {Cookie: cookie}});
  }
  const connected = await finish(workerA.account);
  assert.equal(connected.headers.get('location'), origin + '/beam/' + query + '&drive=connected');
  const cookie = connected.headers.getSetCookie().at(-1).split(';')[0];
  const session = () => fetch(endpoint + prefix + 'session' + query, {headers: {Cookie: cookie}});
  assert.equal((await (await session()).json()).workerFileId, workerA.fileId);
  fixture.permissions.get(workerA.account).delete(profile.fileId);
  assert.equal((await session()).status, 403);
  assert.match((await finish(workerA.account)).headers.get('location'), /drive=failed$/);
  assert.match((await finish('manager')).headers.get('location'), /drive=connected$/);
  assert.match((await finish('unassigned')).headers.get('location'), /drive=failed$/);
  const limited = await fetch(endpoint + prefix + 'start' + query, {method: 'POST', headers: {Origin: origin}});
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal(limited.headers.get('cache-control'), 'no-store');
  assert.equal(fixture.calls.filter(call => call.type === 'replace').length, 0);
});


test('personal folder roster is explicit about its owner and keeps history folders separate', () => {
  const {driveId, ...path} = profile;
  const ownerId = 'workspace-owner';
  const personal = {...roster, profile: {...path, ownerId}};
  const {resolveAssignment} = createOrganizationDriveRoster(personal);
  const worker = resolveAssignment(organization, workerA.account);
  assert.equal(worker.profile.ownerId, ownerId);
  assert.equal(worker.worker.ownerId, ownerId);
  assert.equal(worker.worker.driveId, undefined);
  assert.throws(() => createOrganizationDriveRoster({...personal, profile: {...personal.profile, driveId}}));
  assert.throws(() => createOrganizationDriveRoster({...personal, members: [
    account({...workerA, folderId: profile.folderId}),
  ]}));
  assert.throws(() => createOrganizationDriveRoster({...personal, members: [
    account(workerA), account({...workerB, folderId: workerA.folderId}),
  ]}));
});
