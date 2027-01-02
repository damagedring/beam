import {protectedArchives} from '../../src/inspection-archive/frame.js';
import { expect,test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { identityToRecipient } from 'age-encryption';
import { bech32 } from '@scure/base';
const plain=JSON.parse(await readFile(new URL('../fixtures/inspection-archive-plain-reference.v1.json',import.meta.url),'utf8'));
const encrypted=JSON.parse(await readFile(new URL('../fixtures/inspection-archive-reference.v1.json',import.meta.url),'utf8'));

for(const [index,item] of plain.examples.entries())test('frozen legacy plain '+item.workflow+' opens UI and exposes normalized evidence without RAW',async({browser,baseURL})=>{
 const context=await browser.newContext({locale:'ko-KR'});try{
  const page=await context.newPage(),launch=new URL(baseURL);launch.hostname='localhost';
  await page.goto(new URL('archive-reader/',launch).href);await page.locator('#portableReaderOpen').click();
  const dialog=page.locator('.beam-portable-dialog');await page.waitForLoadState('networkidle');await context.setOffline(true);
  await dialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles({name:'public-example.beam',mimeType:'application/octet-stream',buffer:Buffer.from(item.wireBase64,'base64')});
  await dialog.getByRole('button',{name:'검증하고 보기'}).click();await expect(dialog.getByRole('heading',{name:'완료 당시 검수 기록'})).toBeVisible();
  await dialog.getByRole('button',{name:'보존된 필드',exact:true}).click();const grid=dialog.locator('.beam-portable-field-grid');
  const record=encrypted.examples[index].expected;await expect(grid.locator('thead')).toContainText('상품 코드');await expect(grid.locator('thead')).toContainText('기록 수량');
  await expect(grid.locator('tbody tr')).toHaveCount(Math.min(50,(record.actions??record.events).length));
  await expect(dialog.getByText(/원본 RAW 없음/)).toBeVisible();
  await expect(grid).not.toContainText(/undefined|\[object Object\]/);
  await dialog.getByRole('button',{name:'스캔 기록',exact:true}).click();await expect(dialog.locator('.beam-portable-field-grid')).toHaveCount(0);
 }finally{await context.close();}
});

if(protectedArchives)test('all five frozen encrypted public fixtures authenticate before recovered field rendering',async({page,baseURL})=>{
 const launch=new URL(baseURL);launch.hostname='localhost';await page.goto(launch.href);
 // Public protocol example identity, used only by this isolated synthetic test.
 const identity=bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',createHash('sha256').update('Beam public wire conformance v1 / reader').digest()).toUpperCase();
 const recipient=await identityToRecipient(identity);
 const result=await page.evaluate(async({examples,scope,identity,recipient})=>{
  const load=path=>import(new URL(path,document.baseURI));
  const {createInspectionFileCodec}=await load('inspection-archive/protected-file.js');
  const {createHybridAgeSuite}=await load('inspection-archive/age-suite.js');
  const {drawPortableInspection}=await load('components/inspection-console/portable-view.js');
  const validators={outbound:(await load('inspection-archive/outbound.js')).validatePortableOutbound,inventory:(await load('inspection-archive/inventory.js')).validatePortableInventory,returns:(await load('inspection-archive/returns.js')).validatePortableReturns,'blind-returns':(await load('inspection-archive/blind-returns.js')).validatePortableBlind,'b2c-intake':(await load('features/returns/intake-portable.js')).validatePortableIntake};
  const observed=[];
  for(const item of examples){const bytes=Uint8Array.from(atob(item.wireBase64),x=>x.charCodeAt(0));const codec=createInspectionFileCodec({suite:createHybridAgeSuite({recipient,withIdentity:use=>use(identity)}),validateProjection:validators[item.expected.workflow]});
   const opened=await codec.open(new Blob([bytes]),{scope,generation:1,authorize:()=>true});
   const root=document.createElement('div');drawPortableInspection({root,record:opened.record,l:(ko,en)=>en});root.querySelectorAll('button')[2].click();
   observed.push({workflow:opened.record.workflow,rows:root.querySelectorAll('.beam-portable-field-grid tbody tr').length,headers:[...root.querySelectorAll('.beam-portable-field-grid th')].map(x=>x.textContent),record:opened.record});
  }
  return observed;
 },{examples:encrypted.examples,scope:encrypted.scope,identity,recipient});
 expect(result.map(row=>row.workflow)).toEqual(encrypted.examples.map(item=>item.expected.workflow));
 for(const [index,row]of result.entries()){expect(row.rows).toBe(Math.min(50,(encrypted.examples[index].expected.actions??encrypted.examples[index].expected.events).length));expect(row.headers).toContain('SKU');expect(row.headers).toContain('Recorded quantity');expect(row.record).toEqual(encrypted.examples[index].expected);}
});

test('managed Inventory portable reader shows original FULL quantities and separated group evidence',async({browser,baseURL})=>{
 const {loadPortableInventory,validatePortableInventory}=await import('../../src/inspection-archive/inventory.js');
 const {createInspectionFileCodec}=await import('../../src/inspection-archive/protected-file.js');
 const {captureInventoryObservation}=await import('../../src/platform/inventory-observation.js');
 const at=Date.parse('2026-12-13T16:00:01.023Z'),completedAt='2026-12-13T16:01:00.000Z';
 const product={sku:'SKU-1',barcode:'00012345',name:'Synthetic shirt',key:'known',result:'accepted',at};
 const full={id:'full',value:product.barcode,at,unit:'case',caseUnitsOverride:4,observation:captureInventoryObservation(product)};
 const piece={id:'piece',value:product.barcode,at,unit:'each',innerBox:1,observation:captureInventoryObservation(product)};
 const unknown={id:'unknown',value:'PRIVATE_SYNTHETIC_UNKNOWN',at,unit:'each',innerBox:1,
  observation:captureInventoryObservation({key:null,result:'unexpected',at})};
 const audit=[{kind:'scan',event:full},{kind:'box-open',innerBox:1,at},{kind:'scan',event:piece},
  {kind:'scan',event:unknown},{kind:'reconcile',innerBox:1,kept:['piece'],separated:['unknown'],at},{kind:'box-close',innerBox:1,at}];
 const source={events:[full,piece],revision:'revision',outcome:'matched',completedAt,
  snapshot:{version:4,external:'',items:[[product.sku,product.barcode,product.name,5,5,'']]},
  managedInventory:{version:1,workId:'local',settings:{capacity:20,command:'NEXT BOX'},innerOpen:0,innerNext:2,audit},
  lineage:{root:['workspace','inventory','reference','run','LOCATION-A',null],parent:null,originalCompletedAt:completedAt}};
 const prepared=await loadPortableInventory({source,isCurrent:async()=>true});
 expect(prepared.status).toBe('ready');
 const codec=createInspectionFileCodec({validateProjection:validatePortableInventory});
 const packed=await codec.seal(prepared.record,{mode:'plain',authorize:()=>true});
 const context=await browser.newContext({locale:'ko-KR'});
 try{
  const page=await context.newPage(),launch=new URL(baseURL);launch.hostname='localhost';
  await page.goto(new URL('archive-reader/',launch).href);await page.locator('#portableReaderOpen').click();
  const dialog=page.locator('.beam-portable-dialog');await page.waitForLoadState('networkidle');await context.setOffline(true);
  await dialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles({name:'synthetic-managed.beam',mimeType:'application/octet-stream',buffer:Buffer.from(packed.file)});
  await dialog.getByRole('button',{name:'검증하고 보기'}).click();
  await expect(dialog.getByRole('heading',{name:'완료 당시 검수 기록'})).toBeVisible();
  await dialog.getByRole('button',{name:'스캔 기록',exact:true}).click();
  await expect(dialog.getByText(/FULL · 4 EA/)).toBeVisible();
  await expect(dialog.getByText(/재검수 · 작은 박스 1 · 유지 1 · 분리 1/)).toBeVisible();
  await expect(dialog.getByText(/미확인 상품/)).toBeVisible();
  await dialog.getByRole('button',{name:'보존된 필드',exact:true}).click();
  const grid=dialog.locator('.beam-portable-field-grid');
  await expect(grid.locator('thead')).toContainText('단위');
  await expect(grid.locator('thead')).toContainText('작은 박스');
  await expect(grid.locator('tbody tr')).toHaveCount(audit.length);
  await expect(grid).not.toContainText('PRIVATE_SYNTHETIC_UNKNOWN');
  await expect(grid).not.toContainText(/undefined|\[object Object\]/);
 }finally{await context.close();}
});

if(!protectedArchives)test('offline release locks every prior encrypted example and never asks for a credential',async({page,baseURL})=>{
 const url=new URL('archive-reader/?encryption=on',baseURL);
 await page.emulateMedia({colorScheme:'dark'});
 await page.goto(url.href);
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await expect(page.locator('#portableReaderSettings')).toHaveCount(0);
 await page.locator('#portableReaderOpen').click();
 const dialog=page.locator('.beam-portable-dialog');
 for(const item of encrypted.examples){
  await dialog.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles({
   name:item.workflow+'.beam',mimeType:'application/octet-stream',buffer:Buffer.from(item.wireBase64,'base64')});
  await expect(dialog.getByRole('status')).toContainText('잠긴 파일');
  await expect(dialog.getByRole('button',{name:'검증하고 보기'})).toBeDisabled();
  await expect(dialog.locator('[accept=".beam-key"],table')).toHaveCount(0);
 }
 const result=await page.evaluate(async()=>{
  const {createLocalArchiveExchange}=await import(new URL('../inspection-archive/local-exchange.js',document.baseURI));
  const {createArchivePasskeyVault}=await import(new URL('../inspection-archive/passkey-vault.js',document.baseURI));
  const {Encrypter}=await import(new URL('../inspection-archive/age-library.js',document.baseURI));
  const service=createLocalArchiveExchange({origin:location.origin,canUse:()=>true});
  return Promise.all([()=>service.enroll({}),()=>service.provision({}),()=>service.convert({mode:'plain'}),
    ()=>service.save({mode:'encrypted'}),()=>createArchivePasskeyVault({origin:location.origin}),()=>new Encrypter()]
   .map(async run=>{try{await run();return 'unexpected';}catch(error){return error.code;}}));
 });
 expect(result).toEqual(Array(6).fill('locked'));
});
