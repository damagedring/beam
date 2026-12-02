// Optional status declared by the sending retailer, not a warehouse QC decision.
export function normalizeExpectedInventoryStatus(value){
 const code=String(value??'').trim().toUpperCase();
 return ({__proto__:null,SELLABLE:'SELLABLE','가용':'SELLABLE',NON_SELLABLE:'NON_SELLABLE','NON-SELLABLE':'NON_SELLABLE','불용':'NON_SELLABLE',UNREPORTED:'UNREPORTED','미기재':'UNREPORTED'})[code]||'';
}

export function summarizeExpectedInventoryStatus(rows,{separateBlank=false}={}){
 let sellable=0,nonSellable=0,unreported=0,blank=0,declared=false;
 for(const row of rows){
  const status=normalizeExpectedInventoryStatus(row.expectedInventoryStatus);
  declared ||= Boolean(status);
  switch(status){
   case 'SELLABLE':sellable+=row.qty;break;
   case 'NON_SELLABLE':nonSellable+=row.qty;break;
   case 'UNREPORTED':unreported+=row.qty;break;
   default:blank+=row.qty;
  }
 }
 return declared?{sellable,nonSellable,unreported:unreported+(separateBlank?0:blank),...(separateBlank?{blank}:{})}:null;
}
