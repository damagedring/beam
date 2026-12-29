// Read and project only one completed B2C Intake run. Flow ownership stays in
// intake-store. This reader has no persistence, cloud, and directory APIs.
export const maxPortableIntakeEvents=100_000;
const text=(value,max)=>typeof value==='string' && value.length<=max && value.isWellFormed();
const identifier=(value,max=200)=>text(value,max) && !!value.length;
const instant=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString()===value;
const count=value=>Number.isSafeInteger(value) && value>=1 && value<=maxPortableIntakeEvents;
const sameSelection=(expected,current)=>current?.runId===expected.runId &&
  current.revision===expected.revision && current.recorded===expected.recorded &&
  current.expected===expected.expected && current.at===expected.at && current.receipt===expected.receipt;
const shape=(value,fields)=>value && typeof value==='object' && Object.keys(value).sort().join(',')===fields;

export function intakePortableEvent(event) {
  return [event.id,event.sequence,event.code,event.at,event.timezone??null,event.input??null,event.inputSource??null];
}

export function intakePortableRecord(selected,productPlan,events,tallies) {
  return {
    workflow:'b2c-intake',workId:selected.runId,revisionId:selected.runId+':'+selected.revision,runId:selected.runId,
    receipt:selected.receipt,completedAt:selected.at,events,
    items:[...productPlan].map(([code,{sku,name,brand,expected}])=>[code,sku,name,brand,expected,tallies.get(code)||0]),
  };
}

export function validatePortableIntake(value) {
  if(!shape(value,'completedAt,events,items,receipt,revisionId,runId,workId,workflow')||value.workflow!=='b2c-intake'||
     !identifier(value.receipt)||!identifier(value.runId)||value.runId!==value.workId||!instant(value.completedAt)||
     !Array.isArray(value.events)||!count(value.events.length)||value.revisionId!==value.runId+':'+value.events.length||
     !Array.isArray(value.items)||!count(value.items.length))return false;
  const products=new Map();
  let total=0;
  for(const item of value.items){
    if(!Array.isArray(item)||item.length!==6)return false;
    const [code,sku,name,brand,expected,actual]=item;
    if(!identifier(code)||!text(sku,200)||!text(name,1000)||!text(brand,1000)||!count(expected)||
       expected!==actual||products.has(code))return false;
    total+=expected;
    products.set(code,{sku,remaining:actual});
  }
  if(total!==value.events.length)return false;
  for(let i=0;i<value.events.length;i++){
    const event=value.events[i];
    if(!Array.isArray(event)||event.length!==7)return false;
    const [id,sequence,code,at,zone,input,source]=event;
    const product=products.get(code);
    if(sequence!==i+1||id!==JSON.stringify([value.runId,sequence])||!product||product.remaining<1||
       !instant(at)||!(zone===null||identifier(zone,100))||!(source===null||source==='camera')||
       !(input===null||input===product.sku&&identifier(input)))return false;
    product.remaining--;
  }
  return value.events.at(-1)[3]===value.completedAt;
}

export async function readPortableIntake({readPage,readSelection,summary},{signal}={}) {
  signal?.throwIfAborted();
  // Do not page a known draft, unsupported run, or oversize record.
  if(!summary||summary.recorded!==summary.expected||!count(summary.recorded))return {status:'unsupported'};
  let before=null,selected=null,productPlan=null,nextSequence=summary.recorded;
  const events=[],tallies=new Map();
  do {
    const page=await readPage(before);
    signal?.throwIfAborted();
    if(page.issue)return {status:page.issue};
    if(!selected){
      selected=page.selected;
      if(!selected||!sameSelection(summary,selected))return {status:'changed'};
      if(page.plan?.status!=='ready')return {status:'missing-plan'};
      productPlan=page.plan.products;
    }else if(!sameSelection(selected,page.selected))return {status:'changed'};
    if(page.integrity!=='complete')return {status:page.integrity==='expired'?'expired':'missing-page'};
    for(const event of page.rows){
      if(event.sequence!==nextSequence--||event.runId!==selected.runId)return {status:'missing-page'};
      events.push(intakePortableEvent(event));
      tallies.set(event.code,(tallies.get(event.code)||0)+1);
    }
    if(page.next!==null && (page.next!==nextSequence+1 || page.next>=(before??selected.recorded+1)))return {status:'missing-page'};
    before=page.next;
  }while(before!==null);
  if(nextSequence!==0)return {status:'missing-page'};
  const record=intakePortableRecord(selected,productPlan,events.reverse(),tallies);
  const isCurrent=async()=>sameSelection(selected,await readSelection());
  const current=await isCurrent();
  signal?.throwIfAborted();
  if(!current)return {status:'changed'};
  if(!validatePortableIntake(record))return {status:'invalid'};
  return {status:'ready',record,isCurrent};
}
