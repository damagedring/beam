import assert from 'node:assert/strict';
import test from 'node:test';
import { createOrgAuth } from '../organization-server/auth.mjs';
import { createLoginAdmission, createLoginClientResolver } from '../organization-server/login-admission.mjs';
import { createOrganizationRouter } from '../organization-server/router.mjs';

test('legacy sign-in budget counts ordinary starts, not callback or API traffic', async () => {
  const origin = 'https://beam.example';
  let now = 0;
  const auth = createOrgAuth({
    origin, clientId: '123-test.apps.googleusercontent.com', clientSecret: 'fixture', now: () => now,
    fetcher: () => { throw Error('These local sign-in routes must not call Google'); },
  });
  const route = createOrganizationRouter({ origin, auth, store: {}, loginAdmission: createLoginAdmission({
    now: () => now, windowMs: 2500, maxStarts: 1,
  }) });
  const source = () => '192.0.2.1';
  const start = () => new Request(origin + '/auth/google/start');
  const wrongMethod = new Request(start().url, { method: 'POST' });
  const crossSite = new Request(start().url, { headers: { 'Sec-Fetch-Site': 'cross-site' } });

  assert.equal((await route(start())).status, 400);
  assert.equal((await route(wrongMethod, source)).status, 405);
  assert.equal((await route(crossSite, source)).status, 403);
  const first = await route(start(), source);
  assert.equal(first.status, 303);
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  const cookieValue = first.headers.get('set-cookie').split(';')[0];

  const denied = await route(start(), source);
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('Retry-After'), '3');
  assert.equal(denied.headers.get('Cache-Control'), 'no-store');
  assert.equal(denied.headers.get('Set-Cookie'), null);
  assert.deepEqual(await denied.json(), { error: 'too_many_requests' });
  assert.equal((await route(start(), () => '192.0.2.2')).status, 303);

  const callback = new Request(origin + '/auth/google/callback?' + new URLSearchParams({
    state, error: 'access_denied',
  }), { headers: { cookie: cookieValue } });
  assert.equal((await route(callback, source)).headers.get('location'), origin + '/?orgAuth=cancelled');
  assert.equal((await route(new Request(origin + '/api/org/session'), source)).status, 200);
  now = 2499;
  assert.equal((await route(start(), source)).headers.get('Retry-After'), '1');
  now = 2500;
  assert.equal((await route(start(), source)).status, 303);
});

test('login identities are bounded until expiry; a live budget is never evicted', () => {
  let now = 0;
  const admit = createLoginAdmission({ now: () => now, windowMs: 2000, maxStarts: 1, maxClients: 2 });
  assert.equal(admit('192.0.2.1'), 0);
  now = 500;
  assert.equal(admit('192.0.2.2'), 0);
  assert.equal(admit('192.0.2.3'), 2);
  assert.equal(admit('192.0.2.1'), 2);
  now = 2000;
  assert.equal(admit('192.0.2.3'), 0);
  assert.equal(admit('192.0.2.2'), 1);
});

test('the login identity comes from the socket or the configured ingress peer only', () => {
  const direct = createLoginClientResolver();
  assert.equal(direct('::ffff:192.0.2.4', ['192.0.2.9']), '192.0.2.4');
  assert.equal(direct('2001:db8:1:2:11::1'), direct('2001:0db8:0001:0002:16::2'));
  assert.notEqual(direct('2001:db8:1:2::1'), direct('2001:db8:1:3::1'));
  const proxied = createLoginClientResolver('127.0.0.1');
  assert.equal(proxied('::ffff:127.0.0.1', ['192.0.2.9']), '192.0.2.9');
  assert.equal(proxied('192.0.2.4', ['192.0.2.9']), null);
  assert.equal(proxied('127.0.0.1', ['192.0.2.9', '192.0.2.10']), null);
  assert.equal(proxied('127.0.0.1'), null);
  assert.throws(() => createLoginClientResolver('proxy.example'), /ingress proxy IP/);
});
