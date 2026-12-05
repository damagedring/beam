import assert from 'node:assert/strict';
import {test} from 'node:test';
import {getIndex} from '../src/domain/reconcile.js';
import {projectDraftCatalog} from '../src/features/returns/work-folder-scan-export.js';

test('draft catalog projection supports exact codes without rewriting prior decisions, items or quantities',()=>{
  const catalog=[
    {barcode:'0001',sku:'SKU-1'}, {barcode:'0001',sku:'SKU-1'},
    {barcode:'0002',sku:'SKU-2'}, {barcode:'0002',sku:'SKU-3'},
    {barcode:'SKU-4',sku:'SKU-5'}, {barcode:'0004',sku:'SKU-4'},
    {barcode:'0006',sku:''}, {barcode:'0006',sku:'SKU-6'},
  ];
  const records=[
    ['one','0001','BEFORE',2],['two','0002','STALE',3],['three','SKU-1','',4],
    ['four','SKU-4','',5],['five','0001','MANUAL',6],['six','0001','PHYSICAL',7],
    ['seven','NO-REF','ARCHIVED',8],['eight','0006','',9],
  ].map(([id,code,sku,qty])=>({id,code,sku,qty,barcode:'',...(id==='six'?{physicalGrade:{}}:{})}));
  const selection=Object.freeze({observations:Object.freeze(records.map(Object.freeze))});
  const decisions=new Map([['five',{sku:'MANUAL'}]]);
  const projected=projectDraftCatalog(selection,decisions,getIndex({sku:catalog}));
  assert.deepEqual(projected.observations.map(e=>[e.sku,e.barcode]),[
    ['SKU-1','0001'],['','0002'],['SKU-1','0001'],['','SKU-4'],['MANUAL',''],['PHYSICAL',''],['',''],['','0006'],
  ]);
  assert.deepEqual(projected.observations.map(e=>[e.id,e.qty]),records.map(e=>[e.id,e.qty]));
  assert.equal(selection.observations[0].sku,'BEFORE');
  assert.equal(projectDraftCatalog(selection,decisions,getIndex({})).observations[6].sku,'ARCHIVED');
});
