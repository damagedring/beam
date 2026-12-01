import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const roles = ['owner', 'site_admin', 'brand_admin', 'worker'];
const inviteTTL = 7 * 24 * 60 * 60 * 1000;
const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const eventIdentifier = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const tokenShape = /^[\w-]{43}$/;
const hash = value => createHash('sha256').update(value).digest('hex');

function fail(status, detail) {
 const error = new Error(detail);
 error.status = status;
 throw error;
}

function nameValue(value) {
 const clean = typeof value === 'string' ? value.trim().normalize('NFC').replace(/\s+/gu, ' ') : '';
 if (!clean || clean.length > 100 || /\p{C}/u.test(clean)) fail(400, 'invalid-name');
 return clean;
}

function emailValue(value) {
 const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
 if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(email) || /\p{C}/u.test(email)) fail(400, 'invalid-email');
 return email;
}

function userValue(user) {
 if (!user || typeof user.id !== 'string' || !user.id || user.id.length > 255 || /\p{C}/u.test(user.id)) fail(401, 'authentication-required');
 return { id: user.id, email: emailValue(user.email) };
}

function key(value) {
 return value.toLowerCase().normalize('NFC');
}

function googleFolder(value) {
 if (value === null) return null;
 if (typeof value !== 'string' || value.length > 750) fail(400, 'invalid-drive-folder');
 const input = value.trim();
 // Accept only Drive folder paths. Strip benign sharing-source arguments.
 if (!/^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]{1,180}\/?(?:\?[\w=&-]+)?$/.test(input)) fail(400, 'invalid-drive-folder');
 const url = new URL(input);
 const params = [...url.searchParams];
 if (params.length !== new Set(params.map(([name]) => name)).size || params.some(([name, v]) =>
  name === 'resourcekey' ? !/^[\w-]{1,200}$/.test(v) : name === 'usp' ? !['sharing', 'drive_link'].includes(v) : true
 )) fail(400, 'invalid-drive-folder');
 const resourceKey = url.searchParams.get('resourcekey');
 return url.origin + url.pathname.replace(/\/$/, '') + (resourceKey ? '?resourcekey=' + resourceKey : '');
}

const schema = [
 'CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;',
 'CREATE TABLE IF NOT EXISTS organization_members (',
 ' org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, id TEXT NOT NULL, subject TEXT NOT NULL, email TEXT NOT NULL,',
 ' PRIMARY KEY (org_id,id), UNIQUE (org_id,subject)',
 ') STRICT;',
 'CREATE TABLE IF NOT EXISTS organization_scopes (',
 ' org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, id TEXT NOT NULL, site TEXT NOT NULL, brand TEXT NOT NULL,',
 ' site_key TEXT NOT NULL, brand_key TEXT NOT NULL, PRIMARY KEY (org_id,id), UNIQUE (org_id,site_key,brand_key)',
 ') STRICT;',
 'CREATE TABLE IF NOT EXISTS organization_grants (',
 " org_id TEXT NOT NULL, member_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','site_admin','brand_admin','worker')), scope_id TEXT,",
 " CHECK((role='owner' AND scope_id IS NULL) OR (role<>'owner' AND scope_id IS NOT NULL)),",
 ' FOREIGN KEY (org_id,member_id) REFERENCES organization_members(org_id,id) ON DELETE CASCADE,',
 ' FOREIGN KEY (org_id,scope_id) REFERENCES organization_scopes(org_id,id) ON DELETE CASCADE,',
 ' UNIQUE (org_id,member_id,role,scope_id)',
 ') STRICT;',
 "CREATE UNIQUE INDEX IF NOT EXISTS organization_one_owner ON organization_grants(org_id) WHERE role='owner';",
 'CREATE TABLE IF NOT EXISTS organization_invites (',
 " token_hash TEXT PRIMARY KEY, org_id TEXT NOT NULL, email TEXT NOT NULL, issuer_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('site_admin','brand_admin','worker')),",
 ' scope_id TEXT NOT NULL, expires_at INTEGER NOT NULL,',
 ' FOREIGN KEY (org_id,scope_id) REFERENCES organization_scopes(org_id,id) ON DELETE CASCADE,',
 ' FOREIGN KEY (org_id,issuer_id) REFERENCES organization_members(org_id,id) ON DELETE CASCADE',
 ') STRICT;',
 'CREATE INDEX IF NOT EXISTS organization_invites_expiry ON organization_invites(expires_at);',
 'CREATE TABLE IF NOT EXISTS organization_worker_folders (',
 ' org_id TEXT NOT NULL, scope_id TEXT NOT NULL, member_id TEXT NOT NULL, folder_url TEXT NOT NULL, folder_key TEXT NOT NULL,',
 ' PRIMARY KEY (org_id,scope_id,member_id), UNIQUE(org_id,folder_key),',
 ' FOREIGN KEY (org_id,scope_id) REFERENCES organization_scopes(org_id,id) ON DELETE CASCADE,',
 ' FOREIGN KEY (org_id,member_id) REFERENCES organization_members(org_id,id) ON DELETE CASCADE',
 ') STRICT;',
 'CREATE TABLE IF NOT EXISTS organization_inspections (',
 ' org_id TEXT NOT NULL, scope_id TEXT NOT NULL, member_id TEXT NOT NULL, event_id TEXT NOT NULL, digest TEXT NOT NULL,',
 ' workflow TEXT NOT NULL, inspected_at TEXT NOT NULL, outcome TEXT NOT NULL, scan_count INTEGER NOT NULL,',
 ' PRIMARY KEY (org_id,member_id,event_id),',
 ' FOREIGN KEY (org_id,scope_id) REFERENCES organization_scopes(org_id,id) ON DELETE CASCADE,',
 ' FOREIGN KEY (org_id,member_id) REFERENCES organization_members(org_id,id) ON DELETE CASCADE',
 ') STRICT;',
 'CREATE INDEX IF NOT EXISTS organization_history_by_scope ON organization_inspections(org_id,scope_id,inspected_at DESC);',
 'CREATE INDEX IF NOT EXISTS organization_histories_by_worker ON organization_inspections(org_id,scope_id,member_id,inspected_at DESC);',
].join('\n');

const scopesSql = 'SELECT id,site,brand,site_key AS siteKey,brand_key AS brandKey FROM organization_scopes WHERE org_id=?';
const grantSql = 'SELECT g.role,g.scope_id AS scopeId,s.site_key AS siteKey,s.brand_key AS brandKey FROM organization_grants g LEFT JOIN organization_scopes s ON s.org_id=g.org_id AND s.id=g.scope_id WHERE g.org_id=? AND g.member_id=?';
const workerSql = 'SELECT g.scope_id AS scopeId,g.member_id AS memberId,m.email,f.folder_url AS folderUrl ' +
 'FROM organization_grants g JOIN organization_members m ON m.org_id=g.org_id AND m.id=g.member_id ' +
 'LEFT JOIN organization_worker_folders f ON f.org_id=g.org_id AND f.scope_id=g.scope_id AND f.member_id=g.member_id ' +
 "WHERE g.org_id=? AND g.scope_id=? AND g.role='worker'";
const historySql = 'SELECT h.event_id AS eventId,h.scope_id AS scopeId,h.member_id AS memberId,m.email,h.workflow,h.inspected_at AS at,h.outcome,h.scan_count AS scanCount ' +
 'FROM organization_inspections h JOIN organization_members m ON m.org_id=h.org_id AND m.id=h.member_id WHERE h.org_id=? AND h.scope_id=?';
const historySort = ' ORDER BY h.inspected_at DESC,h.event_id DESC LIMIT 250';

const bestRole = grants => roles.find(role => grants.some(g => g.role === role));
const isOwner = grants => grants.some(g => g.role === 'owner');
const canManage = (grants, s) => grants.some(g => g.role === 'owner' ||
 (g.role === 'site_admin' && g.siteKey === s.siteKey) || (g.role === 'brand_admin' && g.brandKey === s.brandKey));
const canWork = (grants, s) => grants.some(g => g.role === 'worker' && g.scopeId === s.id);
const canSee = (grants, s) => canManage(grants, s) || canWork(grants, s);
const mayInvite = (grants, role, s) => role === 'worker' ? canManage(grants, s) : isOwner(grants);

function inspectionSummary(log) {
 const allowed = ['workflow', 'at', 'outcome', 'scanCount'];
 if (!log || typeof log !== 'object' || Array.isArray(log) || Object.keys(log).length !== allowed.length ||
  !allowed.every(name => Object.hasOwn(log, name)) || !['return', 'outbound', 'inventory'].includes(log.workflow) ||
  !['matched', 'difference'].includes(log.outcome) || !Number.isSafeInteger(log.scanCount) || log.scanCount < 1 || log.scanCount > 200000 ||
  typeof log.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(log.at) || !Number.isFinite(Date.parse(log.at))
 ) fail(400, 'invalid-inspection-log');
 const at = new Date(log.at).toISOString();
 if (at !== (log.at.includes('.') ? log.at : log.at.slice(0, -1) + '.000Z')) fail(400, 'invalid-inspection-log');
 return { workflow:log.workflow, at, outcome:log.outcome, scanCount:log.scanCount };
}

export function createOrganizationStore(dbPath, { now = Date.now } = {}) {
 if (typeof dbPath !== 'string' || !dbPath) throw new TypeError('Organization database path is required');
 const db = new DatabaseSync(dbPath);
 db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
 db.exec(schema);
 const queries = new Map();
 const stmt = sql => {
  if (!queries.has(sql)) queries.set(sql, db.prepare(sql));
  return queries.get(sql);
 };
 function transaction(run) {
  db.exec('BEGIN IMMEDIATE');
  try {
   const result = run();
   db.exec('COMMIT');
   return result;
  } catch (e) {
   db.exec('ROLLBACK');
   throw e;
  }
 }
 const grantsFor = (orgId, memberId) => stmt(grantSql).all(orgId, memberId);
 function membership(user, orgId) {
  if (typeof orgId !== 'string' || !identifier.test(orgId)) fail(404, 'organization-not-found');
  const member = stmt('SELECT id FROM organization_members WHERE org_id=? AND subject=?').get(orgId, user.id);
  if (!member) fail(404, 'organization-not-found');
  const grants = grantsFor(orgId, member.id);
  if (!grants.length) fail(404, 'organization-not-found');
  return { id:member.id, grants };
 }
 function findScope(orgId, scopeId) {
  if (typeof scopeId !== 'string' || !identifier.test(scopeId)) fail(404, 'scope-not-found');
  const s = stmt(scopesSql + ' AND id=?').get(orgId, scopeId);
  if (!s) fail(404, 'scope-not-found');
  return s;
 }
 function ensureWorker(orgId, scopeId, memberId) {
  if (typeof memberId !== 'string' || !identifier.test(memberId) || !stmt(
   "SELECT 1 FROM organization_grants WHERE org_id=? AND scope_id=? AND member_id=? AND role='worker'"
  ).get(orgId, scopeId, memberId)) fail(404, 'worker-not-found');
 }
 function get(user, orgId) {
  const member = membership(userValue(user), orgId);
  const { name } = stmt('SELECT name FROM organizations WHERE id=?').get(orgId);
  const allScopes = stmt(scopesSql + ' ORDER BY site COLLATE NOCASE,brand COLLATE NOCASE,id').all(orgId);
  const scopes = [], workers = [];
  for (const s of allScopes) {
   if (!canSee(member.grants, s)) continue;
   const manage = canManage(member.grants, s);
   scopes.push({ id:s.id, site:s.site, brand:s.brand, canManage:manage, canWork:canWork(member.grants, s) });
   workers.push(...(manage
    ? stmt(workerSql + ' ORDER BY m.email,m.id').all(orgId, s.id)
    : stmt(workerSql + ' AND g.member_id=?').all(orgId, s.id, member.id)).map(row => ({ ...row })));
  }
  return { id:orgId, name, role:bestRole(member.grants), scopes, workers };
 }
 function list(user) {
  const who = userValue(user);
  return stmt('SELECT o.id,o.name,m.id AS memberId FROM organizations o JOIN organization_members m ON m.org_id=o.id WHERE m.subject=? ORDER BY o.name COLLATE NOCASE,o.id').all(who.id).flatMap(({ id, name, memberId }) => {
   const role = bestRole(grantsFor(id, memberId));
   return role ? [{ id, name, role }] : [];
  });
 }
 function create(user, { name } = {}) {
  const who = userValue(user), clean = nameValue(name), orgId = randomUUID(), memberId = randomUUID();
  return transaction(() => {
   stmt('INSERT INTO organizations(id,name) VALUES(?,?)').run(orgId, clean);
   stmt('INSERT INTO organization_members(org_id,id,subject,email) VALUES(?,?,?,?)').run(orgId, memberId, who.id, who.email);
   stmt("INSERT INTO organization_grants(org_id,member_id,role,scope_id) VALUES(?,?,'owner',NULL)").run(orgId, memberId);
   return get(who, orgId);
  });
 }
 function scope(user, orgId, { site, brand } = {}) {
  const who = userValue(user);
  return transaction(() => {
   const member = membership(who, orgId);
   if (!isOwner(member.grants)) fail(403, 'owner-required');
   const cleanSite = nameValue(site), cleanBrand = nameValue(brand), siteKey = key(cleanSite), brandKey = key(cleanBrand);
   const previous = stmt('SELECT id,site,brand FROM organization_scopes WHERE org_id=? AND site_key=? AND brand_key=?').get(orgId, siteKey, brandKey);
   if (previous) return { ...previous };
   const id = randomUUID();
   stmt('INSERT INTO organization_scopes(org_id,id,site,brand,site_key,brand_key) VALUES(?,?,?,?,?,?)').run(orgId, id, cleanSite, cleanBrand, siteKey, brandKey);
   return { id, site:cleanSite, brand:cleanBrand };
  });
 }
 function invite(user, orgId, { email, role, scopeId } = {}) {
  const who = userValue(user);
  return transaction(() => {
   const issuer = membership(who, orgId), s = findScope(orgId, scopeId);
   if (!roles.slice(1).includes(role)) fail(400, 'invalid-invite-role');
   if (!mayInvite(issuer.grants, role, s)) fail(403, 'invite-forbidden');
   const destination = emailValue(email), token = randomBytes(32).toString('base64url'), issuedAt = now(), expiresAt = issuedAt + inviteTTL;
   stmt('DELETE FROM organization_invites WHERE expires_at<=?').run(issuedAt);
   stmt('INSERT INTO organization_invites(token_hash,org_id,email,issuer_id,role,scope_id,expires_at) VALUES(?,?,?,?,?,?,?)')
    .run(hash(token), orgId, destination, issuer.id, role, s.id, expiresAt);
   return { token, expiresAt };
  });
 }
 function accept(user, { token } = {}) {
  const who = userValue(user);
  if (typeof token !== 'string' || !tokenShape.test(token)) fail(404, 'invite-not-found');
  return transaction(() => {
   const digest = hash(token);
   const entry = stmt('SELECT org_id AS orgId,email,issuer_id AS issuerId,role,scope_id AS scopeId,expires_at AS expiresAt FROM organization_invites WHERE token_hash=?').get(digest);
   if (!entry || entry.email !== who.email || entry.expiresAt <= now()) fail(404, 'invite-not-found');
   const s = findScope(entry.orgId, entry.scopeId);
   if (!mayInvite(grantsFor(entry.orgId, entry.issuerId), entry.role, s)) fail(404, 'invite-not-found');
   const existing = stmt('SELECT id FROM organization_members WHERE org_id=? AND subject=?').get(entry.orgId, who.id);
   const memberId = existing?.id ?? randomUUID();
   if (existing) stmt('UPDATE organization_members SET email=? WHERE org_id=? AND id=?').run(who.email, entry.orgId, memberId);
   else stmt('INSERT INTO organization_members(org_id,id,subject,email) VALUES(?,?,?,?)').run(entry.orgId, memberId, who.id, who.email);
   stmt('INSERT INTO organization_grants(org_id,member_id,role,scope_id) VALUES(?,?,?,?) ON CONFLICT(org_id,member_id,role,scope_id) DO NOTHING')
    .run(entry.orgId, memberId, entry.role, s.id);
   stmt('DELETE FROM organization_invites WHERE token_hash=?').run(digest);
   return get(who, entry.orgId);
  });
 }
 function folder(user, orgId, { scopeId, memberId, url } = {}) {
  const who = userValue(user);
  return transaction(() => {
   const member = membership(who, orgId), s = findScope(orgId, scopeId);
   if (!canManage(member.grants, s)) fail(403, 'folder-forbidden');
   ensureWorker(orgId, s.id, memberId);
   const destination = googleFolder(url);
   if (destination === null) stmt('DELETE FROM organization_worker_folders WHERE org_id=? AND scope_id=? AND member_id=?').run(orgId, s.id, memberId);
   else {
    // A folder can never stand for two worker/brand assignments within an organization.
    const folderKey = new URL(destination).pathname.split('/').at(-1);
    const used = stmt('SELECT 1 FROM organization_worker_folders WHERE org_id=? AND folder_key=? AND (scope_id<>? OR member_id<>?)')
     .get(orgId, folderKey, s.id, memberId);
    if (used) fail(409, 'folder-already-assigned');
    stmt('INSERT INTO organization_worker_folders(org_id,scope_id,member_id,folder_url,folder_key) VALUES(?,?,?,?,?) ON CONFLICT(org_id,scope_id,member_id) DO UPDATE SET folder_url=excluded.folder_url,folder_key=excluded.folder_key')
     .run(orgId, s.id, memberId, destination, folderKey);
   }
   return { scopeId:s.id, memberId, url:destination };
  });
 }
 function history(user, orgId, { scopeId } = {}) {
  const member = membership(userValue(user), orgId), s = findScope(orgId, scopeId);
  if (!canSee(member.grants, s)) fail(403, 'history-forbidden');
  return (canManage(member.grants, s)
   ? stmt(historySql + historySort).all(orgId, s.id)
   : stmt(historySql + ' AND h.member_id=?' + historySort).all(orgId, s.id, member.id)).map(row => ({ ...row }));
 }
 function record(user, orgId, { scopeId, eventId, log } = {}) {
  const who = userValue(user);
  return transaction(() => {
   const member = membership(who, orgId), s = findScope(orgId, scopeId);
   if (!canWork(member.grants, s)) fail(403, 'worker-assignment-required');
   if (typeof eventId !== 'string' || !eventIdentifier.test(eventId)) fail(400, 'invalid-inspection-log');
   const summary = inspectionSummary(log), event = eventId.toLowerCase().replaceAll('-', '');
   const digest = hash(JSON.stringify(summary));
   const previous = stmt('SELECT scope_id AS scopeId,digest FROM organization_inspections WHERE org_id=? AND member_id=? AND event_id=?').get(orgId, member.id, event);
   if (previous) {
    if (previous.scopeId !== s.id || previous.digest !== digest) fail(409, 'inspection-event-conflict');
    return { eventId, duplicate:true };
   }
   stmt('INSERT INTO organization_inspections(org_id,scope_id,member_id,event_id,digest,workflow,inspected_at,outcome,scan_count) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(orgId, s.id, member.id, event, digest, summary.workflow, summary.at, summary.outcome, summary.scanCount);
   return { eventId, duplicate:false };
  });
 }
 return { list, get, create, scope, invite, accept, folder, history, record, close: () => db.close() };
}
