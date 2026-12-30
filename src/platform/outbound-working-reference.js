// A selected-carton scanner baseline only, not the connected workbook or
// profile mappings. Keep the original/candidate row order and typed values.
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max=200)=>typeof value==='string'&&value.isWellFormed()&&value.length<=max;
const qty=value=>Number.isSafeInteger(value)&&value>0;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const fields=new Set(['group','box','external','store','country','sku','barcode','name','brand','qty','verification','caseInput','catalogPack','das']);
export function decodeOutboundWorkingRows(value,order=value?.[0]?.group,box=value?.[0]?.box){
 if(!text(order)||!order||!text(box)||!box||!Array.isArray(value)||!value.length||value.length>200000)return null;
 const rows=[],identities=new Set();let total=0,external;
 for(const row of value){
  if(!object(row)||Object.keys(row).some(key=>!fields.has(key))||row.group!==order||row.box!==box||!text(row.external)||
   !text(row.store,300)||!text(row.country,100)||!text(row.sku)||!text(row.barcode)||!(row.sku||row.barcode)||
   !text(row.name,1000)||!qty(row.qty)||(row.brand!=null&&!text(row.brand,1000))||
   (row.das!==undefined&&!text(row.das))||(row.catalogPack!==undefined&&!qty(row.catalogPack)))return null;
  if(external!==undefined&&external!==row.external)return null;external=row.external;
  const identity=JSON.stringify([row.sku,row.barcode]);if(identities.has(identity))return null;identities.add(identity);
  total+=row.qty;if(!Number.isSafeInteger(total))return null;
  let verification,caseInput;
  if(row.verification!==undefined){
   const plan=row.verification;
   if(!object(plan)||!['each','case'].includes(plan.unit)||Object.keys(plan).some(k=>!['unit','unitsPerCase','caseBarcode'].includes(k)))return null;
   if(plan.unit==='each'){if(plan.unitsPerCase!==undefined||plan.caseBarcode!==undefined)return null;verification={unit:'each'};}
   else{
    if(!qty(plan.unitsPerCase)||plan.caseBarcode!==undefined&&!text(plan.caseBarcode))return null;
    verification={unit:'case',unitsPerCase:plan.unitsPerCase,...(plan.caseBarcode===undefined?{}:{caseBarcode:plan.caseBarcode})};
   }
  }
  if(row.caseInput!==undefined){
   const input=row.caseInput;
   if(!object(input)||Object.keys(input).sort().join(',')!=='code,hint'||!text(input.code)||!input.code||input.hint!==null&&!qty(input.hint))return null;
   caseInput={code:input.code,hint:input.hint};
  }
  const {group,store,country,sku,barcode,name,brand,das,catalogPack}=row;
  rows.push({group,box:row.box,external:row.external,store,country,sku,barcode,name,...(brand===undefined?{}:{brand}),qty:row.qty,
   ...(verification?{verification}:{}),...(caseInput?{caseInput}:{}),...(catalogPack===undefined?{}:{catalogPack}),...(das===undefined?{}:{das})});
 }
 return rows;
}
export async function outboundWorkingReferenceDigest(rows){
 const canonical=decodeOutboundWorkingRows(rows);
 if(!canonical)return null;
 const bytes=new TextEncoder().encode(JSON.stringify(['beam-outbound-working-reference-v1',canonical]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export function decodeOutboundScopedReference(value,order,box){
 if(!object(value)||Object.keys(value).sort().join(',')!=='after,before,rows,version'||value.version!==1||
  !digest(value.before)||!digest(value.after)||value.before===value.after)return null;
 const rows=decodeOutboundWorkingRows(value.rows,order,box);
 return rows?{version:1,before:value.before,after:value.after,rows}:null;
}
export async function outboundScopedReferenceProof(value,originalRows){
 const parsed=decodeOutboundScopedReference(value,originalRows?.[0]?.group??value?.rows?.[0]?.group,originalRows?.[0]?.box??value?.rows?.[0]?.box);
 if(!parsed||await outboundWorkingReferenceDigest(parsed.rows)!==parsed.after)return false;
 if(originalRows===undefined)return true;
 const original=decodeOutboundWorkingRows(originalRows);
 return !!original&&original[0].external===parsed.rows[0].external&&await outboundWorkingReferenceDigest(original)===parsed.before;
}
export function outboundScopedActionMatches(actions,reference){
 const matches=actions.filter(action=>action.kind==='reclassify');
 return matches.length===1&&matches[0].reference?.before===reference.before&&matches[0].reference?.after===reference.after;
}
