import {physicalProduct} from './physical-count-model.js';

// The attached comparison can identify a code only inside its saved store.
// It never mutates the product master or resolves a conflict through precedence.
export function bindPhysicalStoreProducts(active){
 let owner,aliases;
 return (code,index,sku)=>{
  const product=physicalProduct(code,index,sku),record=active();
  if(sku||!record?.fieldInspection)return product;
  if(owner!==record.legacyReference){
   owner=record.legacyReference;
   aliases=new Map((owner?.rows??[]).map(row=>[row.sku,row.sku]));
   for(const [barcode,value] of record.legacyCodes??[])aliases.set(barcode,value);
  }
  const match=aliases?.get(code);
  if(!match)return product;
  const masterHit=[index.skuByBarcode,index.skuBySku,index.rawByBarcode,index.rawBySku].some(map=>map?.has(code));
  if(masterHit&&(product.packaging||product.sku!==match))return {packaging:false,sku:'',legacyConflict:true};
  return {...product,sku:match,...(code===match?{}:{barcode:code})};
 };
}
