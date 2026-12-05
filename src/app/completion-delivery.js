// @ts-check
import { completionDelivery, createCompletionDeliveryStore } from '../platform/completion-deliveries.js';
import { defaultInspectionWorkspace } from '../platform/inspection-completion-record.js';
import { validOrganizationEvent } from '../platform/organization-history.js';
import { cartonDriveLog, returnDriveLog } from './drive-completion-log.js';

/** @typedef {import('../platform/completion-deliveries.js').DeliveryAuthority} DeliveryAuthority */
/** @typedef {import('../platform/completion-deliveries.js').DeliveryOwner} DeliveryOwner */
/** @typedef {import('../platform/completion-deliveries.js').ReturnConfirmation} ReturnConfirmation */
/** @typedef {import('../platform/completion-deliveries.js').OrganizationAdmission} OrganizationAdmission */
/** @typedef {{work:string, carton:string | null, reference:string}} OrganizationWork */
/** @typedef {{authority(): DeliveryAuthority | null, flush(): void}} Transport */
/** @typedef {Transport & {inOrganization(): boolean, pausedNotice(): () => void}} OrganizationTransport */
/** @typedef {{eventCode(event: unknown): string, units(event: unknown): number}} ScanProjection */
/** @param {{connections(): {drive: Transport, oneDrive: Transport, organization: OrganizationTransport}, localWarning(blocked: boolean): void}} options */
export function createCompletionDeliveryCoordinator({connections,localWarning}) {
  const store=createCompletionDeliveryStore();
  /** @param {OrganizationAdmission} [admission] */
  function capture(admission){
    const {drive,oneDrive,organization}=connections();
    const scoped=organization.inOrganization();
    const transports=scoped?[organization]:[drive,oneDrive];
    const routes=transports.flatMap(provider=>{
      const route=provider.authority();
      if(!route)return [];
      if(route.provider==='organization-drive'){
        if(!admission||admission.destination!==route.destination)return [];
        return [Object.freeze({...route,profile:admission.identity})];
      }
      return [Object.freeze({...route})];
    });
    return {routes,onLocalOnly:scoped&&!routes.length?organization.pausedNotice():null};
  }
  /** @param {DeliveryAuthority[]} routes @param {DeliveryOwner} owner @param {string} at @param {string} outcome @param {unknown[]} events @param {() => unknown} inspection @param {OrganizationWork} organizationWork */
  function queue(routes,owner,at,outcome,events,inspection,organizationWork){
    let personal;
    return routes.map(route=>{
      if(route.provider==='organization-drive'){
        const {work,carton,reference}=organizationWork;
        const event={version:1,id:owner.revision,workflow:owner.workflow,runId:owner.runId,work,carton,reference,
          method:owner.workflow==='inventory'?(carton===null?'location':'carton'):null,previousRevision:null,
          profile:route.profile,at,outcome,scanCount:events.length};
        if(!validOrganizationEvent(event,route.profile?.fileId))throw Error('Invalid organization completion');
        return completionDelivery(route,owner,at,JSON.stringify(event));
      }
      const text=route.provider==='organization'?JSON.stringify({workflow:owner.workflow,at,outcome,scanCount:events.length}):
        (personal??=JSON.stringify(inspection()));
      return completionDelivery(route,owner,at,text);
    });
  }
  /** @param {boolean} enrolled @param {DeliveryAuthority[]} routes */
  function queued(enrolled,routes){
    if(!enrolled){localWarning(routes.some(route=>route.provider==='organization-drive'));return;}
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
    /** @param {OrganizationAdmission | undefined} admission @param {{root?: string}} reference */
    physicalCapture:(admission,reference)=>({routes:capture(admission).routes,reference:reference.root}),
    /** @param {DeliveryAuthority[]} routes */
    physicalQueued:routes=>queued(true,routes),
    personal:()=>!connections().organization.inOrganization(),
    cartons:{capture, queued,
    /** @param {DeliveryAuthority[]} routes @param {import('../platform/inspection-completion-record.js').InspectionScope} scope @param {import('../platform/inspection-completion-record.js').InspectionCompletion} record */
    prepare(routes,scope,record){
      if(!routes.length)return [];
      const owner={workspaceId:scope.workspaceId,workflow:scope.workflow,runId:scope.runId,revision:record.revision};
      return queue(routes,owner,record.completedAt,record.outcome,record.events,()=>cartonDriveLog(scope,record),{work:scope.groupId,carton:scope.box,reference:scope.referenceId});
    }},
    /** @param {ScanProjection} engine */
    returns:engine=>({capture,queued,
      /** @param {DeliveryAuthority[]} routes @param {ReturnConfirmation} record @param {unknown[]} events @param {string} reference */
      persist(routes,record,events,reference){
        const location=returnLocation(record);
        /** @type {DeliveryOwner} */
        const owner={workspaceId:location.workspaceId,workflow:'return',runId:location.runId,revision:crypto.randomUUID()};
        const entries=queue(routes,owner,record.at,record.outcome,events,()=>returnDriveLog(record,events,engine),{work:record.receipt,carton:null,reference});
        return store.saveReturn(location,record,entries);
      },
      /** @param {Pick<ReturnConfirmation, 'batch' | 'receipt'> & {signature: () => string}} record */
      recover:record=>store.recoverReturn(returnLocation(record),record.signature),
    }),
  };
}
