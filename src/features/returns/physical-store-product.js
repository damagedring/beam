import {physicalProduct} from './physical-count-model.js';

// The attached comparison can identify a code only inside its saved store.
// It never mutates the product master or resolves a conflict through precedence.
export function bindPhysicalStoreProducts(active){
 let owner,codeOwner,aliases,names,bySku;
 return (code,index,sku)=>{
  const product=physicalProduct(code,index,sku),record=active();
  if(!record?.fieldInspection)return product;
  if(!aliases||owner!==record.legacyReference||codeOwner!==record.legacyCodes){
   owner=record.legacyReference;codeOwner=record.legacyCodes;
   aliases=new Map((owner?.rows??[]).map(row=>[row.sku,row.sku]));
   names=new Map((owner?.rows??[]).filter(row=>row.name).map(row=>[row.sku,row.name]));
   bySku=new Map();
   for(const [barcode,value] of codeOwner??[]){
    aliases.set(barcode,value);
    if(!bySku.has(value))bySku.set(value,barcode);
    else if(bySku.get(value)!==barcode)bySku.set(value,'');
   }
  }
  if(sku){
   const name=product.name||names.get(sku);
   const match=bySku.get(sku);
   const known=[index.skuByBarcode,index.skuBySku,index.rawByBarcode,index.rawBySku].some(map=>map?.has(match));
   const mapped=known?physicalProduct(match,index):null;
   const barcode=product.barcode||(!known||(!mapped.packaging&&mapped.sku===sku)?match:'');
   return {...product,...(name?{name}:{}),...(barcode?{barcode}:{})};
  }
  const match=aliases?.get(code);
  if(!match)return product;
  const masterHit=[index.skuByBarcode,index.skuBySku,index.rawByBarcode,index.rawBySku].some(map=>map?.has(code));
  if(masterHit&&(product.packaging||product.sku!==match))return {packaging:false,sku:'',legacyConflict:true};
  const name=product.name||names.get(match);
  return {...product,sku:match,...(name?{name}:{}),...(code===match?{}:{barcode:code})};
 };
}
