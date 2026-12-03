// @ts-check
import { completionDelivery, createCompletionDeliveryStore } from '../platform/completion-deliveries.js';
import { defaultInspectionWorkspace } from '../platform/inspection-completion-record.js';
import { cartonDriveLog, returnDriveLog } from './drive-completion-log.js';

/** @typedef {import('../platform/completion-deliveries.js').DeliveryAuthority} DeliveryAuthority */
/** @typedef {import('../platform/completion-deliveries.js').DeliveryOwner} DeliveryOwner */
/** @typedef {import('../platform/completion-deliveries.js').ReturnConfirmation} ReturnConfirmation */
/** @typedef {{authority(): DeliveryAuthority | null, flush(): void}} Transport */
/** @typedef {Transport & {inOrganization(): boolean, pausedNotice(): () => void}} OrganizationTransport */
/** @typedef {{eventCode(event: unknown): string, units(event: unknown): number}} ScanProjection */
/** @param {{connections(): {drive: Transport, oneDrive: Transport, organization: OrganizationTransport}, localWarning(): void}} options */
export function createCompletionDeliveryCoordinator({connections,localWarning}) {
  const store=createCompletionDeliveryStore();
  function capture(){
    const {drive,oneDrive,organization}=connections();
    const scoped=organization.inOrganization();
    const transports=scoped?[organization]:[drive,oneDrive];
    const routes=transports.flatMap(provider=>{
      const route=provider.authority();
      return route?[Object.freeze({...route})]:[];
    });
    return {routes,onLocalOnly:scoped&&!routes.length?organization.pausedNotice():null};
  }
  /** @param {DeliveryAuthority[]} routes @param {DeliveryOwner} owner @param {string} at @param {string} outcome @param {unknown[]} events @param {() => unknown} inspection */
  function queue(routes,owner,at,outcome,events,inspection){
    let personal;
    return routes.map(route=>{
      const text=route.provider==='organization'?JSON.stringify({workflow:owner.workflow,at,outcome,scanCount:events.length}):
        (personal??=JSON.stringify(inspection()));
      return completionDelivery(route,owner,at,text);
    });
  }
  /** @param {boolean} enrolled @param {DeliveryAuthority[]} routes */
  function queued(enrolled,routes){
    if(!enrolled){localWarning();return;}
    const {drive,oneDrive,organization}=connections();
    const transports=organization.inOrganization()?[organization]:[drive,oneDrive];
    for(const transport of transports){
      const active=transport.authority();
      if(active&&routes.some(route=>route.provider===active.provider&&route.destination===active.destination&&
        route.generation===active.generation))transport.flush();
    }
  }
  /** @param {Pick<ReturnConfirmation, 'batch' | 'receipt'>} completion */
  function returnLocation(completion){
    return {workspaceId:defaultInspectionWorkspace,runId:completion.batch,receipt:completion.receipt};
  }
  return {
    store,
    personal:()=>!connections().organization.inOrganization(),
    cartons:{capture, queued,
    /** @param {DeliveryAuthority[]} routes @param {import('../platform/inspection-completion-record.js').InspectionScope} scope @param {import('../platform/inspection-completion-record.js').InspectionCompletion} record */
    prepare(routes,scope,record){
      if(!routes.length)return [];
      const owner={workspaceId:scope.workspaceId,workflow:scope.workflow,runId:scope.runId,revision:record.revision};
      return queue(routes,owner,record.completedAt,record.outcome,record.events,()=>cartonDriveLog(scope,record));
    }},
    /** @param {ScanProjection} engine */
    returns:engine=>({capture,queued,
      /** @param {DeliveryAuthority[]} routes @param {ReturnConfirmation} record @param {unknown[]} events */
      persist(routes,record,events){
        const location=returnLocation(record);
        /** @type {DeliveryOwner} */
        const owner={workspaceId:location.workspaceId,workflow:'return',runId:location.runId,revision:crypto.randomUUID()};
        const entries=queue(routes,owner,record.at,record.outcome,events,()=>returnDriveLog(record,events,engine));
        return store.saveReturn(location,record,entries);
      },
      /** @param {Pick<ReturnConfirmation, 'batch' | 'receipt'> & {signature: () => string}} record */
      recover:record=>store.recoverReturn(returnLocation(record),record.signature),
    }),
  };
}
