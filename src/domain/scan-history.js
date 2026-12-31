import {validEntryValues} from './legacy-return-limits.js';
// Preserve the two existing orders: undo by sequence then time, history by time
// then original position. Valid session timestamps avoid the compatibility fallback.
const legacyLatest=events=>events.slice().sort((a,b)=>(a.sequence||0)-(b.sequence||0)||Date.parse(a.at)-Date.parse(b.at)).at(-1);

export function latestScanEvent(events){
 let last,lastSequence=0,lastTime=NaN;
 for(const event of events){
  const sequence=event.sequence||0;
  // Some older work files omitted a numeric type check. Keep their coercion.
  if(!Number.isFinite(sequence))return legacyLatest(events);
  if(!last||sequence>lastSequence){
   last=event;lastSequence=sequence;lastTime=Date.parse(event.at);
  }else if(sequence===lastSequence){
   const time=Date.parse(event.at);
   if(!Number.isFinite(time)||!Number.isFinite(lastTime)){
    return legacyLatest(events);
   }
   if(time>=lastTime){last=event;lastTime=time;}
  }
 }
 return last;
}

const cmp=(a,b)=>a.time-b.time||a.index-b.index;
const decorate=(event,index)=>({event,index,time:Date.parse(event.at)});

export function scanHistoryPage(events,start,end){
 return events.map(decorate).sort(cmp).slice(start,end).map(x=>x.event);
}

export function recentScanEvents(events,limit=5){
 const top=[];
 for(let index=0;index<events.length;index++){
  const item=decorate(events[index],index);
  if(!Number.isFinite(item.time))return scanHistoryPage(events,-limit);
  if(top.length===limit){
   if(cmp(item,top[0])<=0)continue;
   top.shift();
  }
  let i=top.length;
  while(i>0&&cmp(item,top[i-1])<0)i--;
  top.splice(i,0,item);
 }
 return top.map(x=>x.event);
}

// The caller supplies the append-only receipt/batch bucket. Edits replace the
// source scan array through its existing mutation owner; no event clone needed.
export function createAppendOnlyRecent(limit) {
 const cache=new WeakMap();
 function get(events) {
  let state=cache.get(events);
  if(!state||state.count>events.length){state={count:0,top:[],latest:undefined,lastSequence:0,lastTime:NaN,legacy:false};cache.set(events,state);}
  for(;state.count<events.length&&!state.legacy;state.count++){
   const event=events[state.count], item=decorate(event,state.count), sequence=event.sequence||0;
   if(!Number.isFinite(item.time)||!Number.isFinite(sequence)){state.legacy=true;break;}
   if(!state.latest||sequence>state.lastSequence||sequence===state.lastSequence&&item.time>=state.lastTime){
    state.latest=event;state.lastSequence=sequence;state.lastTime=item.time;
   }
   if(state.top.length===limit){
    if(cmp(item,state.top[0])<=0)continue;
    state.top.shift();
   }
   let i=state.top.length;
   while(i>0&&cmp(item,state.top[i-1])<0)i--;
   state.top.splice(i,0,item);
  }
  return state.legacy?{latest:latestScanEvent(events),recent:recentScanEvents(events,limit)}:
   {latest:state.latest,recent:state.top.map(item=>item.event)};
 }
 return {get};
}

export function validEntryValue(field,value){
 if(typeof value!=='string'||value.length>2048||!value.isWellFormed()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value))return false;
 if(!value.trim())return !field.required;
 switch(field.type){
  case 'enum':return field.options.includes(value);
  case 'number':return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)&&Number.isFinite(Number(value));
  case 'date':return /^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  case 'code':return !/[\r\n\t]/.test(value);
  default:return field.type==='text';
 }
}
export function unitEditable(event){
 return !!event?.id&&typeof event.id==='string'&&!event.id.startsWith('legacy:')&&event.qty===1&&event.unit!=='case'&&!event.source;
}
export function entryChanges(events,fields,patches){
 const byId=new Map(),updates=new Map();
 for(const event of events)byId.set(event.id,byId.has(event.id)?null:event);
 for(const {id,values} of patches){
  const event=byId.get(id);
  if(!unitEditable(event)||updates.has(id)||!values.length)return null;
  const next={...event},entries={...event.entries};
  for(const [key,value] of values){
   const field=fields.find(f=>f.id===key);
   if(!field||!validEntryValue(field,value))return null;
   if(key==='grade')next.grade=value;
   else entries[key]={name:field.name,value};
  }
  if(!validEntryValues(entries))return null;
  if(Object.keys(entries).length)next.entries=entries;
  updates.set(id,next);
 }
 return updates;
}
