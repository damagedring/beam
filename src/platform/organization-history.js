// The organization stream contains inspection summaries only. RAW and scan payloads stay local.
export const historyFormat = 'beam-organization-history';
export const maxHistoryRows = 5000;
export const historyBytes = 2_000_000;
export const docsHistoryUnits = 900_000;
const historyEncoder = new TextEncoder();

export function historyCapacity(text, rows, docs) {
  const measures = [
    {unit:'events', used:rows, limit:maxHistoryRows},
    {unit:'utf8-bytes', used:historyEncoder.encode(text).length, limit:historyBytes},
    ...(docs ? [{unit:'utf16-units', used:text.length + 1, limit:docsHistoryUnits}] : []),
  ];
  return {
    measures,
    exceeds: measures.some(row => row.used > row.limit),
    state: measures.some(row => row.used >= row.limit) ? 'full' :
      measures.some(row => row.used >= row.limit * 0.9) ? 'near-full' : 'available',
  };
}

export const profileBytes = 2_000_000;
export const isDriveId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value);
export const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value);
const keys = (object, fields) => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.keys(object).length === fields.length && fields.every(key => Object.hasOwn(object, key));

// Preserve old Shared Drive bindings byte-for-byte. Personal folders are bound
// to one canonical Google owner; the colon makes the two storage kinds disjoint.
export const storageIdentity = target => {
  if (isDriveId(target?.driveId) && target.ownerId === undefined) return target.driveId;
  if (isDriveId(target?.ownerId) && target.driveId === undefined) return 'owner:' + target.ownerId;
  return null;
};
export const validFileTarget = target => !!storageIdentity(target) &&
  [target?.folderId, target?.fileId].every(isDriveId);
export const streamBinding = (organization, workspace, account, target) =>
  JSON.stringify([organization, workspace, account, storageIdentity(target), target.folderId, target.fileId]);

export function validStreamBinding(binding, organization, workspace, fileId) {
  if (typeof binding !== 'string' || binding.length > 1120) return false;
  try {
    const parts = JSON.parse(binding);
    if (!Array.isArray(parts) || parts.length !== 6) return false;
    const [org, space, account, storage, folder, file] = parts;
    const validStorage = isDriveId(storage) ||
      typeof storage === 'string' && storage.startsWith('owner:') && isDriveId(storage.slice(6));
    return [org, space, account, folder, file].every(isDriveId) && validStorage &&
      org === organization && space === workspace && file === fileId && JSON.stringify(parts) === binding;
  } catch { return false; }
}
export const validProfileIdentity = profile => keys(profile, ['fileId', 'revision']) &&
  isDriveId(profile.fileId) && isDigest(profile.revision);

export function validOrganizationEvent(event, profileFileId) {
  if (!keys(event, ['version', 'id', 'workflow', 'runId', 'work', 'carton', 'method', 'previousRevision',
    'reference', 'profile', 'at', 'outcome', 'scanCount'])) return false;
  const {workflow, method, carton} = event;
  const blind = event.version === 2 && workflow === 'blind-return';
  return (blind || event.version === 1) && uuid(event.id) && identifier(event.runId) && identifier(event.work) &&
    (carton === null || identifier(carton)) &&
    (workflow === 'inventory' ? method === (carton === null ? 'location' : 'carton') :
      (workflow === 'return' || blind) ? carton === null && method === null : workflow === 'outbound' && method === null) &&
    (event.previousRevision === null || uuid(event.previousRevision)) && (isDigest(event.reference) || blind && event.reference === null) &&
    validProfileIdentity(event.profile) && event.profile.fileId === profileFileId &&
    typeof event.at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event.at) &&
    Number.isFinite(Date.parse(event.at)) && new Date(event.at).toISOString() === event.at &&
    (blind ? event.outcome === 'recorded' : ['matched', 'difference'].includes(event.outcome)) && Number.isSafeInteger(event.scanCount) &&
    event.scanCount >= (blind ? 1 : 0) && event.scanCount <= 500_000;
}

export function historyStream(binding, events = []) {
  return {format: historyFormat, version: 1, binding, events};
}

export function readOrganizationHistory(text, binding, profileFileId) {
  const value = JSON.parse(text);
  if (!keys(value, ['format', 'version', 'binding', 'events']) || value.format !== historyFormat ||
      value.version !== 1 || value.binding !== binding || !Array.isArray(value.events) ||
      value.events.length > maxHistoryRows) throw Error('malformed');
  const events = new Map(), rechecked = new Set();
  for (const event of value.events) {
    if (!validOrganizationEvent(event, profileFileId) || events.has(event.id)) throw Error('malformed');
    if (event.previousRevision) {
      const previous = events.get(event.previousRevision);
      if (!previous || previous.runId !== event.runId || previous.work !== event.work ||
          previous.workflow !== event.workflow || previous.carton !== event.carton ||
          rechecked.has(previous.id)) throw Error('malformed');
      rechecked.add(previous.id);
    }
    events.set(event.id, event);
  }
  return value.events;
}

export function sameOrganizationEvent(a, b) {
  return Object.keys(a).every(key => key === 'profile' ?
    a.profile.fileId === b.profile.fileId && a.profile.revision === b.profile.revision : a[key] === b[key]);
}
