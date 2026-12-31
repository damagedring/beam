import {expect} from '@playwright/test';
import {test,enterScan,loadCartons,chooseOutboundCarton,chooseInventoryScope,returnsInspection} from './beam-fixture.mjs';

async function configure(page,confirm=false){
 await page.evaluate(confirm=>{
  const profile={name:'Synthetic',file:{},paste:{},physicalGrades:[{code:'A',condition:'SELLABLE'},{code:'B',condition:'NON_SELLABLE'}],
   dataEntry:{confirm,gradeRequired:true,fields:[{id:'f-serial',name:'Serial No.',type:'code',required:true},{id:'f-lot',name:'LOT',type:'text'}]}};
  localStorage.setItem('logistics-local-mapping-v1',JSON.stringify({version:1,active:'site',profiles:{site:profile}}));
 },confirm);
 await page.reload();
}
const shot=async(page,name)=>{
 if(process.env.ENTRY_SHOTS)await page.screenshot({path:process.env.ENTRY_SHOTS+'/'+name+'.png'});
};
for(const workflow of ['Outbound','Inventory','Returns','B2C','Direct'])test('Data Entry '+workflow,async({beam:page})=>{
 const confirm=workflow==='Inventory';
 await configure(page,confirm);
 if(workflow==='B2C'||workflow==='Direct'){
  const raw=[{receipt:'TEST-1',returnChannel:'b2c',seller:'Fictional store',returnTracking:'1111-2222-3333',barcode:'0012345678901',sku:'SKU-A',name:'Jacket',qty:3}];
  const sku=[{barcode:'0012345678901',sku:'SKU-A',name:'Jacket'}];
  await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc:[]},scans:[]}))});
  await expect(page.locator('#beamQuery')).toBeVisible();
  if(workflow==='B2C'){
   await page.locator('[data-beam-mode=b2c]').click();
   await enterScan(page.locator('#beamQuery'),'1111-2222-3333');
  }else{
   await enterScan(page.locator('#beamQuery'),'00012345678901234567');
   await page.locator('#physicalReturnsLaunch').click();
   await page.locator('#physicalReturnsChoose').click();
   await page.locator('#physicalStore').fill('Fictional store');
   await page.getByRole('button',{name:'Fictional store',exact:true}).click();
   await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
  }
 }else if(workflow==='Returns')await returnsInspection(page,{singleOrder:true});
 else{
  await loadCartons(page,workflow);
  if(confirm)await chooseInventoryScope(page,'LOC-1','BOX-1');
  else await chooseOutboundCarton(page,'OUT-1','BOX-1');
 }
 const carton=['Outbound','Inventory'].includes(workflow);
 const scan=page.locator(carton?'#cartonScan':workflow==='Direct'?'#physicalScan':'#barcode'),toggle=page.locator('.entry-toggle:visible');
 const code=!carton?'0012345678901':'0001234567890';
 await shot(page,workflow+'-off');
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-pressed','true');
 await shot(page,workflow+'-armed');
 if(process.env.ENTRY_SHOTS){
  console.log(workflow,await page.locator('.entry-strip:visible').evaluate(strip=>[strip,strip.querySelector('span'),strip.querySelector('input'),strip.parentElement,strip.closest('form')].map(el=>{
   const r=el.getBoundingClientRect();return [el.tagName,r.x,r.y,r.width,r.height,getComputedStyle(el).fontSize];
  })));
  await page.setViewportSize({width:390,height:844});
  await shot(page,workflow+'-narrow-light');
  await page.locator('#theme').evaluate(el=>el.click());
  await shot(page,workflow+'-narrow');
  await page.setViewportSize({width:1440,height:900});
 }
 const fields=page.locator('.entry-strip:visible label input');
 for(const serial of ['00000001234567891234','000002']){
  await enterScan(scan,code);
  await expect(fields.first()).toBeFocused();
  await shot(page,workflow+'-editing');
  if(process.env.ENTRY_SHOTS&&workflow==='Outbound'&&serial==='000002'){
   await page.setViewportSize({width:1200,height:824});
   await page.waitForTimeout(350);
   await shot(page,'Outbound-use-size');
   await page.setViewportSize({width:1440,height:900});
  }
  await enterScan(fields.first(),'A');
  await expect(fields.nth(1)).toBeFocused();
  await fields.nth(1).press('Enter');
  await expect(fields.nth(1)).toBeFocused();
  await fields.nth(1).dispatchEvent('keydown',{key:'Enter',isComposing:true});
  await expect(fields.nth(1)).toBeFocused();
  await fields.nth(1).fill(serial);
  await fields.nth(1).press('Tab');
  await expect(fields.last()).toBeFocused();
  await enterScan(fields.last(),'Y');
  if(confirm){
   const answer=page.locator('.entry-answer');
   await expect(answer).toBeFocused();
   await shot(page,workflow+'-confirm');
   await answer.press('N');
   await expect(fields.nth(1)).toHaveValue(serial);
   await fields.last().press('Enter');
   await page.keyboard.press('Y');
   await page.keyboard.press('Enter');
  }
  await expect(scan).toBeFocused();
  await expect(fields).toHaveCount(0);
 }
 await shot(page,workflow+'-collapsed');
 await toggle.click();
 await page.locator('.inspection-table-toggle:visible').click();
 const grid=page.locator('.inspection-table-page:visible');
 const serials=grid.locator('[data-entry="f-serial"]');
 await expect(serials).toHaveText(['00000001234567891234','000002']);
 await serials.last().click();
 await grid.locator('[role=grid]').evaluate(el=>{
  const data=new DataTransfer();data.setData('text/plain','changed\tbad\toverflow');
  el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 });
 await expect(serials).toHaveText(['00000001234567891234','000002']);
 await grid.locator('[role=grid]').evaluate(el=>{
  const data=new DataTransfer();data.setData('text/plain','"000003"\t"LOT-01"');
  el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 });
 await expect(serials).toHaveText(['00000001234567891234','000003']);
 await shot(page,workflow+'-bulk');
 await grid.locator('.entry-split').selectOption('grade');
 const download=page.waitForEvent('download');
 await grid.getByText('XLSX',{exact:true}).click();
 expect((await download).suggestedFilename()).toMatch(/xlsx$/);
 if(!carton){
  await page.reload();
  if(workflow==='Direct'){
   await page.locator('#beamUnfinishedWork').click();
   await page.locator('#beamUnfinishedDialog li').filter({hasText:'Fictional store'}).getByRole('button',{name:'이어서 작업'}).click();
  }else await page.locator('#beamRecoverDraft').click();
  await expect(scan).toBeEditable();
  await page.locator('.inspection-table-toggle:visible').click();
  await expect(serials).toHaveText(['00000001234567891234','000003']);
 }else{
  await page.reload();
  await page.locator('#beamUnfinishedWork').click();
  const item=page.locator('#beamUnfinishedDialog li').filter({hasText:'BOX-1'});
  await item.getByRole('button',{name:'이어서 작업'}).click();
  await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
  await page.locator('.inspection-table-toggle:visible').click();
  await expect(serials).toHaveText(['00000001234567891234','000003']);
 }
});

for(const workflow of ['Returns','Outbound','Inventory','Switch'])test(workflow+' rejected checkpoint keeps a retryable entry and the same unit',async({beam:page})=>{
 await configure(page);
 if(workflow==='Returns')await returnsInspection(page,{singleOrder:true});
 else{
  await loadCartons(page,workflow==='Switch'?'Outbound':workflow);
  if(workflow==='Outbound'||workflow==='Switch')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseInventoryScope(page,'LOC-1','BOX-1');
 }
 const input=page.locator(workflow==='Returns'?'#barcode':'#cartonScan');
 await page.locator('.entry-toggle:visible').click();
 await enterScan(input,workflow==='Returns'?'0012345678901':'0001234567890');
 const fields=page.locator('.entry-strip:visible label input');
 await enterScan(fields.first(),'A');
 await enterScan(fields.nth(1),'000017');
 await page.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  window.entryAttempts=0;
  IDBObjectStore.prototype.put=function(value,...args){
   if(JSON.stringify(value).includes('000017')&&++window.entryAttempts===1){
    queueMicrotask(()=>this.transaction.abort());
   }
   return put.call(this,value,...args);
  };
 });
 await enterScan(fields.last(),'L1');
 await expect.poll(()=>page.evaluate(()=>window.entryAttempts)).toBe(1);
 await expect(fields.first()).toBeFocused();
 await expect(fields.nth(1)).toHaveValue('000017');
 if(workflow==='Switch'){
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="BOX-2"]').click();
  await expect(page.locator('#cartonCurrent')).toHaveText('BOX-2');
  await expect(input).toBeEditable();
  await expect(fields).toHaveCount(0);
  await enterScan(input,'0001234567890');
  await expect(fields.nth(1)).toHaveValue('');
  await page.locator('.entry-toggle:visible').click();
  const discard=page.locator('.entry-discard');
  await discard.press('Enter');
  await expect(discard).toBeVisible();
  await discard.press('Escape');
  await expect(fields.first()).toBeFocused();
  await page.locator('.entry-toggle:visible').click();
  await discard.click();
  await expect(input).toBeFocused();
  expect(await page.evaluate(()=>window.entryAttempts)).toBe(1);
  return;
 }
 await fields.last().press('Enter');
 await expect(input).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>window.entryAttempts)).toBe(2);
 await page.locator('.inspection-table-toggle:visible').click();
 await expect(page.locator('.inspection-table-page:visible [data-entry="f-serial"]')).toHaveText(['000017']);
});

test('English profile fields are configurable with automatic entry off',async({beam:page})=>{
 await page.evaluate(()=>localStorage.setItem('returns-app-language','en'));
 await page.reload();
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 await page.locator('.inspection-table-toggle:visible').click();
 await page.getByRole('button',{name:'+ Field',exact:true}).click();
 const dialog=page.locator('.mapping-dialog[open]');
 await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'+ Field',exact:true}).click();
 await dialog.locator('.entry-definition input').first().fill('Carrier code');
 await dialog.locator('.entry-definition select').selectOption('code');
 await shot(page,'English-settings');
 await dialog.getByRole('button',{name:'Save',exact:true}).click();
 const cell=page.locator('.inspection-table-cell[data-entry]').first();
 await cell.dblclick();
 await enterScan(page.locator('.entry-cell-input'),'000011');
 await expect(cell).toHaveText('000011');
 await page.keyboard.press('Escape');
 await expect(page.locator('.entry-toggle:visible')).toHaveAttribute('aria-pressed','false');
 await page.locator('.entry-toggle:visible').click();
 await shot(page,'English-armed');
 await page.setViewportSize({width:360,height:740});
 await shot(page,'English-narrow');
 await enterScan(page.locator('#barcode'),'0012345678901');
 await enterScan(page.locator('.entry-strip:visible input'),'000012');
 await expect(page.locator('#barcode')).toBeFocused();
});
