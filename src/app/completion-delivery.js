// @ts-check
import { completionDelivery, createCompletionDeliveryStore } from '../platform/completion-deliveries.js';
import { defaultInspectionWorkspace } from '../platform/inspection-completion-record.js';
import { validOrganizationEvent } from '../platform/organization-history.js';
import { cartonDriveLog, returnDriveLog } from './drive-completion-log.js';
import { archiveProjectionEntry, cartonArchiveEntry, verifiedReturnReceipt } from './archive-delivery.js';

/** @typedef {import('../platform/completion-deliveries.js').DeliveryAuthority} DeliveryAuthority */
/** @typedef {import('../platform/completion-deliveries.js').DeliveryOwner} DeliveryOwner */
/** @typedef {import('../platform/completion-deliveries.js').ReturnConfirmation} ReturnConfirmation */
/** @typedef {import('../platform/completion-deliveries.js').OrganizationAdmission} OrganizationAdmission */
/** @typedef {{work:string, carton:string | null, reference:string, previousRevision?:string|null}} OrganizationWork */
/** @typedef {{authority(): DeliveryAuthority | null, flush(): void}} Transport */
/** @typedef {Transport & {inOrganization(): boolean, pausedNotice(): () => void, archivePausedNotice?(): (()=>void)|null, flushArchive?(route:DeliveryAuthority):void, archiveRoute?(workflow:string,profile:import('../platform/completion-deliveries.js').OrganizationProfileIdentity): DeliveryAuthority|null}} OrganizationTransport */
/** @typedef {{eventCode(event: unknown): string, units(event: unknown): number}} ScanProjection */
/** @param {{connections(): {drive: Transport, oneDrive: Transport, organization: OrganizationTransport}, localWarning(blocked: boolean): void}} options */
export function createCompletionDeliveryCoordinator({connections,localWarning}) {
  const store=createCompletionDeliveryStore();
  /** @param {OrganizationAdmission} [admission] @param {string} [workflow] */
  function capture(admission,workflow){
    const {drive,oneDrive,organization}=connections();
    const scoped=organization.inOrganization();
    const transports=scoped?[organization]:[drive,oneDrive];
    const routes=transports.flatMap(provider=>{
      const route=provider.authority();
      if(!route)return [];
      if(route.provider==='organization-drive'){
        if(!admission||admission.destination!==route.destination)return [];
        const summary=Object.freeze({...route,profile:admission.identity});
        const archive=workflow&&organization.archiveRoute?.(workflow,admission.identity);
        return archive?[summary,Object.freeze(archive)]:[summary];
      }
      return [Object.freeze({...route})];
    });
    const onLocalOnly=scoped&&!routes.length?organization.pausedNotice():
      scoped&&workflow&&!routes.some(route=>route.provider==='archive-inbox')?organization.archivePausedNotice?.():null;
    return {routes,onLocalOnly};
  }
  /** @param {DeliveryAuthority[]} routes @param {DeliveryOwner} owner @param {string} at @param {string} outcome @param {unknown[]} events @param {() => unknown} inspection @param {OrganizationWork} organizationWork */
  function queue(routes,owner,at,outcome,events,inspection,organizationWork){
    let personal;
    return routes.map(route=>{
      if(route.provider==='organization-drive'){
        const {work,carton,reference}=organizationWork;
        const event={version:1,id:owner.revision,workflow:owner.workflow,runId:owner.runId,work,carton,reference,
          method:owner.workflow==='inventory'?(carton===null?'location':'carton'):null,previousRevision:organizationWork.previousRevision??null,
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
    if(!enrolled){localWarning(routes.some(route=>route.provider==='organization-drive'||route.provider==='archive-inbox'));return;}
    const {drive,oneDrive,organization}=connections();
    const archived=routes.find(route=>route.provider==='archive-inbox');
    if(archived&&organization.inOrganization())organization.flushArchive?.(archived);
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
  /** @param {ScanProjection} engine */
  function returns(engine){
    /** @param {DeliveryAuthority[]} routes @param {ReturnConfirmation} record @param {unknown[]} events @param {string} reference @param {unknown} [archive] @param {string} [workspaceId] @param {string|null} [previousRevision] */
    function prepare(routes,record,events,reference,archive,workspaceId=defaultInspectionWorkspace,previousRevision=null){
      /** @type {DeliveryOwner} */
      const owner={workspaceId,workflow:'return',runId:record.batch,revision:crypto.randomUUID()};
      return routes.flatMap(route=>route.provider==='archive-inbox'?[archiveProjectionEntry(route,owner,record.at,archive)]:
        queue([route],owner,record.at,record.outcome,events,()=>returnDriveLog(record,events,engine),
          {work:record.receipt,carton:null,reference,previousRevision}));
    }
    return {capture,queued,prepare,verifiedReturnReceipt,
      /** @param {DeliveryAuthority[]} routes @param {ReturnConfirmation} record @param {unknown[]} events @param {string} reference @param {unknown} [archive] */
      persist(routes,record,events,reference,archive){
        return store.saveReturn(returnLocation(record),record,prepare(routes,record,events,reference,archive));
      },
      /** @param {Pick<ReturnConfirmation, 'batch' | 'receipt'> & {signature: () => string}} record */
      recover:record=>store.recoverReturn(returnLocation(record),record.signature),
    };
  }
  return {
    store,
    /** @param {OrganizationAdmission | undefined} admission @param {{root?: string}} reference */
    physicalCapture:(admission,reference)=>({routes:capture(admission,'blind-returns').routes,reference:reference.root}),
    prepareArchive:archiveProjectionEntry,
    /** @param {DeliveryAuthority[]} routes */
    physicalQueued:routes=>queued(true,routes),
    personal:()=>!connections().organization.inOrganization(),
    cartons:{capture, queued,
    /** @param {DeliveryAuthority[]} routes @param {import('../platform/inspection-completion-record.js').InspectionScope} scope @param {import('../platform/inspection-completion-record.js').InspectionCompletion} record @param {import('../platform/inspection-action-history.js').CapturedInspectionEvidence} [capture] */
    prepare(routes,scope,record,capture){
      if(!routes.length)return [];
      const owner={workspaceId:scope.workspaceId,workflow:scope.workflow,runId:scope.runId,revision:record.revision};
      return routes.flatMap(route=>route.provider==='archive-inbox'?[cartonArchiveEntry(route,scope,record,capture)]:
        queue([route],owner,record.completedAt,record.outcome,record.events,()=>cartonDriveLog(scope,record),{work:scope.groupId,carton:scope.box,reference:scope.referenceId}));
    }},
    returns,
  };
}
