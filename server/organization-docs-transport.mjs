import {historyBytes, isDriveId} from '../src/platform/organization-history.js';

export const googleDocsMime = 'application/vnd.google-apps.document';
const api = 'https://docs.googleapis.com/v1/documents/';
const revision = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const maxDocLength = 900_000;
const fields = 'documentId,revisionId,tabs(tabProperties(tabId),childTabs,documentTab(body(content)))';
const encoder = new TextEncoder();

function unpack(document, fileId) {
  if (document.documentId !== fileId || document.tabs?.length !== 1) return null;
  const [tab] = document.tabs;
  const id = tab.tabProperties?.tabId;
  if (typeof id !== 'string' || !/^[\w.-]{1,128}$/.test(id) || tab.childTabs?.length) return null;
  const blocks = tab.documentTab?.body?.content;
  if (!Array.isArray(blocks) || blocks.length !== 2 || !blocks[0]?.sectionBreak ||
      !Array.isArray(blocks[1]?.paragraph?.elements)) return null;
  const parts = blocks[1].paragraph.elements;
  if (!parts.length || parts.some(part => typeof part.textRun?.content !== 'string' ||
     part.suggestedDeletionIds?.length || part.suggestedInsertionIds?.length)) return null;
  const text = parts.map(part => part.textRun.content).join('');
  if (!text.endsWith('\n') || text.slice(0, -1).includes('\n') || text.length > maxDocLength) return null;
  const body = text.slice(0, -1);
  if (encoder.encode(body).length > historyBytes) return null;
  return {text: body, tabId: id, revision: revision(document.revisionId) ? document.revisionId : null};
}

export function createOrganizationDocsTransport({request, getWriterToken, fail, readBoundedText}) {
  const headers = token => ({Authorization: 'Bearer ' + token});

  async function call(address, token, signal, options = {}) {
    signal?.throwIfAborted();
    return request(address, {
      redirect: 'error', cache: 'no-store', ...options, headers: {...headers(token), ...options.headers},
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    });
  }

  async function read(token, {fileId}, signal, forWrite = false) {
    if (!isDriveId(fileId)) throw fail(403, 'denied');
    const response = await call(api + fileId + '?' + new URLSearchParams({
      includeTabsContent: 'true', suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS', fields,
    }), token, signal);
    if (response.status === 401) throw fail(401, 'expired');
    if (response.status === 403 || response.status === 404) throw fail(response.status, 'denied');
    if (!response.ok) throw fail(503, 'unavailable');
    let document;
    try { document = JSON.parse(await readBoundedText(response, 8_000_000, undefined, signal)); }
    catch (error) {
      signal?.throwIfAborted();
      if (error.status) throw error;
      throw fail(422, 'malformed');
    }
    const current = unpack(document, fileId);
    if (!current) throw fail(422, 'malformed');
    if (forWrite && !current.revision) throw fail(423, 'write-held');
    return current;
  }

  async function replace({workerToken, target, before, text, signal, authorize, verifyWriter}) {
    if (typeof getWriterToken !== 'function' || typeof authorize !== 'function' || typeof verifyWriter !== 'function') throw fail(423, 'write-held');
    if (!text || text.length + 1 > maxDocLength || encoder.encode(text).length > historyBytes) {
      throw fail(423, 'stream-full');
    }
    const writer = await getWriterToken({target, signal});
    if (typeof writer !== 'string' || !/^[\x21-\x7e]{1,8192}$/.test(writer) || writer === workerToken) {
      throw fail(423, 'write-held');
    }
    await verifyWriter(writer);
    const latest = await read(writer, target, signal, true);
    if (latest.tabId !== before.tabId || latest.text !== before.text) throw fail(409, 'changed');
    // Recheck current actor, scope and exact stored destination before sending a
    // restricted write using the separate editor. Never retry blindly on 400.
    await authorize();
    signal?.throwIfAborted();
    const {tabId, revision: requiredRevisionId} = latest;
    const requests = [
      {deleteContentRange: {range: {tabId, startIndex: 1, endIndex: 1 + latest.text.length}}},
      {insertText: {location: {index: 1, tabId}, text}},
    ];
    const result = await call(api + target.fileId + ':batchUpdate', writer, signal, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({writeControl: {requiredRevisionId}, requests}),
    });
    if (result.status === 400 || result.status === 409 || result.status === 412) {
      const observed = await read(writer, target, signal, true);
      throw fail(observed.revision !== latest.revision ? 409 : 422,
        observed.revision !== latest.revision ? 'changed' : 'malformed');
    }
    if (result.status === 401 || result.status === 403 || result.status === 404) throw fail(423, 'write-held');
    if (!result.ok) throw fail(503, 'unavailable');
  }

  return {read, replace};
}
