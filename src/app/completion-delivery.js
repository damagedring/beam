import { completionDelivery, createCompletionDeliveryStore } from '../platform/completion-deliveries.js';
import { defaultInspectionWorkspace } from '../platform/inspection-completion-record.js';
import { cartonDriveLog, returnDriveLog } from './drive-completion-log.js';

export function createCompletionDeliveryCoordinator({connections,localWarning}) {
  const store=createCompletionDeliveryStore();
  function capture(){
    const {drive,oneDrive,organization}=connections();
    const scoped=organization.inOrganization();
    const transports=scoped?[organization]:[drive,oneDrive];
    const routes=transports.map(provider=>provider.authority()).filter(Boolean).map(route=>Object.freeze({...route}));
    return {routes,onLocalOnly:scoped&&!routes.length?organization.pausedNotice():null};
  }
  function queue(routes,owner,at,outcome,events,inspection){
    let personal;
    return routes.map(route=>{
      const text=route.provider==='organization'?JSON.stringify({workflow:owner.workflow,at,outcome,scanCount:events.length}):
        (personal??=JSON.stringify(inspection()));
      return completionDelivery(route,owner,at,text);
    });
  }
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
  function returnLocation(completion){
    return {workspaceId:defaultInspectionWorkspace,runId:completion.batch,receipt:completion.receipt};
  }
  return {
    store,
    personal:()=>!connections().organization.inOrganization(),
    cartons:{capture, queued, prepare(routes,scope,record){
      if(!routes.length)return [];
      const owner={workspaceId:scope.workspaceId,workflow:scope.workflow,runId:scope.runId,revision:record.revision};
      return queue(routes,owner,record.completedAt,record.outcome,record.events,()=>cartonDriveLog(scope,record));
    }},
    returns:engine=>({capture,queued,
      persist(routes,record,events){
        const location=returnLocation(record);
        const owner={workspaceId:location.workspaceId,workflow:'return',runId:location.runId,revision:crypto.randomUUID()};
        const entries=queue(routes,owner,record.at,record.outcome,events,()=>returnDriveLog(record,events,engine));
        return store.saveReturn(location,record,entries);
      },
      recover:record=>store.recoverReturn(returnLocation(record),record.signature),
    }),
  };
}
