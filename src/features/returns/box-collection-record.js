const identifier=value=>typeof value==='string'&&value.trim()!==''&&value.length<=4096;
const quantity=value=>Number.isSafeInteger(value)&&value>=0;
const tuple=(value,length)=>Array.isArray(value)&&value.length===length;

export function validReturnBoxCollections(records,batch){
 if(records===undefined)return true;
 if(!Array.isArray(records)||!identifier(batch))return false;
 const keys=new Set();
 return records.every(record=>{
  if(!record||typeof record!=='object'||Array.isArray(record)||
   Object.keys(record).length!==6||record.batch!==batch||
   !identifier(record.receipt)||!identifier(record.product)||
   !quantity(record.expected)||!Array.isArray(record.events)||!record.events.length||
   !Array.isArray(record.plans)||!record.plans.length)return false;
  const key=JSON.stringify([record.receipt,record.product]);
  if(keys.has(key))return false;
  keys.add(key);
  const ids=new Set();
  if(!record.events.every(event=>{
   if(!tuple(event,2)||!identifier(event[0])||!quantity(event[1])||!event[1]||ids.has(event[0]))return false;
   ids.add(event[0]);return true;
  }))return false;
  const actual=record.events.reduce((total,event)=>total+event[1],0);
  return quantity(actual)&&actual>record.expected&&record.plans.every(plan=>tuple(plan,5)&&
   identifier(plan[0])&&plan[0]!==record.receipt&&identifier(plan[1])&&quantity(plan[2])&&quantity(plan[3])&&typeof plan[4]==='boolean');
 });
}
