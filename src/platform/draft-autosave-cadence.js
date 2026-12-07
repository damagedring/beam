// The schedule controls draft sends only. Finalization uses the existing
// immutable completion queue and never waits for a draft timer.
export const draftIdleMs=5000;
export const draftIntervalMs=30000;
const firstRetryMs=5000, lastRetryMs=60000;

export function createDraftAutosaveCadence({
 send, active=()=>false, now=Date.now, later=setTimeout, cancel=clearTimeout, confirmed=()=>{},
}){
 let context=null, generation=0, pending=null, inFlight=null, timer=null, acknowledged=null;
 let since=0, lastEdit=0, retryAt=0, failures=0;
 function disarm(){if(timer!==null){cancel(timer);timer=null;}}
 function permitted(){return !!context&&active(context);}
 function arm(){
  disarm();
  if(!pending||inFlight||!permitted())return;
  const deadline=Math.max(retryAt,Math.min(lastEdit+draftIdleMs,since+draftIntervalMs));
  timer=later(()=>{timer=null;void flush();},Math.max(0,deadline-now()));
 }
 async function flush(){
  if(!pending||inFlight||!permitted())return;
  if(retryAt>now()){arm();return;}
  const slot={context,generation,revision:pending,controller:new AbortController(),since,lastEdit};
  inFlight=slot;pending=null;
  try{
   // Resolve only after the host has read back the matching revision.
   const ack=await send(slot.context,slot.revision,slot.controller.signal);
   if(slot.generation!==generation)return;
   if(!permitted())throw Error('Draft authority no longer active');
   if(!ack||ack.revision!==slot.revision||!Number.isFinite(ack.savedAt))throw Error('Unverified draft revision');
   failures=0;retryAt=0;acknowledged=slot.revision;
   confirmed(ack.savedAt,slot.context);
  }catch{
   if(slot.generation!==generation||acknowledged===slot.revision)return;
   if(!pending){pending=slot.revision;since=slot.since;lastEdit=slot.lastEdit;}
   const delay=Math.min(lastRetryMs,firstRetryMs*2**Math.min(failures++,4));
   retryAt=now()+delay;
  }finally{
   if(inFlight===slot)inFlight=null;
   arm();
  }
 }
 function setContext(next){
  if(context===next)return;
  generation++;disarm();inFlight?.controller.abort();
  context=next;pending=null;retryAt=0;failures=0;acknowledged=null;
 }
 function changed(revision){
  if(!context||typeof revision!=='string'||!revision||
    revision===pending||revision===acknowledged||(inFlight?.generation===generation&&revision===inFlight.revision))return;
  const time=now();
  if(!pending)since=time;
  pending=revision;lastEdit=time;arm();
 }
 function reconnect(){
  if(!permitted())return;
  retryAt=0;failures=0;
  if(pending&&!inFlight){disarm();void flush();}
 }
 function beforeCompletion(){
  // The server must also fence an already accepted draft write. Aborting
  // here only prevents further sends and stale UI acknowledgement locally.
  setContext(null);
 }
 return {setContext,changed,reconnect,beforeCompletion,dispose:()=>setContext(null)};
}
