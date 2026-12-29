// The lock is a projection of retained accepted scans and the selected scope.
// It never changes scan history, recovery, completion or reference quantities.
export const sameInventoryPackProduct=(a,b)=>Boolean(a&&b&&(
 a.sku&&b.sku?a.sku===b.sku:a.key!=null&&a.key===b.key
));

export function inventoryPackLock(events,rows,packFor){
 let last;
 for(let i=events.length-1;i>=0;i--){
  const event=events[i];
  if(event.coverageEligible&&event.covered>0&&event.result==='accepted'){last=event;break;}
 }
 if(!last)return null;
 const size=packFor(last);
 if(!Number.isSafeInteger(size)||size<=1)return null;
 let expected=0,count=0;
 for(const row of (typeof rows==='function'?rows():rows)){
  if(row.conflict||row.unregistered||row.unresolved||!sameInventoryPackProduct(last,row))continue;
  expected+=row.expected;count+=Math.min(row.expected,row.actual);
 }
 if(!Number.isSafeInteger(expected)||!Number.isSafeInteger(count)||count<=0||count>=expected||count%size===0)return null;
 return {product:last,remaining:Math.min(size-count%size,expected-count)};
}
