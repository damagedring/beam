import {physicalProduct} from './physical-count-model.js';

// The attached comparison can identify a code only inside its saved store.
// It never mutates the product master or resolves a conflict through precedence.
export function bindPhysicalStoreProducts(active){
 let owner,aliases,names;
 return (code,index,sku)=>{
  const product=physicalProduct(code,index,sku),record=active();
  if(!record?.fieldInspection)return product;
  if(owner!==record.legacyReference){
   owner=record.legacyReference;
   aliases=new Map((owner?.rows??[]).map(row=>[row.sku,row.sku]));
   names=new Map((owner?.rows??[]).filter(row=>row.name).map(row=>[row.sku,row.name]));
   for(const [barcode,value] of record.legacyCodes??[])aliases.set(barcode,value);
  }
  if(sku){
   const name=product.name||names.get(sku);
   return name?{...product,name}:product;
  }
  const match=aliases?.get(code);
  if(!match)return product;
  const masterHit=[index.skuByBarcode,index.skuBySku,index.rawByBarcode,index.rawBySku].some(map=>map?.has(code));
  if(masterHit&&(product.packaging||product.sku!==match))return {packaging:false,sku:'',legacyConflict:true};
  const name=product.name||names.get(match);
  return {...product,sku:match,...(name?{name}:{}),...(code===match?{}:{barcode:code})};
 };
}
