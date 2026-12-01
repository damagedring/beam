import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createOrganizationStore } from '../organization-server/store.mjs';

const person = name => ({ id:'subject-'+name, email:name+'@example.test' });
const add = (store, owner, worker, org, scope, role='worker') =>
 store.accept(worker, { token:store.invite(owner, org.id, { email:worker.email, scopeId:scope.id, role }).token });
const status = code => ({ status:code });
const scopeIds = detail => new Set(detail.scopes.map(s => s.id));
const maySee = (...scopes) => new Set(scopes.map(s => s.id));
const log = { workflow:'return', at:'2026-08-31T08:00:00.000Z', outcome:'matched', scanCount:5 };

test('organization membership and owner scopes persist without exposing subject identifiers', t => {
 const dir = mkdtempSync(join(tmpdir(), 'beam-org-test-'));
 t.after(() => rmSync(dir, { recursive:true,force:true }));
 const path = join(dir, 'beam.sqlite');
 const owner = person('owner');
 const first = createOrganizationStore(path);
 const org = first.create(owner, { name:' Warehouse A  ' });
 const created = first.scope(owner, org.id, { site:'Gimpo',brand:'RETAIL A' });
 assert.deepEqual(first.scope(owner, org.id, { site:'gimpo', brand:'retail a' }), created);
 assert.deepEqual(first.list(owner), [{id:org.id,name:'Warehouse A',role:'owner'}]);
 const peerOrg = first.create(person('peer'), { name:'Warehouse B' });
 assert.throws(() => first.get(owner, peerOrg.id), status(404));
 first.close();
 const reopened = createOrganizationStore(path);
 t.after(() => reopened.close());
 assert.deepEqual(scopeIds(reopened.get(owner, org.id)), maySee(created));
 assert.deepEqual(reopened.list(person('uninvited')), []);
 assert.equal(JSON.stringify(reopened.get(owner, org.id)).includes('subject-'),false);
});

test('site and brand managers can invite only workers in their scopes and overlapping roles remain bounded', t => {
 const store = createOrganizationStore(':memory:');
 t.after(() => store.close());
 const owner = person('owner'), brandManager = person('brand'), siteManager = person('site'), worker = person('worker'), external = person('external');
 const org = store.create(owner, { name:'Org' }), other = store.create(external, { name:'Other' });
 const ga = store.scope(owner, org.id, { site:'Gimpo', brand:'A' });
 const gb = store.scope(owner, org.id, { site:'Gimpo', brand:'B' });
 const ba = store.scope(owner, org.id, { site:'Busan', brand:'A' });
 const bb = store.scope(owner, org.id, { site:'Busan', brand:'B' });
 const otherScope = store.scope(external, other.id, { site:'Gimpo', brand:'A' });
 add(store, owner, brandManager, org, ga, 'brand_admin');
 add(store, owner, siteManager, org, ga, 'site_admin');
 assert.deepEqual(scopeIds(store.get(brandManager, org.id)), maySee(ga, ba));
 assert.deepEqual(scopeIds(store.get(siteManager, org.id)), maySee(ga, gb));
 const invite = (issuer, role, s) => store.invite(issuer, org.id, { scopeId:s.id, email:worker.email, role });
 assert.throws(() => invite(brandManager, 'site_admin', ga), status(403));
 assert.throws(() => invite(brandManager, 'worker', gb), status(403));
 assert.throws(() => invite(siteManager, 'worker', bb), status(403));
 assert.throws(() => invite(owner, 'worker', otherScope), status(404));
 assert.throws(() => store.scope(siteManager, org.id, { site:'Daegu',brand:'C' }), status(403));
 add(store, brandManager, worker, org, ba);
 add(store, siteManager, worker, org, gb);
 const detail = store.get(worker, org.id);
 assert.deepEqual(scopeIds(detail), maySee(ba, gb));
 assert.equal(new Set(detail.workers.map(w => w.memberId)).size, 1);
 assert.ok(detail.scopes.every(s => s.canManage === false && s.canWork === true));
 assert.throws(() => store.history(worker, org.id, { scopeId:ga.id }), status(403));
 add(store, owner, siteManager, org, bb, 'brand_admin');
 assert.deepEqual(scopeIds(store.get(siteManager, org.id)), maySee(ga, gb, bb));
 assert.throws(() => invite(siteManager, 'worker', ba), status(403));
});

test('invitations are single-use, time-bounded and bound to email rather than incidental account identity', t => {
 let now = 12345;
 const store = createOrganizationStore(':memory:', { now:() => now });
 t.after(() => store.close());
 const owner = person('owner'), target = person('target');
 const org = store.create(owner, { name:'Team' });
 const scope = store.scope(owner, org.id, {site:'Site',brand:'A'});
 const invitation = () => store.invite(owner, org.id, {email:target.email.toUpperCase(),role:'worker',scopeId:scope.id});
 const first = invitation();
 assert.ok(/^[\w-]{43}$/.test(first.token));
 assert.ok(first.expiresAt > now);
 assert.throws(() => store.accept(person('not-target'), { token:first.token }), status(404));
 assert.equal(store.accept(target, { token:first.token }).role,'worker');
 assert.throws(() => store.accept(target, { token:first.token }), status(404));
 const expired = invitation();
 now = expired.expiresAt;
 assert.throws(() => store.accept(target, { token:expired.token }), status(404));
 assert.throws(() => store.accept(target, { token:'not-a-token' }), status(404));
});

test('Drive folder links stay scoped to the assigned worker and calendar history sends summary only', t => {
 const store = createOrganizationStore(':memory:');
 t.after(() => store.close());
 const owner = person('owner'), worker = person('worker'), other = person('other');
 const org = store.create(owner, { name:'Team' });
 const a = store.scope(owner, org.id, {site:'Site',brand:'A'});
 const b = store.scope(owner, org.id, {site:'Site',brand:'B'});
 const w = add(store, owner, worker, org, a).workers[0];
 const x = add(store, owner, other, org, a).workers[0];
 add(store, owner, worker, org, b);
 const args = {scopeId:a.id,memberId:w.memberId};
 for (const url of [
  'https://evil.example/drive/folders/123', 'https://drive.google.com.evil.example/drive/folders/123',
  'https://drive.google.com:44/drive/folders/123', 'https://drive.google.com/drive/folders/%2f123',
  'https://drive.google.com/drive/folders/123?next=evil', 'https://drive.google.com/drive/folders/123?resourcekey=A&resourcekey=B',
  'https://drive.google.com/drive/folders/123#somewhere', 'https://drive.google.com/file/d/123', 'javascript:void(0)',
 ]) assert.throws(() => store.folder(owner, org.id, {...args,url}), status(400));
 assert.throws(() => store.folder(worker, org.id, {...args,url:null}), status(403));
 assert.throws(() => store.folder(owner, org.id, {...args,scopeId:b.id,memberId:x.memberId,url:null}), status(404));
 const url = 'https://drive.google.com/drive/folders/FOLDER-ABC';
 assert.deepEqual(store.folder(owner, org.id, {...args,url:url+'?usp=sharing'}), {...args,url});
 assert.equal(store.get(worker, org.id).workers.find(row => row.scopeId === a.id).folderUrl, url);
 assert.throws(() => store.folder(owner, org.id, {scopeId:b.id,memberId:w.memberId,url:url+'?resourcekey=KEY'}), status(409));
 assert.ok(store.get(other, org.id).workers.every(row => row.memberId !== w.memberId));
 assert.equal(store.get(other, org.id).workers[0].folderUrl, null);
 assert.equal(store.folder(owner, org.id, {...args,url:null}).url, null);
 const eventId = randomUUID();
 const record = {scopeId:a.id,eventId,log};
 assert.throws(() => store.record(owner, org.id, record), status(403));
 assert.throws(() => store.record(worker, org.id, {...record,log:{...log,order:'private'}}), status(400));
 assert.throws(() => store.record(worker, org.id, {...record,log:{...log,scanCount:200001}}), status(400));
 assert.throws(() => store.record(worker, org.id, {...record,log:{...log,at:'2026-02-30T08:00:00Z'}}), status(400));
 assert.deepEqual(store.record(worker, org.id, record), {eventId,duplicate:false});
 assert.deepEqual(store.record(worker, org.id, record), {eventId,duplicate:true});
 assert.throws(() => store.record(worker, org.id, {...record,scopeId:b.id}), status(409));
 assert.throws(() => store.record(worker, org.id, {...record,log:{...log,outcome:'difference'}}), status(409));
 assert.deepEqual(store.history(worker, org.id, {scopeId:a.id}), [{
  eventId:eventId.replaceAll('-',''),scopeId:a.id,memberId:w.memberId,email:worker.email,...log,
 }]);
 assert.deepEqual(store.history(other, org.id, {scopeId:a.id}), []);
 assert.equal(store.history(owner, org.id, {scopeId:a.id}).length, 1);
 assert.deepEqual(store.history(owner, org.id, {scopeId:b.id}), []);
});
