import {test,expect} from '@playwright/test';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const folder = new URL('../fixtures/',import.meta.url);
let body;
test.beforeAll(async()=>{
 const compiled=await build({stdin:{contents:"export {readLegacyReturnStores} from './src/import/legacy-return-stores.js';",resolveDir:process.cwd()},format:'iife',globalName:'legacyRead',bundle:true,write:false,platform:'browser'});
 body=compiled.outputFiles[0].text;
});
async function importFixture(page,name){
 const bytes=[...await readFile(new URL('legacy-return-stores-'+name+'.xlsx',folder))];
 await page.addScriptTag({content:body});
 return page.evaluate(async values=>{
  const file=new File([new Uint8Array(values)],'반품.xlsx');
  try{return {stores:await window.legacyRead.readLegacyReturnStores(file)};}
  catch(error){return {message:error.message};}
 },bytes);
}

test('legacy Returns discovers stores across two month sheets with merged headers and store cells',async({page})=>{
 const {stores}=await importFixture(page,'valid');
 expect(stores).toEqual([
  {store:'한남',reference:{file:'반품.xlsx',rows:[{sku:'DM-044',checked:3,source:'11월 반품!D3 · 12월 반품!D3'},{sku:'0008',checked:1,source:'11월 반품!D4'}]}},
  {store:'성수',reference:{file:'반품.xlsx',rows:[{sku:'DM-044',checked:5,source:'12월 반품!D4'}]}},
 ]);
});

test('legacy Returns rejects a duplicate month and keeps a partly missing quantity unknown',async({page})=>{
 expect((await importFixture(page,'duplicate')).message).toContain('합산할 시기');
 const {stores}=await importFixture(page,'missing');
 expect(stores[0].reference.rows[0].checked).toBeNull();
});

test('legacy Returns preserves the explicit barcode mask and rejects conflicting aliases',async({page})=>{
 const {stores}=await importFixture(page,'barcode');
 expect(stores[0].codes).toEqual([['00012345','DM-044']]);
 expect(stores[1].codes).toBeUndefined();
 expect((await importFixture(page,'barcode-conflict')).message).toContain('여러 SKU');
});
