import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('Returns localizes entire barcode and discrepancy labels in both layouts',async({beam:page})=>{
 await returnsInspection(page);
 await enterScan(page.locator('#barcode'),'UNVERIFIED-01234');
 async function toggleLanguage(){
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  if(await page.locator('#fileMenuPanel').isVisible())await page.locator('#fileMenuButton').click();
 }
 await toggleLanguage();
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 const exceptions=page.locator('#returnExceptionStack');
 const outside=exceptions.locator('#outsideDetails');
 await expect(outside.locator('.exception-label')).toHaveText('Unverified barcode');
 await expect(outside).toHaveAccessibleName(/Unverified barcode/);
 await expect(exceptions.locator('.exception-label')).toHaveText(['Shortage','Excess','Unverified barcode']);
 await expect(exceptions.locator('.exception-label').last()).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(exceptions.locator('.exception-short').last()).toBeHidden();
 const symbols=exceptions.locator('button .inspection-signal-icon');
 await expect(symbols).toHaveCount(3);
 for (const symbol of await symbols.all()) await expect(symbol).toBeVisible();
 for (const name of [/Shortage/,/Excess/,/Unverified barcode/]) await expect(exceptions.getByRole('button',{name})).toBeVisible();
 await expect(exceptions.locator('.exception-short')).toHaveText(['Short','Over','Unverified']);
 await expect(outside).toHaveAccessibleName(/Unverified barcode/);
 await expect(exceptions).not.toContainText(/[가-힣]/);
 await toggleLanguage();
 await expect(page.locator('html')).toHaveAttribute('lang','ko');
 await expect(outside.locator('.exception-label')).toHaveText('미확인 바코드');
 await expect(outside.locator('.exception-short')).toHaveText('미확인');
});

import {goBeamHome,loadCartons,chooseOutboundCarton,chooseInventoryScope,loadReturnsFixture,openWorkFolderManager} from './beam-fixture.mjs';
import {workbook,attachReference,openIntake} from './intake-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

async function setLocale(page,locale){
 if(await page.locator('html').getAttribute('lang')===locale)return;
 await page.locator('#fileMenuButton').click();await page.locator('#language').click();
 if(await page.locator('#fileMenuPanel').isVisible())await page.locator('#fileMenuButton').click();
 await expect(page.locator('html')).toHaveAttribute('lang',locale);
}
async function noAppOwnedKorean(page,provided=[]){
 const leaks=await page.evaluate(provided=>{
  const re=/[가-힣]/;
  const meaningful=v=>{for(const source of provided)v=v.split(source).join('');return re.test(v);};
  const out=[];
  for(const el of document.querySelectorAll('*')){
   if(!el.getClientRects().length||getComputedStyle(el).visibility==='hidden'||el.closest('[hidden],[inert],script,style,svg'))continue;
   const values=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).filter(Boolean);
   for(const attr of ['aria-label','title','placeholder','alt'])if(el.hasAttribute(attr))values.push(el.getAttribute(attr));
   for(const value of values)if(meaningful(value))out.push((el.id||el.tagName)+': '+value);
  }
  return out;
 },provided);
 expect(leaks,'application-owned text and accessibility labels').toEqual([]);
}
test('launcher all modes immediately update locale, preserve input and persist setting',async({beam:page})=>{
 for(const [mode,ko,en] of [['inventory','로케이션 / 라벨','Location / carton'],['outbound','박스 라벨','Carton label'],['returns','매장명 · 원주문 · ASN','Store · original order · ASN']]){
  await page.locator('#beamCommandChoose').click();await page.locator('[data-command-mode='+mode+']').click();
  const input=page.locator('#beamCommandValue');await expect(input).toHaveAttribute('placeholder',ko);
  await input.fill('가상 조회 입력');
  await setLocale(page,'en');await expect(input).toHaveAttribute('placeholder',en);
  await expect(input).toHaveValue('가상 조회 입력');
  await noAppOwnedKorean(page);
  await setLocale(page,'ko');await expect(input).toHaveAttribute('placeholder',ko);
  await expect(input).toHaveValue('가상 조회 입력');await input.clear();
 }
 await setLocale(page,'en');await page.reload();
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('#beamCommandValue')).toHaveAttribute('placeholder','Store · original order · ASN');
 await noAppOwnedKorean(page);
});
test('profile, reference, workspace and mapping errors use current locale without changing provided names',async({beam:page})=>{
 await setLocale(page,'en');await page.locator('#fileMenuButton').click();await noAppOwnedKorean(page);
 await page.locator('#dataLauncher').click();
 await expect(page.locator('.profile-document-name')).toHaveText('Default profile');
 await page.locator('#dataProfileDetails summary').click();
 await page.getByRole('button',{name:'Rename',exact:true}).click();
 const rename=page.getByRole('dialog',{name:'Rename profile'});
 await rename.locator('input').fill('검색 화면 열기');await rename.getByRole('button',{name:'Confirm mapping'}).click();
 await expect(page.locator('.profile-document-name')).toHaveText('검색 화면 열기');
 await noAppOwnedKorean(page,['검색 화면 열기']);
 await page.locator('#workPreferencesButton').click();await noAppOwnedKorean(page,['검색 화면 열기']);
 await page.getByRole('dialog',{name:'Primary work and recovery'}).getByRole('button',{name:'Cancel'}).click();
 await page.locator('#dataManualDetails summary').click();await page.locator('#addRaw').click();await noAppOwnedKorean(page,['검색 화면 열기']);
 await page.locator('#dataEditorClose').click();
 await page.locator('#workbookFile').setInputFiles(combinedWorkbook({name:'원본 파일.xlsx'}));
 const sheet=page.getByRole('dialog',{name:'Connect sheets'});await expect(sheet).toBeVisible();
 await noAppOwnedKorean(page,['검색 화면 열기','원본 파일.xlsx']);
 await sheet.getByRole('combobox',{name:'Return ASN'}).selectOption({label:'Fictional Annex'});
 await sheet.getByRole('button',{name:'Confirm mapping'}).click();
 const cols=page.getByRole('dialog',{name:'Return ASN · Column mapping'});await expect(cols).toBeVisible();
 await cols.getByRole('button',{name:'Confirm mapping'}).click();
 await expect(cols.locator('.mapping-error')).not.toBeEmpty();
 await noAppOwnedKorean(page,['검색 화면 열기','원본 파일.xlsx']);
 await cols.getByRole('button',{name:'Cancel'}).click();
 await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','en');
 await openWorkFolderManager(page);await noAppOwnedKorean(page);
});
test('Returns, recover and actual user-supplied Korean identifiers remain intact',async({beam:page})=>{
 const raw=[{receipt:'TEST-1',seller:'가상 거래처',returnTracking:'1111-2222-3333',barcode:'0012345678901',sku:'검수 결과',name:'원본 상품명',qty:3}];
 await page.locator('#backup').setInputFiles({name:'원본 작업.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},sources:{raw:'원본 파일.xlsx'},scans:[]}))});
 await enterScan(page.locator('#beamQuery'),'1111-2222-3333');
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#lastScannedSku')).toHaveText('검수 결과');
 await setLocale(page,'en');await noAppOwnedKorean(page,['가상 거래처','검수 결과','원본 상품명','원본 파일.xlsx']);
 await expect(page.locator('#lastScannedSku')).toHaveText('검수 결과');
 await expect(page.locator('#lastScannedName')).toHaveText('원본 상품명');
 await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('#beamRecoverDraft')).toBeVisible();await noAppOwnedKorean(page);
 await page.locator('#beamRecoverDraft').click();await expect(page.locator('#barcode')).toBeEditable();
 await expect(page.locator('#lastScannedSku')).toHaveText('검수 결과');
 await setLocale(page,'ko');await expect(page.locator('#lastScannedSku')).toHaveText('검수 결과');
});
test('active Inventory and Outbound surface localizes all app-owned text',async({beam:page})=>{
 await loadCartons(page,'Inventory');await chooseInventoryScope(page,'LOC-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await setLocale(page,'en');await noAppOwnedKorean(page);
 await expect(page.locator('#cartonScan')).toHaveAttribute('placeholder','Barcode or SKU');
 await setLocale(page,'ko');await goBeamHome(page);
 await loadCartons(page,'Outbound');await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await enterScan(page.locator('#cartonScan'),'0001234567890');await setLocale(page,'en');
 await noAppOwnedKorean(page,['테스트 물류센터']);
 await expect(page.locator('#cartonInspectionTitle')).toContainText('테스트 물류센터');
});
test('blind count with original store data and active B2C intake localize correctly',async({beam:page})=>{
 await loadReturnsFixture(page);await page.locator('#physicalReturnsLaunch').click();await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('가상 거래처');await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
 await page.locator('#physicalWaybill').fill('00001234567890');await page.locator('#physicalWaybillForm button[type=submit]').click();
 await enterScan(page.locator('#physicalScan'),'ITEM-REVIEW-1');await setLocale(page,'en');
 await noAppOwnedKorean(page,['가상 거래처']);await expect(page.locator('#physicalStoreName')).toHaveText('가상 거래처');
 await page.reload();await setLocale(page,'ko');await attachReference(page,...workbook());await openIntake(page);
 await setLocale(page,'en');await noAppOwnedKorean(page);
 const field=page.locator('#returnIntakeScan');await enterScan(field,'NOT-REGISTERED');await noAppOwnedKorean(page);
 await enterScan(field,'001234');await enterScan(field,'0000001');await noAppOwnedKorean(page);
});

test('native fullscreen shifts the common inspection identity and Last Scanned lane only when height permits',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 const head=page.locator('#beamTerminal > .inspection-glass-head'),card=page.locator('#lastScanned'),dock=page.locator('#scanform');
 await expect(head).toHaveCSS('margin-block-start','0px');
 await page.evaluate(()=>{
  const b=document.createElement('button');b.id='fullscreen-layout-test';b.textContent='Test fullscreen';
  b.style.cssText='position:fixed;left:0;top:0;z-index:10000';b.onclick=()=>document.documentElement.requestFullscreen();
  document.body.append(b);
 });
 await page.locator('#fullscreen-layout-test').click();
 await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 const readOffset=()=>head.evaluate(e=>parseFloat(getComputedStyle(e).marginBlockStart));
 expect(await readOffset()).toBeGreaterThan(0);expect(await readOffset()).toBeLessThanOrEqual(32);
 await expect(card).toBeVisible();let b=await card.boundingBox(),d=await dock.boundingBox();expect(b.y+b.height).toBeLessThan(d.y);
 await page.screenshot({path:info.outputPath('fullscreen-wide.png')});
 await page.evaluate(()=>document.exitFullscreen());await expect(head).toHaveCSS('margin-block-start','0px');
 await page.setViewportSize({width:390,height:640});await page.locator('#fullscreen-layout-test').click();
 await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 await expect(head).toHaveCSS('margin-block-start','0px');
 await expect(card).toBeVisible();await expect(dock).toBeInViewport();
 await page.evaluate(()=>document.exitFullscreen());
});
