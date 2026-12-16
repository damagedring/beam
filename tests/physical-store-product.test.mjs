import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindPhysicalStoreProducts} from '../src/features/returns/physical-store-product.js';

test('store-scoped reference aliases neither replace the product master nor admit an ambiguous or conflicting scan',()=>{
 let active={fieldInspection:true,legacyReference:{rows:[{sku:'DM-044'}]},legacyCodes:[['00012345','DM-044']]};
 const lookup=bindPhysicalStoreProducts(()=>active);
 const catalog=sku=>({skuByBarcode:new Map([['00012345',[{sku,name:'Cry Later sample'}]]])});
 assert.equal(lookup('00012345',catalog('DM-044')).name,'Cry Later sample');
 assert.deepEqual(lookup('00012345',catalog('CL-A')),
  {packaging:false,sku:'',legacyConflict:true});
 assert.equal(catalog('CL-A').skuByBarcode.get('00012345')[0].sku,'CL-A');
 const ambiguous={skuByBarcode:new Map([['00012345',[{sku:'DM-044'},{sku:'CL-A'}]]])};
 assert.equal(lookup('00012345',ambiguous).legacyConflict,true);
 assert.equal(lookup('00012345',{}).sku,'DM-044');
 active={fieldInspection:true,legacyReference:{rows:[{sku:'DM-071'}]},legacyCodes:[]};
 assert.equal(lookup('00012345',{}).sku,'');
 active={};
 assert.equal(lookup('00012345',catalog('CL-A')).sku,'CL-A');
});
