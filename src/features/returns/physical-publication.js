import { completionDelivery } from '../../platform/completion-deliveries.js';
import { isDigest, validOrganizationEvent } from '../../platform/organization-history.js';

export function physicalWorkspaceFor(route, fallback) {
  if (route?.provider !== 'organization-drive') return fallback;
  try {
    const parts = JSON.parse(route.destination);
    if (!Array.isArray(parts) || parts.length !== 6 || parts.some(value=>typeof value !== 'string')) return fallback;
    return JSON.stringify(['organization-drive', ...parts.slice(0,3)]);
  } catch { return fallback; }
}

export function physicalAdmission(record, routes, reference) {
  const route = routes.find(candidate => candidate.provider === 'organization-drive');
  if (!route) return record;
  const archive=routes.find(candidate=>candidate.provider==='archive-inbox');
  return {...record, publication: {
    route,
    reference: isDigest(reference) ? reference : null,
    runId: crypto.randomUUID(),
    previous: null,
  },...(archive?{archiveDelivery:{destination:archive.destination,generation:archive.generation}}:{})};
}

export function physicalRevision(record, at, id = crypto.randomUUID()) {
  if (!record.publication) return {record, entries:[]};
  const {route, reference, runId, previous} = record.publication;
  const scanCount = record.events.reduce((total, event) => total + event.qty, 0);
  const owner = {workflow:'blind-return', runId, workspaceId:record.workspaceId, revision:id};
  // Publish only a pseudonymous work identifier and summary. No waybill, store, SKU or scan rows.
  const event = {version:2, id, workflow:owner.workflow, runId, work:runId, carton:null, method:null,
    previousRevision:previous, reference, profile:route.profile, at, outcome:'recorded', scanCount};
  if (!validOrganizationEvent(event, route.profile.fileId)) throw Error('Invalid blind inspection summary');
  return {record:{...record,publication:{...record.publication,previous:id}},
    entries:[completionDelivery(route,owner,at,JSON.stringify(event))]};
}

export function validPhysicalPublication(value) {
  if (!value || Object.keys(value).length !== 4 || !value.route ||
      Object.keys(value.route).length !== 4 || value.route.provider !== 'organization-drive' ||
      typeof value.route.destination !== 'string' || value.route.destination.length > 1120 ||
      typeof value.route.generation !== 'string' || value.route.generation.length > 160 ||
      !value.route.generation || !value.route.destination) return false;
  const {runId, previous, reference, route} = value;
  return validOrganizationEvent({version:2, id:runId, workflow:'blind-return', runId, work:runId,
    carton:null,method:null,previousRevision:previous,reference,profile:route.profile,
    at:'2026-01-01T00:00:00.000Z',outcome:'recorded',scanCount:1},route.profile?.fileId);
}
