import assert from 'node:assert/strict';
import test from 'node:test';
import {readLegacyReturnProfile,writeLegacyReturnProfile} from '../src/import/legacy-return-profile.js';

const columns={seller:'목적지',sku:'상품 ID',qty:'예정 수량',name:'제품 표기',barcode:''};
test('one-off profile is versioned and serializes column titles only',()=>{
 const text=writeLegacyReturnProfile(columns);
 assert.deepEqual(JSON.parse(text),{kind:'beam-blind-return-columns',version:1,
  headers:{seller:'목적지',sku:'상품 ID',qty:'예정 수량',name:'제품 표기'}});
 assert.deepEqual(readLegacyReturnProfile(text),JSON.parse(text).headers);
});
test('the optional reference grade shares only its header',()=>{
 const withGrade={...columns,grade:'현장 참고 등급'};
 const text=writeLegacyReturnProfile(withGrade);
 assert.equal(readLegacyReturnProfile(text).grade,'현장 참고 등급');
 assert.equal(writeLegacyReturnProfile({...columns,grade:columns.qty}),null);
 assert.equal(readLegacyReturnProfile(writeLegacyReturnProfile(columns)).grade,undefined);
});
test('one-off profile refuses foreign payloads, repeated roles and invalid labels',()=>{
 const valid=JSON.parse(writeLegacyReturnProfile(columns));
 for(const payload of [{...valid,version:2},{...valid,rows:[]},{...valid,headers:{...valid.headers,rows:[]}},
 { ...valid, headers:{...valid.headers,name:'상품  ID'}}, {...valid,headers:{...valid.headers,seller:'\u0000'}}]){
  assert.equal(readLegacyReturnProfile(JSON.stringify(payload)),null);
 }
 assert.equal(readLegacyReturnProfile(JSON.stringify(valid)+' '.repeat(18000)),null);
 assert.equal(writeLegacyReturnProfile({...columns,sku:''}),null);
});

test('a one-off profile carries the order and grade column names, never their row values',()=>{
 const withOrder={...columns,order:'재등록 번호',grade:'원래 등급'};
 const text=writeLegacyReturnProfile(withOrder);
 assert.deepEqual(readLegacyReturnProfile(text),{seller:columns.seller,sku:columns.sku,qty:columns.qty,name:columns.name,grade:withOrder.grade,order:withOrder.order});
 assert.equal(writeLegacyReturnProfile({...withOrder,order:columns.qty}),null);
});
