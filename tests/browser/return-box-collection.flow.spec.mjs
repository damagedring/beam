import {readFile} from 'node:fs/promises';
import {expect} from '@playwright/test';
import {enterScan,openReturnsFixtureOrder,test} from './beam-fixture.mjs';

const item={seller:'Fictional store',sku:'IM006-CBN-4',barcode:'CLB00603',name:'Micropleat Top / Carbon / 4',returnChannel:'b2b'};
const wrong={...item,sku:'WRONG',barcode:'CLB09999',name:'Another product'};
async function fixture(page,extra=false){
 const raw=[
  {...item,receipt:'DEMO-001',external:'EX-01',returnTracking:'1111-2222-3333',qty:3},
  {...item,receipt:'DEMO-002',external:'EX-02',qty:4},
  {...wrong,receipt:'DEMO-001',external:'EX-01',returnTracking:'1111-2222-3333',qty:1},
  ...(extra?[{...wrong,receipt:'DEMO-002',external:'EX-02',qty:2}]:[]),
 ];
 await page.locator('#backup').setInputFiles({name:'fictional-box.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
}
for(const width of [1440,390])test.describe('Return collection viewport '+width,()=>{
if(width===390)test.use({hasTouch:true,isMobile:true,viewport:{width,height:900}});
test('Return collection window isolates four SKU rescans at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:900});
 await page.emulateMedia({reducedMotion:width===390?'reduce':'no-preference'});
 await fixture(page);
 const base=page.locator('#barcode'),scan=page.locator('#returnBoxScan'),launch=page.locator('#launchReturnBoxCollection');
 const card=page.locator('#returnBoxCollection'),notice=page.locator('#returnMixNotice'),recent=page.locator('#scanActivity');
 await expect(launch).toBeHidden();
 for(let i=0;i<4;i++)await enterScan(base,item.barcode);
 await expect(recent.locator('[data-return-scan-event]')).toHaveCount(3);
 const saved=await recent.textContent(),key=await page.locator('#orderTabs [aria-current=true]').getAttribute('data-order-tab');
 await base.fill('UNSUBMITTED-MAIN');
 await launch.click();
 await expect(card).toBeVisible();
 await expect(card).toHaveAttribute('open','');
 expect(await card.evaluate(node=>getComputedStyle(node,'::backdrop').backdropFilter)).toContain('blur(8px)');
 await expect(card).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(card).toHaveCSS('backdrop-filter','none');
 await expect(card).toHaveCSS('border-top-width','0px');
 await expect(card.getByText(item.name,{exact:true})).toBeVisible();
 await expect(card).toContainText('실물 4개 모두');
 await expect(page.locator('#returnBoxCount')).toHaveText('0 / 4');
 await expect(page.locator('#returnBoxFinish')).toBeDisabled();
 await expect(recent).toBeVisible();
 await expect(scan).toBeFocused();
 await expect(base).toHaveValue('UNSUBMITTED-MAIN');
 // Capture the transient desktop flash when the attribute is set, even if
 // the runner is busy long enough for the effect to finish before assertions.
 await scan.evaluate(field=>{
  const observer=new MutationObserver(mutations=>{
   if(!field.hasAttribute('data-scan-format-warning')&&!mutations.some(m=>m.oldValue===''))return;
   field.dataset.observedCollectionWarning='true';observer.disconnect();
  });
  observer.observe(field,{attributes:true,attributeOldValue:true,attributeFilter:['data-scan-format-warning']});
 });
 await enterScan(scan,wrong.barcode);
 await expect(page.locator('#returnBoxFeedback')).toHaveText('지금 모으는 상품이 아니에요.');
 await expect(page.locator('#returnBoxCount')).toHaveText('0 / 4');
 await expect(scan).toBeFocused();
 await expect(scan).toHaveAttribute('aria-invalid','true');
 await expect(scan).toHaveAttribute('data-observed-collection-warning','true');
 await expect(base).not.toHaveAttribute('data-scan-format-warning','');
 const animations=await scan.evaluate(node=>node.getAnimations().filter(animation=>animation.effect.target===node).length);
 if(width===390)expect(animations).toBe(0);
 await enterScan(scan,item.barcode);
 const cardinal=page.locator('#returnBoxCount');
 await expect(cardinal).toHaveText('1 / 4');
 if(width===1440)await expect(card.locator('.return-box-flying-token')).toContainText(item.sku);
 else await expect(card.locator('.return-box-flying-token')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await expect(card).toBeHidden();
 await expect(notice).toBeVisible();
 await expect(base).toBeFocused();
 await expect(base).toHaveValue('UNSUBMITTED-MAIN');
 await launch.click();
 await expect(cardinal).toHaveText('0 / 4');
 for(let i=1;i<=4;i++){
  await enterScan(scan,item.sku);
  await expect(cardinal).toHaveText(i+' / 4');
 }
 await expect(scan).not.toHaveAttribute('aria-invalid','true');
 const finish=page.locator('#returnBoxFinish');
 await expect(finish).toBeEnabled();
 await expect(finish).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(launch).toBeDisabled();
 await page.screenshot({path:info.outputPath('collection-window-'+width+'.png')});
 await finish.focus();
 await page.keyboard.press('Enter');
 await expect(card).toBeVisible();
 await enterScan(scan,item.sku);
 await expect(cardinal).toHaveText('4 / 4');
 await expect(page.locator('#returnBoxFeedback')).toContainText('이미 실물 전량');
 await expect(recent).toHaveText(saved);
 await expect(page.locator('#actual')).toHaveText('4');
 await expect(page.locator('#orderTabs [aria-current=true]')).toHaveAttribute('data-order-tab',key);
 await finish.click();
 await expect(card).toBeHidden();
 await expect(base).toBeFocused();
 await expect(base).toHaveValue('UNSUBMITTED-MAIN');
 await expect(notice).toBeHidden();
 await expect(page.locator('#actual')).toHaveText('4');
 await enterScan(base,item.barcode);
 await expect(notice).toBeVisible();
 await launch.click();
 await expect(cardinal).toHaveText('0 / 5');
 await card.getByRole('button',{name:'모으기 닫기'}).click();
 await expect(card).toBeHidden();
 await expect(notice).toBeVisible();
});
});

test('Collection acknowledgment dismisses only the selected SKU',async({beam:page})=>{
 await fixture(page,true);
 const base=page.locator('#barcode'),scan=page.locator('#returnBoxScan');
 for(let i=0;i<4;i++)await enterScan(base,item.barcode);
 for(let i=0;i<2;i++)await enterScan(base,wrong.barcode);
 const launch=page.locator('#launchReturnBoxCollection'),notice=page.locator('#returnMixHint');
 await expect(notice).toContainText(wrong.sku);
 await expect(notice).toContainText(item.sku);
 await launch.click();
 const choices=page.locator('#returnBoxChoice');
 await expect(choices.locator('option')).toHaveCount(2);
 await choices.selectOption({label:'Another product · WRONG · 2 EA'});
 await page.locator('#returnBoxStart').click();
 for(let i=0;i<2;i++)await enterScan(scan,wrong.sku);
 await expect(page.locator('#returnBoxCount')).toHaveText('2 / 2');
 await page.locator('#returnBoxFinish').click();
 await expect(notice).not.toContainText(wrong.sku);
 await expect(notice).toContainText(item.sku);
 await launch.click();
 await expect(choices).toBeHidden();
 await expect(page.locator('#returnBoxCount')).toHaveText('0 / 4');
});

test('bundled Cry Later Hannam matches the approved full-SKU flow without changing its ASN',async({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0099-7099');
 const scanner=page.locator('#barcode');
 for(const barcode of ['CLB01301','CLB00201','CLB00201','CLB00603','CLB00603','CLB00603','CLB00603'])await enterScan(scanner,barcode);
 const report=page.locator('#returnInspectionCount');
 await expect(report).toHaveText('6 + 초과 1 / 8 EA');
 const launch=page.locator('#launchReturnBoxCollection');
 await launch.click();
 const entry=page.locator('#returnBoxScan');
 const count=page.locator('#returnBoxCount');
 await expect(count).toHaveText('0 / 4');
 await enterScan(entry,'CLB00201');
 await expect(count).toHaveText('0 / 4');
 await expect(page.locator('#returnBoxFeedback')).toHaveText('지금 모으는 상품이 아니에요.');
 await page.screenshot({path:info.outputPath('hannam-wrong-product.png')});
 for(let n=1;n<=3;n++)await enterScan(entry,'CLB00603');
 await expect(count).toHaveText('3 / 4');
 await expect(page.locator('#returnBoxFinish')).toBeDisabled();
 await enterScan(entry,'CLB00201');
 await expect(count).toHaveText('3 / 4');
 await page.keyboard.press('Escape');
 await expect(page.locator('#returnMixNotice')).toBeVisible();
 await expect(report).toHaveText('6 + 초과 1 / 8 EA');
 await launch.click();
 await expect(count).toHaveText('0 / 4');

 for(let n=1;n<=4;n++){
  await enterScan(entry,'CLB00603');
  await expect(count).toHaveText(n+' / 4');
 }
 await page.locator('#returnBoxFinish').click();
 await expect(page.locator('#returnBoxCollection')).toBeHidden();
 await expect(page.locator('#returnMixNotice')).toBeHidden();
 await expect(report).toHaveText('6 + 초과 1 / 8 EA');
 await expect(page.locator('#orderTabs [aria-current=true]')).toHaveAttribute('data-order-tab','CL-RB-DEMO-HANNAM');
});

test('Cry Later box acknowledgment survives both browser recovery and an explicit work-file restore',async({beam:page,browser},info)=>{
 const loadDemo=async target=>{
  await target.getByRole('button',{name:'Settings'}).click();
  await target.locator('#helpLauncher').click();
  const dialog=target.getByRole('dialog',{name:'도움말 · 예제'});
  await dialog.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  await expect(dialog.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
 };
 await loadDemo(page);
 await enterScan(page.locator('#beamQuery'),'0003-0099-7099');
 const scanner=page.locator('#barcode'),notice=page.locator('#returnMixNotice');
 for(let n=0;n<4;n++)await enterScan(scanner,'CLB00603');
 await expect(notice).toBeVisible();
 await page.locator('#launchReturnBoxCollection').click();
 for(let n=0;n<4;n++)await enterScan(page.locator('#returnBoxScan'),'CLB00603');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await page.locator('#returnBoxFinish').click();
 await expect(notice).toBeHidden();
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 const download=page.waitForEvent('download');
 await page.evaluate(()=>document.querySelector('#save').click());
 const path=info.outputPath('fictional-collected-work.json');
 await (await download).saveAs(path);

 const exported=JSON.parse(await readFile(path,'utf8'));
 expect(exported.scans).toHaveLength(4);
 expect(exported.boxCollections).toHaveLength(1);
 expect(exported.boxCollections[0]).toMatchObject({batch:exported.currentBatch,receipt:'CL-RB-DEMO-HANNAM',expected:3});
 const fresh=await browser.newPage({locale:'ko-KR'});
 try{
  await fresh.goto(page.url());
  await fresh.locator('#backup').setInputFiles(path);
  await expect(fresh.locator('#actual')).toHaveText('4');
  await expect(fresh.locator('#returnMixNotice')).toBeHidden();
  const legacy={...exported};
  delete legacy.boxCollections;
  await fresh.locator('#backup').setInputFiles({name:'old-work.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify(legacy))});
  await expect(fresh.locator('#returnMixNotice')).toBeVisible();
  await fresh.locator('#backup').setInputFiles(path);
  await expect(fresh.locator('#returnMixNotice')).toBeHidden();
  await enterScan(fresh.locator('#barcode'),'CLB00603');
  await expect(fresh.locator('#returnMixNotice')).toBeVisible();
 }finally{await fresh.close();}

 await page.reload();
 await expect(page.locator('#beamRecoverDraft')).toBeVisible();
 await loadDemo(page);
 await page.locator('#beamRecoverDraft').click();
 await expect(page.locator('#actual')).toHaveText('4');
 await expect(notice).toBeHidden();
 await enterScan(scanner,'CLB00603');
 await expect(notice).toBeVisible();
});
