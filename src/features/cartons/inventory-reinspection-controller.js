import { createCartonReinspectionDrafts } from '../../platform/carton-reinspection.js';
import { captureInventoryInspection, captureOutboundInspection } from '../../platform/inspection-history.js';

export function createInventoryReinspection({allowed,scopeEligible=()=>true,work,selection,matches,scope,record,confirm,warn,render,verify,readEffective,l,archiveRoute=()=>null,delivery,recoveryAuthority}){
 const storage=createCartonReinspectionDrafts({isLocal:allowed,recoveryAuthority});
 const edits=new Map();
 let timer=0,running=null,busy=false,resumeKey=null,resuming=null;
 const key=s=>JSON.stringify([s.mode,s.group?.id,s.box,scope(s)?.generation]);
 const edit=s=>edits.get(key(s));
 const active=()=>edit(selection());
 const explanatory=()=>l('재검수 중 · 기존 완료 기록은 유지돼요.','Reinspection in progress. The previous completion is preserved.');
 const changed=()=>l('재검수 기록이 다른 창에서 바뀌었어요. 이 탭의 스캔은 그대로예요.','Another tab changed the reinspection. Your scans are still in this tab.');
 const unsaved=()=>l('재검수를 저장하지 못했어요. 이 탭을 닫지 말고 다시 시도해 주세요.','Could not save reinspection. Keep this tab open and retry.');

 function activate(s,current,result){
  const capture=result.capture;
  const activated=s.mode==='outbound'?capture&&work.activateOutboundCorrection(s.group,s.box,{
   events:result.draft.events,actionCapture:{manifest:capture.evidence,tail:from=>capture.actions.slice(from)},
  }):work.activateInventoryCorrection(s.group,s.box,result.draft.events);
  if(!activated)return false;
  edits.set(key(s),{scope:current,draft:result.draft,originalCount:capture?.originalCount});
  warn(explanatory());return true;
 }

 async function refresh(){
  const s=selection(),selected=record(),current=scope(s);
  if(busy||edit(s)||!scopeEligible(s)||!selected||!current||!allowed())return;
  const token={};
  resuming=token;
  try{
   const result=await storage.resume(current,{predecessor:selected.revision});
   if(resuming!==token||busy||edit(s)||!allowed()||!matches(s)||record()?.revision!==selected.revision)return;
   if(s.recovery?.correctionRevision&&result.draft?.revision!==s.recovery.correctionRevision){warn(changed());return;}
   resumeKey=result.status==='resumed'?key(s):null;
   if(result.draft)activate(s,current,result);
   else if(!['missing-draft','denied'].includes(result.status))warn(changed());
   render();
  }catch{
   if(resuming===token&&matches(s))warn(unsaved());
  }
 }

 function control(){
  const s=selection(),state=active();
  if(!scopeEligible(s)||!allowed()||state||!record()?.archive||!scope(s)||!work.locked(s.mode,s.group,s.box))return null;
  return {label:resumeKey===key(s)?l('재검수 이어서','Resume reinspection'):l('재검수 시작','Start reinspection'),busy};
 }

 async function start(){
  if(!control()||busy)return false;
  const s=selection(),current=scope(s),source=record();
  busy=true;render();
  try{
   const before=await storage.read(current);
   if(!matches(s)||record()?.revision!==source.revision)return false;
   if(!['resumed','missing-draft'].includes(before.status)){warn(changed());return false;}
   let method='seed';
   if(before.status==='missing-draft'){
    const summary=[s.group.id,s.box].filter(Boolean).join(' · ');
    const answer=await confirm(l(summary+' 재검수를 시작할까요? 기존 완료 기록은 그대로 남아요.',
     'Start reinspection for '+summary+'? The previous completion stays in history.'),{
     accept:l('이전 스캔 이어서 수정','Edit previous scans'),
     ...(s.mode==='inventory'?{alternate:l('처음부터 다시 세기','Recount from zero')}:{}),
    });
    if(!answer||!matches(s)||record()?.revision!==source.revision)return false;
    if(answer==='alternate')method='recount';
   }
   const result=await storage.begin(current,{predecessor:source.revision,method});
   if(!matches(s)||!allowed())return false;
   if(!result.draft){warn(result.status==='missing-evidence'?l('이 완료 기록의 비교 기준을 확인할 수 없어요.','The saved comparison baseline could not be verified.'):changed());return false;}
   if(!activate(s,current,result)){warn(changed());return false;}
   return true;
  }catch{warn(unsaved());return false;}
  finally{busy=false;if(matches(s))render();}
 }

 function queue(s){
  const state=edit(s);
  if(!state)return false;
  state.events=work.completionSnapshot(s.mode,s.group,s.box);
  if(s.mode==='outbound'){
   const capture=work.outboundActionCapture(s.group,s.box);
   state.appended=capture?{evidence:{...capture.manifest,workId:state.draft.attempt},actions:capture.tail(state.originalCount)}:null;
  }
  if(!timer)timer=setTimeout(()=>void flush(),350);
  return true;
 }
 async function flush(){
  clearTimeout(timer);timer=0;
  if(running){await running;if(timer)return;return flush();}
  running=(async()=>{
   for(const state of edits.values()){
    const events=state.events;
    if(!events||state.conflict)continue;
    try{
     const result=await storage.save(state.scope,{attempt:state.draft.attempt,revision:state.draft.revision,events,appended:state.appended});
     if(result.status!=='saved'){state.conflict=true;if(active()===state)warn(changed());continue;}
     state.draft=result.draft;
     if(state.events===events)delete state.events;
    }catch{if(active()===state)warn(unsaved());}
   }
  })();
  try{await running;}finally{running=null;}
 }

 async function finish(s){
  const state=edit(s);
  if(!state||busy)return false;
  busy=true;render();
  try{
   await flush();
   if(state.events&&!state.conflict)await flush();
   if(state.events||state.conflict||!matches(s))return false;
   const rows=work.rows(s.mode,s.group,s.box);
   const route=archiveRoute();
   const result=await storage.publish(state.scope,{attempt:state.draft.attempt,revision:state.draft.revision,
    prepareDeliveries:route?(saved,capture)=>delivery.prepare([route],state.scope,saved,capture):undefined,
    build:()=>{
     const capture=s.mode==='outbound'?captureOutboundInspection:captureInventoryInspection;
     return {...capture({group:s.group,box:s.box,rows}),outcome:rows.some(row=>row.conflict||row.expected!==row.actual)?'difference':'matched'};
    }});
   if(result.status!=='published'){
    if(route&&result.status==='delivery-full')delivery.queued(false,[route]);
    else warn(result.status==='stale'?changed():unsaved());
    return false;
   }
   if(route)delivery.queued(true,[route]);
   edits.delete(key(s));
   work.finish(s.mode,s.group,s.box);
   if(matches(s))await verify(s);
   return true;
  }catch{if(matches(s))warn(unsaved());return false;}
  finally{busy=false;if(matches(s))render();}
 }

 async function printFresh(s,revision){
  if(!revision)return true;
  try{
   const current=scope(s);
   if(!current)return false;
   const result=await readEffective(current);
   return !result.issue&&result.record?.revision===revision;
  }catch{return false;}
 }
 return {refresh,control,start,queue,flush,finish,active,busy:()=>busy,hasEdits:mode=>[...edits.values()].some(state=>!mode||state.scope.workflow===mode),unsaved:()=>[...edits.values()].some(state=>state.events),printFresh,
  directory:storage.directory,read:storage.read,readLegacy:storage.readLegacy};
}
