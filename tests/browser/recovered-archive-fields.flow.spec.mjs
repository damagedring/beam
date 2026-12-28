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

test('all five frozen encrypted public fixtures authenticate before recovered field rendering',async({page,baseURL})=>{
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
