// This projection intentionally excludes workbook rows, party names, addresses,
// lookup data and free-text notes. A Drive log is not a restore file.
export function inspectionDriveLog({workflow, order, carton=null, at, outcome, events}, code, quantity, inputUnit=()=> 'each'){
 return {format:'beam-inspection-log',version:1,workflow,order,carton,at,outcome,scans:events.map(event=>({
  code:code(event),quantity:quantity(event),at:new Date(event.at).toISOString(),unit:inputUnit(event),
  ...(Number.isSafeInteger(event.innerBox)&&event.innerBox>0?{innerBox:event.innerBox}:{}),
 }))};
}

export function returnDriveLog(record, events, {eventCode,units}){
 return inspectionDriveLog({workflow:'return',order:record.receipt,at:record.at,outcome:record.outcome,events},eventCode,units);
}

export function cartonDriveLog(scope, record){
 return inspectionDriveLog({workflow:scope.workflow,order:scope.groupId,carton:scope.box,at:record.completedAt,outcome:record.outcome,events:record.events},
  event=>event.value,event=>event.unit==='case'?event.caseUnitsOverride:1,event=>event.unit);
}
