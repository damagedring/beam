import {references} from '../fixtures/editor-workbook.mjs';
import {expect} from '@playwright/test';
import {test,enterScan,goBeamHome,openCartons,chooseOutboundCarton,chooseInventoryScope} from './beam-fixture.mjs';
import {openReference,chooseReference,confirmProfileImport,savedProfile} from './examples-fixture.mjs';

const files=['cry-later-profile.json','cry-later-demo.xlsx'].map(name=>new URL('../../src/features/examples/'+name,import.meta.url).pathname);
async function connect(page,selection=files){
 const dialog=await openReference(page);
 await chooseReference(page,dialog,selection);
 await confirmProfileImport(page);
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await openReference(page);
}
const cell=(page,row,col)=>page.locator(`.raw-cell[data-row="${row}"][data-col="${col}"]`);
async function paste(page,text){
 await page.locator('.raw-scroll').evaluate((grid,text)=>{
  const data=new DataTransfer();data.setData('text/plain',text);
  grid.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 },text);
}

test('profile depth and direct RAW grid keep sheet drafts separate from saved connections',async({beam:page},info)=>{
 await page.setViewportSize({width:1200,height:750});
 await connect(page);
 await page.screenshot({path:info.outputPath('entry.png')});
 await page.locator('[data-reference-kind=profile] .reference-file-chip').first().click();
 await page.locator('.profile-actions button').first().click();
 await expect(cell(page,1,0)).toHaveText('Cry Later · DEMO');
 await page.locator('.raw-tabs button').nth(4).click();
 await expect(cell(page,1,0)).toHaveText('SKU');
 await page.screenshot({path:info.outputPath('catalog.png')});
 await cell(page,5,0).click();
 await paste(page,'AA-01\t00001\t"Quoted\tfield"\tDemo\nAA-02\t00002\t"two\nlines"\tDemo');
 await expect(cell(page,6,2)).toHaveText('two\nlines');
 await expect(page.locator('.raw-cell[aria-selected=true]')).toHaveCount(8);
 await page.locator('.raw-tabs button').first().click();
 await expect(cell(page,1,0)).toHaveText('Cry Later · DEMO');
 await page.locator('.raw-tabs button').nth(4).click();
 await expect(cell(page,5,1)).toHaveText('00001');
 const copied=await page.locator('.raw-scroll').evaluate(grid=>{
  const data=new DataTransfer();
  grid.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
  return data.getData('text/plain');
 });
 expect(copied).toContain('AA-01\t\'00001\t"Quoted\tfield"');
 await page.screenshot({path:info.outputPath('range.png')});
 const grip=page.locator('.raw-grip').first(),box=await grip.boundingBox(),first=cell(page,1,0);
 const initial=(await first.boundingBox()).width;
 await page.mouse.move(box.x+3,box.y+10);await page.mouse.down();await page.mouse.move(box.x+43,box.y+10);await page.mouse.up();
 await expect.poll(async()=>(await first.boundingBox()).width).toBe(initial+40);
 await expect(page.locator('.raw-link-panel')).toBeHidden();
 await page.locator('.raw-select').first().click();
 await expect(page.locator('.raw-link-panel')).toBeHidden();
 await page.locator('.raw-chain').nth(2).click();
 await page.screenshot({path:info.outputPath('connection.png')});
 await expect(page.locator('.raw-options button').first()).toBeVisible();
 await page.keyboard.press('Escape');
 await page.locator('.raw-editor header button').first().click();
 await page.locator('#profileDepthBack').click();
 await page.locator('#editRawWorkbook').click();
 await page.locator('.raw-tabs button').nth(4).click();
 await expect(cell(page,5,1)).not.toHaveText('00001');
 await expect(page.locator('.raw-apply')).toBeDisabled();
});

const original={kind:'raw',name:'Return Orders',
 columns:{receipt:'ID',sku:'Item',qty:'Units',returnTracking:'Tracking',returnChannel:'Channel'},
 extraHeaders:['Customer Phone','Note','Cached'],
 rows:[['00001','A01','2','0000-1111-2222','B2C','01000001234','old',{formula:true}],
  ['12345678901234567890','A02','1','0000-1111-2223','B2C'],
  ['12345678901234567891','A03','1','0000-1111-2224','B2C']]};
test('untouched unsafe numeric IDs require confirmation again on RAW Apply',async({beam:page})=>{
 const selection=references([{...original,rows:[[1234567890123456,'A01','2','0000-1111-2222','B2C']]}]);
 await chooseReference(page,await openReference(page),selection);await confirmProfileImport(page);
 const prompt=page.getByRole('dialog',{name:'긴 주문번호 확인'});
 await prompt.getByRole('button',{name:'원본 대조 완료 · 연결'}).click();
 await expect(page.locator('#beamRawAnnounce')).toContainText('RAW 저장값 그대로 연결');
 await openReference(page);await page.locator('#editRawWorkbook').click();
 await cell(page,2,1).click();await paste(page,'Changed');
 await page.locator('.raw-apply').click();
 await expect(prompt).toBeVisible();
 await prompt.getByRole('button',{name:'취소'}).click();
 await expect(page.locator('.raw-apply')).toBeEnabled();
 await page.locator('.raw-editor header button').first().click();
 await page.locator('#editRawWorkbook').click();
 await expect(cell(page,2,1)).toHaveText('A01');
});

const synthetic=()=>references([original,{name:'Notes',columns:{a:'Memo'},rows:Array.from({length:140},(_,i)=>['Line '+i])}]);

test('Apply edits a literal cell, adds a scan target, keeps original file and rejects stale targets',async({beam:page},info)=>{
 const selection=synthetic(),bytes=Buffer.from(selection[1].buffer);
 await connect(page,selection);
 const launch=page.locator('#editRawWorkbook'),apply=page.locator('.raw-apply');
 await launch.click();
 await expect(cell(page,3,0)).toHaveText('12345678901234567890');
 await expect(cell(page,4,0)).toHaveText('12345678901234567891');
 await cell(page,2,1).dblclick();
 await page.locator('.raw-cell textarea').fill('A04');
 await page.keyboard.press('Enter');
 await cell(page,5,0).click();
 await paste(page,'00005\tNEW-05\t3\t0000-1111-2225\tB2C');
 await page.locator('.raw-tabs button').last().click();
 await expect(cell(page,2,0)).toHaveText('Line 0');
 await page.locator('.raw-scroll').evaluate(grid=>grid.scrollTop=5200);
 await expect(cell(page,135,0)).toHaveText('Line 133');
 expect(await page.locator('.raw-cell').count()).toBeLessThan(150);
 await apply.click();
 await expect(page.locator('.raw-editor')).toBeHidden();
 await launch.click();
 await expect(cell(page,2,1)).toHaveText('A04');
 await expect(cell(page,5,0)).toHaveText('00005');
 await cell(page,5,1).click();await paste(page,'STALE');
 await page.locator('#rawImportMode').evaluate(el=>el.value='append');
 await apply.click();
 await expect(page.locator('.raw-tools span')).toContainText('다시 열어');
 await page.locator('#rawImportMode').evaluate(el=>el.value='replace');
 await page.keyboard.press('Escape');
 await page.locator('#dataClose').click();
 await page.locator('[data-beam-mode=b2c]').click();
 await enterScan(page.locator('#beamQuery'),'0000-1111-2225');
 await enterScan(page.locator('#barcode'),'NEW-05');
 await expect(page.locator('#returnInspectionCount')).toHaveText('1 / 3 EA');
 expect(selection[1].buffer.equals(bytes)).toBe(true);
});

test('phone dark English profile-only save and header conflict',async({beam:page},info)=>{
 await connect(page,synthetic());
 await page.locator('#dataClose').click();
 await page.locator('#fileMenuButton').click();
 await page.locator('#theme').click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 if(!await page.locator('#language').isVisible())await page.locator('#fileMenuButton').click();
 await page.locator('#language').click();
 await page.locator('#dataLauncher').click();
 await page.setViewportSize({width:390,height:760});
 await page.locator('#editRawWorkbook').click();
 await expect(cell(page,2,0)).toHaveText('00001');
 const before=await savedProfile(page);
 await cell(page,1,0).click();await paste(page,'Changed');
 const grid=page.locator('.raw-scroll');
 await grid.evaluate(el=>el.scrollLeft=el.scrollWidth);
 const link=page.locator('.raw-chain[aria-label^="G ·"]');
 await link.click();
 await page.locator('[data-field=memo]').click();
 await page.locator('.raw-save').click();
 await expect(page.locator('.raw-tools span')).toContainText('staged header');
 expect(await savedProfile(page)).toBe(before);
 await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 await page.locator('#editRawWorkbook').click();
 await expect(cell(page,1,0)).toHaveText('ID');
 await grid.evaluate(el=>el.scrollLeft=el.scrollWidth);
 await link.click();await page.locator('[data-field=memo]').click();
 await page.screenshot({path:info.outputPath('phone.png')});
 await page.locator('.raw-save').focus();
 await page.keyboard.press('Enter');
 await expect(page.locator('.raw-link-panel')).toBeVisible();
 await page.locator('.raw-save').click();
 const store=JSON.parse(await savedProfile(page));
 expect(store.profiles[store.active].file.raw.headerNames.memo).toBe('Note');
 await expect(page.locator('.raw-apply')).toBeDisabled();
 await expect(page.locator('.raw-tools span')).toContainText('Reconnect');
 await page.keyboard.press('Escape');
 await expect(page.locator('#retryCombinedWorkbook')).toBeVisible();
});

test('direct column links remain profile-only until reconnect, then linked product edits refresh B2C',async({beam:page})=>{
 const order={name:'Dispatch',columns:{id:'Link',originalTracking:'Parcel'},rows:[['00072','777700001111']]};
 const contacts={name:'Names',columns:{id:'Buyer key',phone:'Number'},rows:[['00072','01000001234']]};
 const products={name:'Items',columns:{id:'Group',sku:'SKU'},rows:[['00072','A01']]};
 await connect(page,references([original,order,contacts,products]));
 await page.locator('#editRawWorkbook').click();
 for(const sheet of [order,contacts,products]){
  await page.locator('.raw-tabs button').filter({hasText:sheet.name}).click();
  await expect(cell(page,1,0)).toHaveText(Object.values(sheet.columns)[0]);
  for(const [index,field] of Object.keys(sheet.columns).entries()){
   await page.locator('.raw-chain').nth(index).click();
   await page.locator('.raw-options [data-field="'+field+'"]').click();
   await page.locator('.raw-save').click();
   await expect(page.locator('.raw-link-panel')).toBeHidden();
  }
 }
 await expect(page.locator('.raw-apply')).toBeDisabled();
 const store=JSON.parse(await savedProfile(page)),links=store.profiles[store.active].orderLinks;
 expect(links).toEqual([order,contacts,products].map(sheet=>({sheetName:sheet.name,headerNames:sheet.columns})));
 expect(JSON.stringify(store)).not.toContain('01000001234');
 await page.keyboard.press('Escape');
 await page.locator('#retryCombinedWorkbook').click();
 await expect(page.locator('#dataDialog')).toBeHidden();
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await page.locator('[data-beam-mode=b2c]').click();
 await page.locator('#beamQuery').fill('00072');
 await expect(page.locator('#beamStage [data-id="00001"]')).toBeVisible();
 await openReference(page);await page.locator('#editRawWorkbook').click();
 await page.locator('.raw-tabs button').last().click();
 await expect(cell(page,2,1)).toHaveText('A01');
 await cell(page,2,1).click();await paste(page,'DIFFERENT');
 await page.locator('.raw-apply').click();
 await expect(page.locator('.raw-editor')).toBeHidden();
 await page.locator('#dataClose').click();
 await page.locator('#beamQuery').fill('777700001111');
 await expect(page.locator('#beamStage [data-id]')).toHaveCount(0);
});

test('catalog and both carton projections update together, active scans block another replacement',async({beam:page})=>{
 const catalog={kind:'sku',name:'Catalog',columns:{sku:'SKU',barcode:'Product Barcode',name:'Product Name'},rows:[['A01','0001112223334','Small']]};
 const picking={name:'Picking Results',columns:{receipt:'Order ID',id:'Carton Label ID',sku:'SKU',barcode:'Product Barcode',name:'Product Name',qty:'Picked Units'},
  rows:[['OUT-01','CART-01','A01','','Small','2']]};
 const stock={name:'Inventory Cartons',columns:{receipt:'Location',id:'Carton Label ID',sku:'SKU',barcode:'Product Barcode',name:'Product Name',qty:'Expected Units'},
  rows:[['BIN-01','STOCK-01','A01','0001234567890','Small','3']]};
 await connect(page,references([original,catalog,picking,stock]));
 await page.locator('#editRawWorkbook').click();
 async function change(sheet,col,value){
  await page.locator('.raw-tabs button').filter({hasText:sheet.name}).click();
  await expect(cell(page,2,0)).toHaveText(sheet.rows[0][0]);
  await cell(page,2,col).click();await paste(page,value);
 }
 await change(catalog,1,'0001112223335');
 await change(picking,5,'5');
 await change(stock,5,'7');
 await page.locator('.raw-apply').click();
 await expect(page.locator('.raw-editor')).toBeHidden();
 await page.locator('#dataClose').click();
 await goBeamHome(page);await openCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-01','CART-01');
 await enterScan(page.locator('#cartonScan'),'0001112223335');
 await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 5');
 await openReference(page);await page.locator('#editRawWorkbook').click();
 await change(picking,5,'9');
 await page.locator('.raw-apply').click();
 await expect(page.locator('.raw-tools span')).toContainText('진행 중인 검수');
 await page.keyboard.press('Escape');await page.locator('#dataClose').click();
 await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 5');
 await goBeamHome(page);await openCartons(page,'Inventory');
 await chooseInventoryScope(page,'BIN-01','STOCK-01');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await expect(page.locator('#cartonCount')).toContainText('1 / 7');
});

test('a newer stored profile cannot be overwritten by an open column link',async({beam:page})=>{
 await connect(page,synthetic());
 await page.locator('#editRawWorkbook').click();
 await expect(cell(page,1,0)).toHaveText('ID');
 await page.locator('.raw-scroll').evaluate(el=>el.scrollLeft=el.scrollWidth);
 await page.locator('.raw-chain[aria-label^="G ·"]').click();
 await page.locator('.raw-options [data-field=memo]').click();
 const other=JSON.parse(await savedProfile(page));other.profiles[other.active].name='Newer profile';
 await page.evaluate(store=>localStorage.setItem('logistics-local-mapping-v1',JSON.stringify(store)),other);
 await page.locator('.raw-save').click();
 await expect(page.locator('.raw-tools span')).toContainText('다른 창');
 expect(JSON.parse(await savedProfile(page))).toEqual(other);
});
