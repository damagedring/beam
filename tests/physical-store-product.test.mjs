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

test('store-scoped legacy product name is only a fallback for a consistent identity',()=>{
 const active={fieldInspection:true,legacyReference:{rows:[{sku:'A-001',name:'Workbook product'}]},legacyCodes:[['000381','A-001']]};
 const lookup=bindPhysicalStoreProducts(()=>active);
 assert.equal(lookup('000381',{}).name,'Workbook product');
 assert.equal(lookup('A-001',{}).name,'Workbook product');
 assert.equal(lookup('arbitrary scan',{},'A-001').name,'Workbook product');
 const master={skuByBarcode:new Map([['000381',[{sku:'A-001',name:'Master product'}]]])};
 assert.equal(lookup('000381',master).name,'Master product');
 assert.equal(lookup('000381',{skuByBarcode:new Map([['000381',[{sku:'OTHER',name:'Other'}]]])}).legacyConflict,true);
});
