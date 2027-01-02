import { createReadStream } from 'node:fs';
import { lstat, open, readFile, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, isAbsolute, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { beamResponseHeaders } from './http-response-policy.mjs';
import { createLoginAdmission, createLoginClientResolver } from './login-admission.mjs';
import { createOrganizationDriveRouter } from './organization-drive.mjs';
import { createOrganizationDriveRoster } from './organization-drive-roster.mjs';
import { archiveWriterRefresh, connectOrganizationArchive, heldOrganizationArchive } from './organization-drive-archive.mjs';

const entry = '/beam/';
const prefix = '/integrations/organization-drive/';
const distPath = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const cacheControl = 'Cache-Control';
const under = (root, file) => file === root || file.startsWith(root + sep);

export function createOrganizationLoginAdmission(options = {}) {
  const oneSource = createLoginAdmission({maxStarts: 12, ...options.source});
  const oneHost = createLoginAdmission({maxStarts: 120, maxClients: 1, ...options.host});
  return client => oneSource(client) || oneHost('host');
}

export async function loadOrganizationDriveRoster(filepath, dist) {
  if (!filepath || !isAbsolute(filepath)) throw Error('Set an absolute private BEAM_ORG_DRIVE_ROSTER path');
  const source = await realpath(filepath);
  if (under(dist, source)) throw Error('Organization Drive roster must be outside dist');
  const file = await open(source, 'r');
  try {
    const info = await file.stat();
    const bytes = 512 * 1024;
    if (!info.isFile() || info.size < 2 || info.size > bytes) throw Error('Invalid organization Drive roster size');
    const buffer = Buffer.alloc(info.size + 1);
    let read = 0;
    while (read < buffer.length) {
      const {bytesRead} = await file.read(buffer, read, buffer.length - read, read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== info.size || (await file.stat()).mtimeMs !== info.mtimeMs) throw Error('Organization Drive roster changed while loading');
    let value;
    try { value = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buffer.subarray(0, read))); }
    catch { throw Error('Invalid organization Drive roster JSON'); }
    return createOrganizationDriveRoster(value);
  } finally {
    await file.close();
  }
}

export async function createOrganizationDriveHost({
  origin, rosterPath, clientId, clientSecret, stateSecret, trustedProxy, distDirectory = distPath,
  request, getDocsWriterToken, docsWriterAccount, authorizeDocsPublication, admitLogin = createOrganizationLoginAdmission(),
  archiveDbPath, getArchiveWriterToken, archiveStoreOptions, now,
}) {
  const dist = await realpath(distDirectory);
  const index = await realpath(resolve(dist, 'index.html'));
  if (!under(dist, index) || !(await readFile(index, 'utf8')).includes('id="organizationDriveConnect"')) {
    throw Error('Build Beam with BEAM_ORGANIZATION_DRIVE=1 first');
  }
  const {archive, ...roster} = await loadOrganizationDriveRoster(rosterPath, dist);
  const resolveClient = createLoginClientResolver(trustedProxy);
  let collection = archive && heldOrganizationArchive(archive);
  if (archive && !collection) {
    if (!archiveDbPath || !isAbsolute(archiveDbPath) || typeof getArchiveWriterToken !== 'function') {
      throw Error('Set the private archive database path and separate Drive writer');
    }
    const directory = await realpath(dirname(archiveDbPath));
    const filename = resolve(directory, basename(archiveDbPath));
    if (under(dist, filename) || filename === await realpath(rosterPath)) throw Error('Use a separate private archive database');
    const existing = await lstat(filename).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) throw Error('Use a dedicated archive database file');
    collection = await connectOrganizationArchive({policy: archive, filename, request, getWriterToken: getArchiveWriterToken,
      storeOptions: {now, ...archiveStoreOptions}});
  }
  let route;
  try {
    route = createOrganizationDriveRouter({
      origin, entryPath: entry, ...roster, clientId, clientSecret, stateSecret,
      request, now, admitLogin, protectedHistory: true, getDocsWriterToken, docsWriterAccount, authorizeDocsPublication,
      archiveCollection: collection?.service,
    });
  } catch (error) {
    collection?.close();
    throw error;
  }

  const server = createServer(async (req, res) => {
    const stop = new AbortController();
    res.once('close', () => stop.abort());
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      const url = new URL(req.url, origin);
      if (!req.url?.startsWith('/') || req.url.startsWith('//') || url.origin !== origin) {
        res.writeHead(400).end(); return;
      }
      if (url.pathname.startsWith(prefix)) {
        const hasBody = !['GET', 'HEAD'].includes(req.method);
        const incoming = new Request(url, {
          method: req.method, headers: req.headers, signal: stop.signal,
          ...(hasBody ? {body: Readable.toWeb(req), duplex: 'half'} : {}),
        });
        const client = url.pathname === prefix + 'start'
          ? resolveClient(req.socket.remoteAddress, req.headersDistinct['x-beam-client-ip']) : null;
        const reply = await route(incoming, client);
        const headers = Object.fromEntries(reply.headers);
        const cookies = reply.headers.getSetCookie();
        if (cookies.length) headers['set-cookie'] = cookies;
        res.writeHead(reply.status, headers).end(reply.body ? Buffer.from(await reply.arrayBuffer()) : null);
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
      if (['/', '/beam', '/beam/index.html'].includes(url.pathname) ||
          (url.pathname === entry && !url.searchParams.has('organization'))) {
        const target = entry + '?organization=' + encodeURIComponent(roster.organization);
        res.writeHead(303, {Location: target, [cacheControl]: 'no-store'}).end();
        return;
      }
      if (!url.pathname.startsWith(entry)) { res.writeHead(404).end(); return; }
      const path = decodeURIComponent(url.pathname.slice(entry.length)) || 'index.html';
      if (!/^[\w./-]+$/.test(path) || path.split('/').some(part => !part || part.startsWith('.')) ||
          !Object.hasOwn(types, extname(path))) { res.writeHead(404).end(); return; }
      const file = await realpath(resolve(dist, path)).catch(() => null);
      if (!file || !under(dist, file)) { res.writeHead(404).end(); return; }
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) { res.writeHead(404).end(); return; }
      const type = types[extname(path)];
      res.writeHead(200, {...beamResponseHeaders(type), 'Content-Type': type,
        'Content-Length': info.size, [cacheControl]: 'no-cache'});
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (res.headersSent) res.destroy();
      else res.writeHead(error instanceof URIError ? 400 : 500, {[cacheControl]: 'no-store'}).end();
    }
  }, {requestTimeout: 30_000, headersTimeout: 15_000});
  if (collection) server.once('close', collection.close);
  return server;
}

export async function serveOrganizationDrive(env = process.env) {
  const port = Number(env.PORT ?? 8789);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Set a valid PORT');
  const server = await createOrganizationDriveHost({
    origin: env.BEAM_ORG_DRIVE_ORIGIN, rosterPath: env.BEAM_ORG_DRIVE_ROSTER,
    clientId: env.BEAM_ORG_DRIVE_CLIENT_ID, clientSecret: env.BEAM_ORG_DRIVE_CLIENT_SECRET,
    stateSecret: env.BEAM_ORG_DRIVE_STATE_SECRET, trustedProxy: env.BEAM_ORG_TRUSTED_PROXY,
    archiveDbPath: env.BEAM_ORG_DRIVE_ARCHIVE_DB,
    getArchiveWriterToken: env.BEAM_ORG_DRIVE_ARCHIVE_WRITER_REFRESH_TOKEN ? archiveWriterRefresh({
      clientId: env.BEAM_ORG_DRIVE_CLIENT_ID, clientSecret: env.BEAM_ORG_DRIVE_CLIENT_SECRET,
      refreshToken: env.BEAM_ORG_DRIVE_ARCHIVE_WRITER_REFRESH_TOKEN,
    }) : undefined,
  });
  return server.listen(port, '127.0.0.1', () => process.stdout.write('Beam organization Drive host ready on port ' + port + '\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  serveOrganizationDrive().catch(() => {
    process.stderr.write('Beam organization Drive host failed to start; check local configuration and build.\n');
    process.exitCode = 1;
  });
}
