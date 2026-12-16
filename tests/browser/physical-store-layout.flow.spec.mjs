import {expect} from '@playwright/test';
import {test} from './beam-fixture.mjs';
import {workbook} from '../../src/export/physical-returns-xlsx.js';

async function launch(page){
 const mark=page.locator('#beamHomeCommand:visible');
 if(await mark.count())await mark.click();
 await page.locator('#beamCommandNewTask').click();
 await page.locator('#physicalReturnsChoose').click();
}
async function measured(dialog){
 const size=await dialog.evaluate(el=>({height:el.offsetHeight,content:el.scrollHeight,inner:el.clientHeight,scroll:el.scrollTop}));
 expect(size.height).toBeLessThanOrEqual(530);
 expect(size.content).toBeLessThanOrEqual(size.inner+1);
 expect(size.scroll).toBe(0);
 return size;
}
async function synthetic(knownHeaders=false){
 const labels=knownHeaders?['매장명','SKU','확인수량','상품명']:['상점키','품목키','수량값','목록 표시','원래등급'];
 const rows=Array.from({length:40},(_,i)=>
  Array.from({length:8},(_,n)=>[
   '가상 매장 '+String(i+1).padStart(2,'0'),'SKU-'+(n+1),n+1,'Cry Later 보관용 샘플 '+(n+1),...(!knownHeaders?[n%2?'B':'A']:[]),
  ])).flat();
 const xlsx=workbook([{name:'가상 기준자료',header:labels,rows,numeric:new Set([2])}]);
 return {name:'40-store synthetic.xlsx',mimeType:xlsx.type,buffer:Buffer.from(await xlsx.arrayBuffer())};
}

test('desktop selects among 40 stores and reviews the mapped plan without dialog scrolling',async({beam:page},info)=>{
 await page.setViewportSize({width:1024,height:600});
 await launch(page);
 const dialog=page.locator('#physicalReturns'),store=page.locator('#physicalStore');
 await expect(dialog).toHaveAttribute('data-setup-phase','operator');
 await measured(dialog);
 await page.locator('#physicalSetupWorker').fill('데모 작업자');
 await expect(dialog).toHaveAttribute('data-setup-phase','store');
 await page.locator('#physicalSetupReference').setInputFiles(await synthetic());
 const manual=page.locator('#physicalSetupManual');
 await manual.locator(':scope > summary').click();
 await expect(store).toBeHidden();
 await expect(dialog).toHaveAttribute('data-setup-phase','reference');
 await manual.locator('#physicalSetupMapSeller').selectOption('상점키');
 await manual.locator('#physicalSetupMapSku').selectOption('품목키');
 await manual.locator('#physicalSetupMapQty').selectOption('수량값');
 await manual.locator('#physicalSetupMapName').selectOption('목록 표시');
 await manual.locator('#physicalSetupMapGrade').selectOption('원래등급');
 await measured(dialog);
 await page.screenshot({path:info.outputPath('01-map.png')});
 await manual.locator('#physicalSetupApplyMapping').click();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 40');
 await manual.locator('#physicalSetupProfile > summary').click();
 await expect(manual.locator('#physicalSetupProfileExport')).toBeEnabled();
 await expect(manual.locator('#physicalSetupMapName')).toBeHidden();
 await measured(dialog);
 await page.locator('#physicalSetupStoreStep').press('Space');
 await expect(store).toBeFocused();
 await expect(page.locator('#physicalStoreOptions button')).toHaveCount(4);
 await expect(page.locator('#physicalSetupStoresPagerIndex')).toHaveText('1 / 10 페이지');
 await measured(dialog);
 await page.screenshot({path:info.outputPath('02-stores.png')});
 await page.locator('#physicalSetupStoresPagerNext').press('Space');
 await expect(page.locator('#physicalSetupStoresPagerIndex')).toHaveText('2 / 10 페이지');
 await expect(page.locator('#physicalStoreOptions button').first()).toHaveText('가상 매장 05');
 await store.fill('매장 40');
 await store.press('ArrowDown');
 await expect(page.locator('#physicalStoreOptions button')).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(dialog).toHaveAttribute('data-setup-phase','review');
 await expect(store).toHaveValue('가상 매장 40');
 await expect(page.locator('#physicalSetupReference')).toBeHidden();
 const grades=page.locator('#physicalSetupOrder'),start=page.locator('#physicalStart');
 await expect(grades).toBeFocused();
 await expect(grades.locator('option')).toHaveText(['등급 선택','A','B']);
 await expect(start).toBeDisabled();
 await expect(page.locator('#physicalSetupPlanned')).toBeHidden();
 await grades.selectOption('A');
 await expect(page.locator('#physicalSetupPlanned .physical-plan-title')).toContainText('16 EA');
 await grades.selectOption('B');
 await expect(page.locator('#physicalSetupPlanned .physical-plan-title')).toContainText('20 EA');
 await expect(page.locator('#physicalSetupPlanned dl > div:visible')).toHaveCount(3);
 await expect(start).toBeEnabled();
 await measured(dialog);
 await page.screenshot({path:info.outputPath('03-review.png')});
 await page.locator('#physicalSetupPlanPagerNext').press('Space');
 await expect(page.locator('#physicalSetupPlanned dl > div:visible').first()).toContainText('SKU-8');
 await expect(page.locator('#physicalWaybillEnter')).toBeChecked();
 await expect(page.locator('#physicalWaybill')).toBeVisible();
 await page.locator('#physicalWaybillNone').check();
 await expect(page.locator('#physicalWaybill')).toBeHidden();
 await page.locator('#physicalWaybillEnter').check();
 await expect(page.locator('#physicalWaybill')).toBeFocused();
 await page.locator('#physicalWaybillNone').check();
 await measured(dialog);
 await store.fill('매장 39');
 await expect(page.locator('#physicalWaybillGate')).toBeHidden();
 await expect(page.locator('#physicalWaybillNone')).not.toBeChecked();
 await expect(store).toBeFocused();
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 40');
 await store.fill('매장 39');await store.press('Enter');
 await expect(grades).toHaveValue('');
 await expect(start).toBeDisabled();
 await grades.selectOption('A');
 await page.locator('#physicalWaybillNone').check();
 await start.press('Space');
 await expect(page.locator('#physicalStoreName')).toHaveText('가상 매장 39');
 await expect(page.locator('#physicalTotal')).toContainText('예정 16 EA');
});

test('mobile keeps existing store search and full preview without desktop paging',async({beam:page})=>{
 await page.setViewportSize({width:390,height:700});
 await launch(page);
 const dialog=page.locator('#physicalReturns'),store=page.locator('#physicalStore');
 await expect(dialog).not.toHaveAttribute('data-setup-phase');
 await page.locator('#physicalSetupWorker').fill('데모 작업자');
 await page.locator('#physicalSetupReference').setInputFiles(await synthetic(true));
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 40');
 await expect(page.locator('#physicalSetupStoresPager')).toBeHidden();
 await store.fill('매장 40');await store.press('Enter');
 await expect(store).toBeVisible();
 await expect(page.locator('#physicalSetupPlanned dl > div:visible')).toHaveCount(8);
 await expect(page.locator('#physicalSetupPlanPager')).toBeHidden();
 await page.locator('#physicalWaybillNone').check();
 await page.locator('#physicalStart').click();
 await expect(page.locator('#physicalStoreName')).toHaveText('가상 매장 40');
});

test('a failed reference checkpoint explains why Start did not open and can be retried',async({beam:page})=>{
 await page.setViewportSize({width:390,height:700});
 await launch(page);
 await page.locator('#physicalSetupWorker').fill('데모 작업자');
 const xlsx=workbook([{name:'가상 매장',header:['매장명','SKU','확인수량'],
   rows:[['가상 매장 40 별관','SKU-1',2],['가상 매장 40','SKU-1',36]],numeric:new Set([2])}]);
 await page.locator('#physicalSetupReference').setInputFiles({name:'similar-stores.xlsx',mimeType:xlsx.type,buffer:Buffer.from(await xlsx.arrayBuffer())});
 await expect(page.locator('#physicalSetupStatus')).toContainText('매장 2');
 const store=page.locator('#physicalStore'),start=page.locator('#physicalStart');
 await store.fill('가상 매장 40');await store.press('Enter');
 await expect(start).toBeEnabled();
 await page.evaluate(()=>{
   const real=IDBFactory.prototype.open;
   IDBFactory.prototype.open=function(name,...args){
     if(name==='beam-blind-reference-catalog'){
       IDBFactory.prototype.open=real;
       throw new DOMException('Synthetic unavailable reference storage','QuotaExceededError');
     }
     return real.call(this,name,...args);
   };
 });
 await page.locator('#physicalWaybillNone').check();
 await start.click();
 await expect(page.locator('#physicalNotice')).toContainText('기준 엑셀을 이 브라우저에 저장하지 못했어요');
 await expect(store).toHaveValue('가상 매장 40');
 await expect(page.locator('#physicalSetupPlanned')).toContainText('36 EA');
 await start.click();
 await expect(page.locator('#physicalStoreName')).toHaveText('가상 매장 40');
});
